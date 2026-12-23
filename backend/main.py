from fastapi import FastAPI, HTTPException, Header, UploadFile, File
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from bson import ObjectId
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os
import shutil
import uuid

from models import Offer

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

client = AsyncIOMotorClient(os.getenv("MONGO_URI"))
db = client[os.getenv("DB_NAME")]
offers_collection = db["offers"]

ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD")
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN")


def offer_serializer(offer) -> dict:
    offer["_id"] = str(offer["_id"])
    return offer


def verify_token(authorization: str = Header(None)):
    if authorization != f"Bearer {ADMIN_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/")
def read_root():
    return {"message": "Backend is running"}


@app.post("/admin-login")
async def admin_login(credentials: dict):
    if credentials.get("password") == ADMIN_PASSWORD:
        return {"token": ADMIN_TOKEN}
    raise HTTPException(status_code=401, detail="Wrong password")


@app.get("/offers")
async def get_offers():
    offers = []
    async for offer in offers_collection.find():
        offers.append(offer_serializer(offer))
    return offers


@app.get("/offers/{offer_id}")
async def get_offer(offer_id: str):
    offer = await offers_collection.find_one({"_id": ObjectId(offer_id)})
    if offer is None:
        raise HTTPException(status_code=404, detail="Offer not found")
    return offer_serializer(offer)


@app.post("/offers")
async def create_offer(offer: Offer, authorization: str = Header(None)):
    verify_token(authorization)
    result = await offers_collection.insert_one(offer.dict())
    new_offer = await offers_collection.find_one({"_id": result.inserted_id})
    return offer_serializer(new_offer)


@app.put("/offers/{offer_id}")
async def update_offer(offer_id: str, offer: Offer, authorization: str = Header(None)):
    verify_token(authorization)
    result = await offers_collection.update_one(
        {"_id": ObjectId(offer_id)}, {"$set": offer.dict()}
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
    ext = file.filename.split(".")[-1]
    filename = f"{uuid.uuid4()}.{ext}"
    filepath = f"uploads/{filename}"
    with open(filepath, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return {"image_url": f"http://localhost:8000/uploads/{filename}"}