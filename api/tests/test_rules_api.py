from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes.rules import router

app = FastAPI()
app.include_router(router)
client = TestClient(app)


def test_list_packs():
    r = client.get("/api/rules")
    assert r.status_code == 200
    packs = {p["pack"]: p for p in r.json()}
    assert "karachi_sbca" in packs
    assert packs["karachi_sbca"]["rule_count"] > 0


def test_get_pack():
    r = client.get("/api/rules/karachi_sbca")
    assert r.status_code == 200
    body = r.json()
    assert body["summary"]["total"] == len(body["rules"])
    for rule in body["rules"]:
        assert rule["id"] and rule["source"]["clause"]
        assert isinstance(rule["needs_check"], bool)
    assumed = [x for x in body["rules"] if x["assumed"]]
    assert assumed and all(x["needs_check"] for x in assumed)


def test_unknown_pack_404():
    assert client.get("/api/rules/lahore_lda").status_code == 404


def test_bad_name_rejected():
    assert client.get("/api/rules/..%2F..%2Fpyproject").status_code in (400, 404)
    assert client.get("/api/rules/Karachi-SBCA").status_code == 400
