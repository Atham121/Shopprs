from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, HTTPException, Header, UploadFile, File, Request
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from bson import ObjectId
from fastapi.middleware.cors import CORSMiddleware
import bcrypt
import jwt
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
import cloudinary
import cloudinary.uploader
import math
import re
import os

from models import Offer

load_dotenv()

def client_ip(request: Request) -> str:
    # On Render, the real visitor IP arrives in the X-Forwarded-For header
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return get_remote_address(request)


limiter = Limiter(key_func=client_ip)

app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# Comma-separated list of allowed frontend URLs, e.g. "http://localhost:3000,https://shopprs.vercel.app"
origins = [
    o.strip()
    for o in os.getenv("FRONTEND_URL", "http://localhost:3000").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

cloudinary.config(
    cloud_name=os.getenv("CLOUDINARY_CLOUD_NAME"),
    api_key=os.getenv("CLOUDINARY_API_KEY"),
    api_secret=os.getenv("CLOUDINARY_API_SECRET"),
    secure=True,
)

client = AsyncIOMotorClient(os.getenv("MONGO_URI"))
db = client[os.getenv("DB_NAME")]
offers_collection = db["offers"]

ADMIN_PASSWORD_HASH = os.getenv("ADMIN_PASSWORD_HASH")
JWT_SECRET = os.getenv("JWT_SECRET")
JWT_ALGORITHM = "HS256"
TOKEN_HOURS = 8


def offer_serializer(offer) -> dict:
    offer["_id"] = str(offer["_id"])
    return offer


def create_token() -> str:
    payload = {
        "sub": "admin",
        "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def verify_token(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    token = authorization[len("Bearer "):]
    try:
        jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.api_route("/", methods=["GET", "HEAD"])
def read_root():
    return {"message": "Backend is running"}


@app.post("/admin-login")
@limiter.limit("5/minute")
async def admin_login(request: Request, credentials: dict):
    password = credentials.get("password") or ""
    if not isinstance(password, str) or not ADMIN_PASSWORD_HASH:
        raise HTTPException(status_code=401, detail="Wrong password")
    # bcrypt only reads the first 72 bytes
    password_bytes = password.encode()[:72]
    if bcrypt.checkpw(password_bytes, ADMIN_PASSWORD_HASH.encode()):
        return {"token": create_token()}
    raise HTTPException(status_code=401, detail="Wrong password")


@app.get("/offers")
async def get_offers():
    offers = []
    async for offer in offers_collection.find():
        offers.append(offer_serializer(offer))
    return offers


@app.get("/browse")
async def browse_offers(
    page: int = 1,
    limit: int = 12,
    category: str = "",
    area: str = "",
    search: str = "",
    sort: str = "newest",
):
    page = max(page, 1)
    limit = min(max(limit, 1), 50)
    today = datetime.now(timezone.utc).date().isoformat()

    # Expired offers are hidden; offers with no expiry date stay visible
    conditions = [
        {"$or": [{"expiry_date": None}, {"expiry_date": ""}, {"expiry_date": {"$gte": today}}]}
    ]
    if category:
        conditions.append({"category": category})
    if area:
        conditions.append({"area": area})
    if search:
        pattern = {"$regex": re.escape(search), "$options": "i"}
        conditions.append({"$or": [{"shop_name": pattern}, {"title": pattern}]})
    query = {"$and": conditions}

    if sort == "expiry":
        sort_stage = {"_expiry_key": 1, "_id": -1}
    elif sort == "shop":
        sort_stage = {"_shop_key": 1, "_id": -1}
    else:
        sort_stage = {"_id": -1}

    total = await offers_collection.count_documents(query)
    pipeline = [
        {"$match": query},
        {
            "$addFields": {
                "_expiry_key": {
                    "$cond": [{"$in": ["$expiry_date", [None, ""]]}, "9999-12-31", "$expiry_date"]
                },
                "_shop_key": {"$toLower": "$shop_name"},
            }
        },
        {"$sort": sort_stage},
        {"$skip": (page - 1) * limit},
        {"$limit": limit},
        {"$project": {"_expiry_key": 0, "_shop_key": 0}},
    ]
    items = [offer_serializer(o) async for o in offers_collection.aggregate(pipeline)]
    return {
        "items": items,
        "total": total,
        "page": page,
        "pages": max(math.ceil(total / limit), 1),
    }


@app.get("/filters")
async def get_filters():
    categories = await offers_collection.distinct("category")
    areas = await offers_collection.distinct("area")
    return {
        "categories": sorted(c for c in categories if c),
        "areas": sorted(a for a in areas if a),
    }


@app.get("/offers/{offer_id}")
async def get_offer(offer_id: str):
    offer = await offers_collection.find_one({"_id": ObjectId(offer_id)})
    if offer is None:
        raise HTTPException(status_code=404, detail="Offer not found")
    return offer_serializer(offer)


@app.post("/offers")
async def create_offer(offer: Offer, authorization: str = Header(None)):
    verify_token(authorization)
    result = await offers_collection.insert_one(offer.model_dump())
    new_offer = await offers_collection.find_one({"_id": result.inserted_id})
    return offer_serializer(new_offer)


@app.put("/offers/{offer_id}")
async def update_offer(offer_id: str, offer: Offer, authorization: str = Header(None)):
    verify_token(authorization)
    result = await offers_collection.update_one(
        {"_id": ObjectId(offer_id)}, {"$set": offer.model_dump()}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Offer not found")
    updated_offer = await offers_collection.find_one({"_id": ObjectId(offer_id)})
    return offer_serializer(updated_offer)


@app.delete("/offers/{offer_id}")
async def delete_offer(offer_id: str, authorization: str = Header(None)):
    verify_token(authorization)
    result = await offers_collection.delete_one({"_id": ObjectId(offer_id)})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Offer not found")
    return {"message": "Offer deleted"}


@app.post("/upload-image")
async def upload_image(file: UploadFile = File(...), authorization: str = Header(None)):
    verify_token(authorization)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Only image files are allowed")
    result = cloudinary.uploader.upload(file.file, folder="shopprs")
    return {"image_url": result["secure_url"]}