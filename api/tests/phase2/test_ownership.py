"""Step 3 security checks.

User A gets 404 on user B's project, and a request with no cookie gets 401. The routes are
found automatically from the app, so a route added in a later phase is checked too.
"""
import uuid

import pytest


# A body that would succeed if the check were missing, per method.
BODY = {"PATCH": {"name": "hacked"}, "PUT": {"name": "hacked"}, "POST": {}}


def project_routes(app):
    """Every (method, path) under /api/projects, read from the app's OpenAPI schema."""
    out = []
    for path, ops in app.openapi()["paths"].items():
        if path.startswith("/api/projects"):
            for m in ops:
                if m in ("get", "post", "put", "patch", "delete"):
                    out.append((m.upper(), path))
    return out


def test_routes_were_found(app):
    routes = project_routes(app)
    with_id = [x for x in routes if "{project_id}" in x[1]]
    assert ("GET", "/api/projects/{project_id}") in with_id
    assert ("PATCH", "/api/projects/{project_id}") in with_id
    assert ("DELETE", "/api/projects/{project_id}") in with_id
    assert ("GET", "/api/projects") in routes and ("POST", "/api/projects") in routes


def test_other_users_project_is_404_on_every_route(app, user_client):
    a, _ = user_client()
    b, _ = user_client()
    pid = b.post("/api/projects", json={"name": "B's secret"}).json()["id"]

    checked = 0
    for method, path in project_routes(app):
        if "{project_id}" not in path:
            continue
        url = path.replace("{project_id}", pid)
        r = a.request(method, url, json=BODY.get(method))
        assert r.status_code == 404, f"{method} {path} gave {r.status_code} to another user"
        checked += 1
    assert checked >= 3

    # B's project is untouched and still B's
    r = b.get(f"/api/projects/{pid}")
    assert r.status_code == 200 and r.json()["name"] == "B's secret"


def test_missing_project_looks_the_same(user_client):
    """A real id that is not yours and a random id give the same answer."""
    a, _ = user_client()
    b, _ = user_client()
    pid = b.post("/api/projects", json={"name": "B"}).json()["id"]
    theirs = a.get(f"/api/projects/{pid}")
    random = a.get(f"/api/projects/{uuid.uuid4()}")
    assert theirs.status_code == random.status_code == 404
    assert theirs.json() == random.json()


def test_no_cookie_is_401_on_every_route(app, make_client, user_client):
    owner, _ = user_client()
    pid = owner.post("/api/projects", json={"name": "x"}).json()["id"]
    anon = make_client()
    for method, path in project_routes(app):
        url = path.replace("{project_id}", pid)
        body = BODY.get(method) if "{project_id}" in path else {"name": "x"}
        r = anon.request(method, url, json=body)
        assert r.status_code == 401, f"{method} {path} gave {r.status_code} without a cookie"


@pytest.mark.parametrize("bad_id", ["1", "../users", "00000000-0000-0000-0000-00000000000Z"])
def test_garbage_ids_never_500(user_client, bad_id):
    a, _ = user_client()
    assert a.get(f"/api/projects/{bad_id}").status_code in (404, 422)
