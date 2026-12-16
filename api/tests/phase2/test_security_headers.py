"""Step 4: security headers and the CORS allowlist from CORS_ORIGINS."""

GOOD_ORIGIN = "http://localhost:3000"
EVIL_ORIGIN = "https://evil.example"


def test_security_headers(make_client):
    c = make_client()
    r = c.get("/api/projects")                       # 401, but headers are still set
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert "default-src 'none'" in h["content-security-policy"]
    assert h["cache-control"] == "no-store"
    assert "max-age" in h["strict-transport-security"]   # test client uses https


def test_cors_allows_listed_origin(make_client):
    c = make_client()
    r = c.options("/api/projects", headers={
        "Origin": GOOD_ORIGIN, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == GOOD_ORIGIN
    assert r.headers["access-control-allow-credentials"] == "true"


def test_cors_blocks_other_origin(make_client):
    c = make_client()
    r = c.options("/api/projects", headers={
        "Origin": EVIL_ORIGIN, "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in r.headers
    r = c.get("/api/users/me", headers={"Origin": EVIL_ORIGIN})
    assert "access-control-allow-origin" not in r.headers


def test_write_from_other_origin_is_403(user_client):
    c, _ = user_client()
    r = c.post("/api/projects", json={"name": "x"}, headers={"Origin": EVIL_ORIGIN})
    assert r.status_code == 403
    assert c.get("/api/projects").json() == []
    r = c.post("/api/projects", json={"name": "x"}, headers={"Origin": GOOD_ORIGIN})
    assert r.status_code == 201
