"""Step 1: sign up, log in, log out, cookie flags, argon2 hashes, 401 without cookie."""
from http.cookies import SimpleCookie

from sqlalchemy import text

from .helpers import PASSWORD, login, register


def _set_cookie(resp):
    raw = resp.headers.get("set-cookie")
    assert raw, "no Set-Cookie header"
    jar = SimpleCookie()
    jar.load(raw)
    (name, morsel), = jar.items()
    return name, morsel, raw.lower()


def test_register_then_login_sets_cookie(make_client):
    c = make_client()
    email = register(c)
    r = login(c, email)
    assert r.status_code == 204
    name, morsel, _ = _set_cookie(r)
    assert name == "naqsha_auth"
    assert morsel.value


def test_cookie_flags(make_client):
    c = make_client()
    r = login(c, register(c))
    _, morsel, raw = _set_cookie(r)
    assert "httponly" in raw
    assert "secure" in raw
    assert "samesite=lax" in raw
    assert morsel["path"] == "/"
    assert int(morsel["max-age"]) > 0


def test_me_needs_cookie(make_client):
    c = make_client()
    assert c.get("/api/users/me").status_code == 401
    email = register(c)
    assert c.get("/api/users/me").status_code == 401        # registered, but not logged in
    login(c, email)
    r = c.get("/api/users/me")
    assert r.status_code == 200 and r.json()["email"] == email
    assert "hashed_password" not in r.json()


def test_bad_cookie_401(make_client):
    c = make_client()
    c.cookies.set("naqsha_auth", "not-a-real-token", domain="testserver")
    assert c.get("/api/users/me").status_code == 401


def test_logout_kills_the_token(make_client):
    c = make_client()
    login(c, register(c))
    token = c.cookies.get("naqsha_auth")
    assert c.post("/api/auth/logout").status_code == 204
    assert c.get("/api/users/me").status_code == 401
    # even if someone kept a copy of the old cookie, it no longer works
    thief = make_client()
    thief.cookies.set("naqsha_auth", token, domain="testserver")
    assert thief.get("/api/users/me").status_code == 401


def test_wrong_password_400(make_client):
    c = make_client()
    email = register(c)
    assert login(c, email, "wrong-password-1").status_code == 400
    assert login(c, "nobody@example.com").status_code == 400


def test_duplicate_email_rejected(make_client):
    c = make_client()
    email = register(c)
    r = c.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    assert r.status_code == 400


def test_weak_password_rejected(make_client):
    c = make_client()
    r = c.post("/api/auth/register", json={"email": "a@example.com", "password": "short"})
    assert r.status_code == 400


def test_register_cannot_make_superuser(make_client):
    c = make_client()
    r = c.post("/api/auth/register",
               json={"email": "x@example.com", "password": PASSWORD, "is_superuser": True})
    assert r.status_code == 201
    assert r.json()["is_superuser"] is False


def test_db_holds_only_argon2_hashes(make_client, db):
    c = make_client()
    for _ in range(3):
        register(c)
    with db.connect() as conn:
        hashes = conn.scalars(text("select hashed_password from users")).all()
    assert len(hashes) == 3
    for h in hashes:
        assert h.startswith("$argon2id$"), h
        assert PASSWORD not in h
