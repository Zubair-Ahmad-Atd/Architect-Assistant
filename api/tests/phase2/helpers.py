"""Helpers shared by the phase 2 tests."""
import uuid

from fastapi.testclient import TestClient

PASSWORD = "correct-horse-42"


def register(client: TestClient, email: str | None = None, password: str = PASSWORD) -> str:
    email = email or f"user-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": password})
    assert r.status_code == 201, r.text
    return email


def login(client: TestClient, email: str, password: str = PASSWORD):
    return client.post("/api/auth/login", data={"username": email, "password": password})

