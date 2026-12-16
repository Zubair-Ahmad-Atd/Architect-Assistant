from pathlib import Path
import redis
from fastapi import FastAPI
from rq import Queue
from rq.job import Job
from sqlalchemy import create_engine, text
from app.config import settings
from app.jobs import ping_job

app = FastAPI()

from app.routes.rules import router as rules_router
app.include_router(rules_router)

from app.wiring import add_phase2
add_phase2(app)

engine = create_engine(settings.database_url, pool_pre_ping=True)
r = redis.from_url(settings.redis_url)
q = Queue(connection=r)



def check(fn):
    try:
        fn()
        return "ok"
    except Exception as e:
        return f"error: {e}"

def pg():
    with engine.connect() as c:
        c.execute(text("SELECT 1"))

def gis():
    with engine.connect() as c:
        c.execute(text("SELECT postgis_version()"))

def storage():
    p = Path(settings.storage_dir)
    p.mkdir(exist_ok=True)
    (p / ".health").write_text("ok")

@app.get("/api/health")
def health():
    return {
        "postgres": check(pg),
        "postgis": check(gis),
        "redis": check(r.ping),
        "storage": check(storage),
    }

@app.post("/api/test-job")
def test_job():
    return {"id": q.enqueue(ping_job).id}

@app.get("/api/test-job/{job_id}")
def job_status(job_id: str):
    job = Job.fetch(job_id, connection=r)
    return {"status": job.get_status(), "result": job.result}