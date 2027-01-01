import jwt
from datetime import datetime, timedelta, timezone

def test_root_is_running(client):
    res = client.get("/")
    assert res.status_code == 200
    assert res.json() == {"message": "Backend is running"}


def test_offers_start_empty(client):
    res = client.get("/offers")
    assert res.status_code == 200
    assert res.json() == []


def test_login_with_wrong_password_is_rejected(client):
    res = client.post("/admin-login", json={"password": "wrong"})
    assert res.status_code == 401


def test_login_with_correct_password_returns_token(client):
    res = client.post("/admin-login", json={"password": "test-password"})
    assert res.status_code == 200
    assert res.json()["token"]


def test_create_offer_requires_token(client, sample_offer):
    res = client.post("/offers", json=sample_offer)
    assert res.status_code == 401


def test_create_offer_rejects_wrong_token(client, sample_offer):
    res = client.post("/offers", json=sample_offer, headers={"Authorization": "Bearer nope"})
    assert res.status_code == 401


def test_create_and_list_offer(client, auth, sample_offer):
    created = client.post("/offers", json=sample_offer, headers=auth)
    assert created.status_code == 200
    body = created.json()
    assert body["shop_name"] == "FreshMart"
    assert "_id" in body

    listed = client.get("/offers").json()
    assert len(listed) == 1
    assert listed[0]["_id"] == body["_id"]


def test_create_offer_missing_required_field(client, auth, sample_offer):
    del sample_offer["area"]
    res = client.post("/offers", json=sample_offer, headers=auth)
    assert res.status_code == 422


def test_get_single_offer(client, auth, sample_offer):
    offer_id = client.post("/offers", json=sample_offer, headers=auth).json()["_id"]
    res = client.get(f"/offers/{offer_id}")
    assert res.status_code == 200
    assert res.json()["title"] == "20% off groceries"


def test_update_offer(client, auth, sample_offer):
    offer_id = client.post("/offers", json=sample_offer, headers=auth).json()["_id"]
    sample_offer["title"] = "30% off groceries"
    res = client.put(f"/offers/{offer_id}", json=sample_offer, headers=auth)
    assert res.status_code == 200
    assert res.json()["title"] == "30% off groceries"


def test_update_requires_token(client, auth, sample_offer):
    offer_id = client.post("/offers", json=sample_offer, headers=auth).json()["_id"]
    res = client.put(f"/offers/{offer_id}", json=sample_offer)
    assert res.status_code == 401


def test_delete_offer(client, auth, sample_offer):
    offer_id = client.post("/offers", json=sample_offer, headers=auth).json()["_id"]
    res = client.delete(f"/offers/{offer_id}", headers=auth)
    assert res.status_code == 200
    assert client.get("/offers").json() == []


def test_delete_requires_token(client, auth, sample_offer):
    offer_id = client.post("/offers", json=sample_offer, headers=auth).json()["_id"]
    res = client.delete(f"/offers/{offer_id}")
    assert res.status_code == 401
    assert len(client.get("/offers").json()) == 1


def test_upload_requires_token(client):
    res = client.post("/upload-image", files={"file": ("a.png", b"data", "image/png")})
    assert res.status_code == 401



def test_expired_token_is_rejected(client, sample_offer):
    import main
    expired = jwt.encode(
        {"sub": "admin", "exp": datetime.now(timezone.utc) - timedelta(hours=1)},
        main.JWT_SECRET,
        algorithm="HS256",
    )
    res = client.post(
        "/offers", json=sample_offer, headers={"Authorization": f"Bearer {expired}"}
    )
    assert res.status_code == 401
    assert res.json()["detail"] == "Token expired"


def test_token_with_wrong_secret_is_rejected(client, sample_offer):
    fake = jwt.encode(
        {"sub": "admin", "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        "a-completely-different-secret-key-1234567890",
        algorithm="HS256",
    )
    res = client.post(
        "/offers", json=sample_offer, headers={"Authorization": f"Bearer {fake}"}
    )
    assert res.status_code == 401


def test_garbage_token_is_rejected(client, sample_offer):
    res = client.post(
        "/offers", json=sample_offer, headers={"Authorization": "Bearer not-a-token"}
    )
    assert res.status_code == 401


def test_login_is_rate_limited(client):
    for _ in range(5):
        res = client.post("/admin-login", json={"password": "wrong"})
        assert res.status_code == 401
    res = client.post("/admin-login", json={"password": "wrong"})
    assert res.status_code == 429



def test_browse_paginates(client, auth, sample_offer):
    for i in range(5):
        offer = dict(sample_offer, shop_name=f"Shop{i}")
        client.post("/offers", json=offer, headers=auth)
    first = client.get("/browse?page=1&limit=2").json()
    assert first["total"] == 5
    assert first["pages"] == 3
    assert len(first["items"]) == 2
    last = client.get("/browse?page=3&limit=2").json()
    assert len(last["items"]) == 1


def test_browse_filters_and_hides_expired(client, auth, sample_offer):
    client.post("/offers", json=sample_offer, headers=auth)
    expired = dict(sample_offer, shop_name="OldShop", expiry_date="2020-01-01")
    client.post("/offers", json=expired, headers=auth)
    gym = dict(sample_offer, shop_name="FitZone", category="gym")
    client.post("/offers", json=gym, headers=auth)

    assert client.get("/browse").json()["total"] == 2
    assert client.get("/browse?category=gym").json()["total"] == 1
    assert client.get("/browse?search=fitzone").json()["total"] == 1



def test_filters_lists_categories_and_areas(client, auth, sample_offer):
    client.post("/offers", json=sample_offer, headers=auth)
    gym = dict(sample_offer, category="gym", area="muweilah")
    client.post("/offers", json=gym, headers=auth)
    res = client.get("/filters").json()
    assert res["categories"] == ["gym", "supermarket"]
    assert res["areas"] == ["muweilah", "rolla"]


def test_root_accepts_head_requests(client):
    assert client.head("/").status_code == 200