import os

# Set test settings BEFORE main.py is imported, so tests never use your real .env values.
os.environ["MONGO_URI"] = "mongodb://localhost:27017"
os.environ["DB_NAME"] = "test_db"
os.environ["ADMIN_PASSWORD"] = "test-password"
os.environ["ADMIN_TOKEN"] = "test-token"
os.environ["FRONTEND_URL"] = "http://localhost:3000"

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient


@pytest.fixture
def client(monkeypatch):
    import main

    # Swap the real Atlas collection for a fresh in-memory fake for every test.
    fake_collection = AsyncMongoMockClient()["test_db"]["offers"]
    monkeypatch.setattr(main, "offers_collection", fake_collection)
    return TestClient(main.app)


@pytest.fixture
def auth():
    return {"Authorization": "Bearer test-token"}


@pytest.fixture
def sample_offer():
    return {
        "shop_name": "FreshMart",
        "category": "supermarket",
        "area": "rolla",
        "title": "20% off groceries",
        "discount": "20%",
        "images": ["https://example.com/a.jpg"],
        "expiry_date": "2030-01-01",
    }