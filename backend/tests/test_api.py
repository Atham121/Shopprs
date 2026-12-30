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
    assert res.json()["token"] == "test-token"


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