"""Phase 8 step 4 and the security check: a third job at once gets 429; another user's job gives
404; a stuck job is killed at 60 s. Also: the whole path through Redis and a real RQ worker."""
import time
import uuid

import pytest
import redis
from rq import Queue

from app.layout import routes as layout_routes
from app.layout import tasks
from app.layout.settings import Phase8Settings, get_phase8_settings
from app.layout.worker import NaqshaWorker

from .helpers import small_case


def make_project(client, site=None, brief=True):
    pid = client.post("/api/projects", json={"name": "Phase 8"}).json()["id"]
    if site is not False:
        s, _ = small_case() if site is None else (site, None)
        assert client.put(f"/api/projects/{pid}/site", json=s).status_code == 200
    if brief:
        b = {"household": {"members": 4, "cars": 0}, "floors": [
            {"level": 0, "use": "family", "bedrooms": 1, "extras": ["drawing"]},
            {"level": 1, "use": "family", "bedrooms": 2, "extras": []}]}
        r = client.put(f"/api/projects/{pid}/brief", json=b)
        assert r.status_code == 200, r.text
    return pid


@pytest.fixture
def no_queue(monkeypatch):
    """Jobs are written but not sent to Redis (no worker in these tests)."""
    sent = []
    monkeypatch.setattr(layout_routes, "enqueue_layout", lambda jid: sent.append(jid))
    return sent


def test_defaults_match_the_roadmap():
    st = Phase8Settings(_env_file=None)
    assert (st.layout_solver_s, st.layout_job_s, st.layout_jobs_per_user) == (30.0, 60.0, 2)
    assert st.layout_result_ttl_s == 86400


def test_queue_returns_job_id_and_status(client, no_queue):
    pid = make_project(client)
    r = client.post(f"/api/projects/{pid}/layout", json={})
    assert r.status_code == 202
    jid = r.json()["job_id"]
    assert no_queue == [jid]
    j = client.get(f"/api/jobs/{jid}").json()
    assert j["status"] == "queued" and j["progress"] == 0
    assert j["weights"] == {"area": 30, "cost": 25, "daylight": 25, "privacy": 20}


def test_third_job_at_once_gets_429(client, no_queue):
    pid = make_project(client)
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202
    r = client.post(f"/api/projects/{pid}/layout")
    assert r.status_code == 429
    assert "Retry-After" in r.headers


def test_limit_is_per_user(user_client, no_queue):
    a, _ = user_client()
    b, _ = user_client()
    pa, pb = make_project(a), make_project(b)
    for _ in range(2):
        assert a.post(f"/api/projects/{pa}/layout").status_code == 202
    assert b.post(f"/api/projects/{pb}/layout").status_code == 202


def test_finished_job_frees_a_slot(client, no_queue, db):
    from sqlalchemy import text
    pid = make_project(client)
    j1 = client.post(f"/api/projects/{pid}/layout").json()["job_id"]
    client.post(f"/api/projects/{pid}/layout")
    with db.begin() as c:
        c.execute(text("update jobs set status='finished' where id=:i"), {"i": j1})
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202


def test_job_nobody_picked_up_stops_blocking(client, no_queue, db):
    from sqlalchemy import text
    pid = make_project(client)
    client.post(f"/api/projects/{pid}/layout")
    client.post(f"/api/projects/{pid}/layout")
    with db.begin() as c:
        c.execute(text("update jobs set created_at = now() - interval '10 minutes'"))
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202


def test_another_users_job_is_404(user_client, no_queue):
    a, _ = user_client()
    b, _ = user_client()
    pid = make_project(a)
    jid = a.post(f"/api/projects/{pid}/layout").json()["job_id"]
    assert b.get(f"/api/jobs/{jid}").status_code == 404
    assert a.get(f"/api/jobs/{uuid.uuid4()}").status_code == 404
    assert b.post(f"/api/projects/{pid}/layout").status_code == 404
    assert b.get(f"/api/projects/{pid}/layout").status_code == 404


def test_needs_login(make_client):
    c = make_client()
    assert c.get(f"/api/jobs/{uuid.uuid4()}").status_code == 401
    assert c.post(f"/api/projects/{uuid.uuid4()}/layout").status_code == 401


def test_missing_plot_or_rooms_is_409(client, no_queue):
    p1 = make_project(client, site=False, brief=False)
    assert client.post(f"/api/projects/{p1}/layout").status_code == 409
    p2 = make_project(client, brief=False)
    r = client.post(f"/api/projects/{p2}/layout")
    assert r.status_code == 409 and "Needs" in r.json()["detail"]


def test_bad_weights_are_422(client, no_queue):
    pid = make_project(client)
    for w in ({"area": -1}, {"area": 101}, {"beauty": 10}, {"area": "NaN"}):
        assert client.post(f"/api/projects/{pid}/layout", json={"weights": w}).status_code == 422


