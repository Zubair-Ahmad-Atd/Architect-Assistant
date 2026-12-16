"""Step 4: the 6th wrong login in a minute gets 429."""
from app.security import ratelimit
from .helpers import login, register


def test_sixth_wrong_login_is_429(make_client):
    c = make_client()
    email = register(c)
    for i in range(5):
        assert login(c, email, "wrong-password").status_code == 400, f"try {i + 1}"
    r = login(c, email, "wrong-password")
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 0
    # locked for this minute, even with the right password
    assert login(c, email).status_code == 429


def test_lock_is_per_email(make_client):
    c = make_client()
    victim, other = register(c), register(c)
    for _ in range(5):
        login(c, victim, "wrong-password")
    assert login(c, victim).status_code == 429
    assert login(c, other).status_code == 204


def test_good_logins_are_not_counted(make_client):
    c = make_client()
    email = register(c)
    for _ in range(8):
        assert login(c, email).status_code == 204


def test_window_ends(make_client):
    c = make_client()
    email = register(c)
    for _ in range(5):
        login(c, email, "wrong-password")
    assert login(c, email).status_code == 429
    # pretend the minute is over (same thing Redis does when the key expires)
    r = ratelimit._redis()
    for k in r.scan_iter("rl:login*"):
        r.delete(k)
    assert login(c, email).status_code == 204