def test_redis_down_is_503(client, monkeypatch):
    def boom(jid):
        raise redis.ConnectionError("down")
    monkeypatch.setattr(layout_routes, "enqueue_layout", boom)
    pid = make_project(client)
    assert client.post(f"/api/projects/{pid}/layout").status_code == 503
    # the failed job does not hold a slot
    monkeypatch.setattr(layout_routes, "enqueue_layout", lambda jid: None)
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202
    assert client.post(f"/api/projects/{pid}/layout").status_code == 202


def _settings(**kw):
    base = Phase8Settings(_env_file=None).model_dump()
    base.update(kw)
    return Phase8Settings(_env_file=None, **base)


def test_stuck_job_is_killed_at_the_limit(client, no_queue, monkeypatch):
    """A short limit (4 s) so this runs fast; the next test uses the real 60 s."""
    pid = make_project(client)
    jid = client.post(f"/api/projects/{pid}/layout").json()["job_id"]
    monkeypatch.setattr(tasks, "get_phase8_settings", lambda: _settings(layout_job_s=4))
    t = time.monotonic()
    out = tasks.run_layout(jid, child="stall")
    took = time.monotonic() - t
    assert out["status"] == "killed"
    assert 4 <= took < 12
    j = client.get(f"/api/jobs/{jid}").json()
    assert j["status"] == "killed" and "4 s limit" in j["error"]


def test_stuck_job_is_killed_at_60_seconds(client, no_queue):
    """The real limit from the settings: a solver that never answers is stopped at 60 s."""
    assert get_phase8_settings().layout_job_s == 60
    pid = make_project(client)
    jid = client.post(f"/api/projects/{pid}/layout").json()["job_id"]
    t = time.monotonic()
    out = tasks.run_layout(jid, child="stall")
    took = time.monotonic() - t
    assert out["status"] == "killed"
    assert 60 <= took < 70
    assert client.get(f"/api/jobs/{jid}").json()["status"] == "killed"


def test_whole_path_through_redis_and_a_worker(client, monkeypatch):
    """POST queues the job on Redis, a real RQ worker (the Windows-safe class) runs it, GET shows
    the options, every one passed the checker, and choosing one makes it the project's plan."""
    st = get_phase8_settings()
    monkeypatch.setattr(tasks, "get_phase8_settings", lambda: _settings(layout_solver_s=20, layout_queue=st.layout_queue))
    conn = redis.Redis.from_url(st.redis_url)
    q = Queue(st.layout_queue, connection=conn)
    q.empty()
    pid = make_project(client)
    jid = client.post(f"/api/projects/{pid}/layout", json={"weights": {"area": 10, "cost": 10, "daylight": 70,
                                                                        "privacy": 10}}).json()["job_id"]
    assert len(q) == 1
    w = NaqshaWorker([q], connection=conn)
    w.work(burst=True)
    j = client.get(f"/api/jobs/{jid}").json()
    assert j["status"] == "finished", j
    assert j["progress"] == 100
    assert 1 <= len(j["options"]) <= 5
    assert [o["rank"] for o in j["options"]] == list(range(1, len(j["options"]) + 1))
    for o in j["options"]:
        assert o["detail"]["check"]["passed"] is True
        assert o["plan"]["plan_version"] == 1
    # the latest options for the options view
    lay = client.get(f"/api/projects/{pid}/layout").json()
    assert lay["job"]["id"] == jid and len(lay["job"]["options"]) == len(j["options"])
    # rank with other weights
    r = client.post(f"/api/projects/{pid}/layout/rank",
                    json={"weights": {"area": 0, "cost": 100, "daylight": 0, "privacy": 0}}).json()
    costs = [o["scores"]["cost"] for o in r["options"]]
    assert costs == sorted(costs, reverse=True)
    # choose one: it becomes the drawn plan, and the Phase 5 check and Phase 7 structure accept it
    oid = j["options"][-1]["id"]
    assert client.post(f"/api/projects/{pid}/layout/options/{oid}/choose").status_code == 200
    plan = client.get(f"/api/projects/{pid}/plan").json()
    assert plan["plan"]["floors"] == j["options"][-1]["plan"]["floors"]
    chk = client.post(f"/api/projects/{pid}/check", json={}).json()
    assert chk["passed"] is True
    s = client.post(f"/api/projects/{pid}/structure", json={}).json()
    assert not [f for f in s["flags"] if f["code"] == "column_in_room"]
    q.empty()


def test_another_users_option_cannot_be_chosen(user_client, no_queue):
    a, _ = user_client()
    b, _ = user_client()
    pa = make_project(a)
    pb = make_project(b)
    assert b.post(f"/api/projects/{pb}/layout/options/{uuid.uuid4()}/choose").status_code == 404
    assert b.post(f"/api/projects/{pa}/layout/options/{uuid.uuid4()}/choose").status_code == 404
