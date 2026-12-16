"""Layout routes (Phase 8, step 4). The solver never runs inside a web request.

POST /api/projects/{project_id}/layout            queue a layout job. Body (optional):
                                                   {"weights": {"area": 30, "cost": 25, "daylight": 25,
                                                                "privacy": 20}}
                                                   202 {job_id, status, poll}. 409 if the plot or the rooms
                                                   are missing. 429 if 2 jobs are already queued or running
                                                   for this user. 503 if Redis is not running.
GET  /api/jobs/{job_id}                            status, progress, message; the options when finished.
                                                   Another user's job (or a wrong id) gives 404.
GET  /api/projects/{project_id}/layout             the latest layout job of the project and its options
GET  /api/projects/{project_id}/layout/programme   what the solver will place on each floor (any use):
                                                   rooms, sizes, how each is treated, notes. No solving.
POST /api/projects/{project_id}/layout/rank        {"weights": {...}} -> the latest options in order
POST /api/projects/{project_id}/layout/options/{option_id}/choose
                                                   use this option: its plan becomes the project's drawn
                                                   plan (City rules and Structure steps then show it)
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.layout.models import ACTIVE, JobRow, LayoutOptionRow
from app.layout.queue import enqueue_layout
from app.layout.score import DEFAULT_WEIGHTS, rank
from app.layout.settings import get_phase8_settings
from app.layout.tasks import NotReady, programme, programme_full, solver_seconds
from app.projects.deps import owned_project
from app.projects.models import ProjectRow

router = APIRouter(tags=["layout"])

QUEUE_STALE_S = 300          # a job nobody picked up for 5 minutes no longer blocks new ones


class Weights(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    area: float = Field(default=30, ge=0, le=100)
    cost: float = Field(default=25, ge=0, le=100)
    daylight: float = Field(default=25, ge=0, le=100)
    privacy: float = Field(default=20, ge=0, le=100)


class LayoutIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    weights: Optional[Weights] = None


class RankIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    weights: Weights


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _stale(job: JobRow) -> str | None:
    """Why an active job can be given up on, or None."""
    st = get_phase8_settings()
    now = _now()
    if job.status == "queued" and job.created_at and now - job.created_at > timedelta(seconds=QUEUE_STALE_S):
        return "No worker picked this job up. Start the worker (see PHASE8.md) and press Generate again."
    if job.status == "running" and job.started_at and \
            now - job.started_at > timedelta(seconds=st.layout_job_s + 400 + 60):   # any-use jobs run up to +400 s
        return "The worker stopped while it was running this job. Press Generate again."
    return None


def option_out(o: LayoutOptionRow, full: bool = True) -> dict:
    out = {"id": str(o.id), "label": o.label, "variant": o.variant,
           "variant_label": o.detail.get("variant_label"), "rank": o.rank, "total": o.total,
           "scores": o.scores, "cost_pkr": o.cost_pkr, "chosen": o.chosen}
    if full:
        out["plan"] = o.plan
        out["detail"] = o.detail
    return out


async def _options(session: AsyncSession, job_id: uuid.UUID) -> list[LayoutOptionRow]:
    return list((await session.scalars(select(LayoutOptionRow).where(LayoutOptionRow.job_id == job_id)
                                       .order_by(LayoutOptionRow.rank))).all())


async def job_out(session: AsyncSession, job: JobRow, full: bool) -> dict:
    why = _stale(job) if job.status in ACTIVE else None
    if why:
        job.status, job.error, job.finished_at = "failed", why, _now()
        await session.commit()
    out = {"id": str(job.id), "kind": job.kind, "project_id": str(job.project_id), "status": job.status,
           "progress": job.progress, "message": job.message, "error": job.error,
           "weights": job.weights or DEFAULT_WEIGHTS,
           "created_at": job.created_at.isoformat() if job.created_at else None,
           "started_at": job.started_at.isoformat() if job.started_at else None,
           "finished_at": job.finished_at.isoformat() if job.finished_at else None}
    if job.status == "finished":
        out["options"] = [option_out(o, full) for o in await _options(session, job.id)]
    if job.result:
        out["rejected"] = job.result.get("rejected", [])
        out["dropped"] = job.result.get("dropped", [])
        out["notes"] = job.result.get("notes", [])
        out["typical_floors"] = job.result.get("typical_floors", {})
        out["context"] = job.result.get("context")
        out["seconds"] = job.result.get("job_seconds")
    return out


@router.post("/api/projects/{project_id}/layout", status_code=202)
async def start_layout(body: LayoutIn | None = None, project: ProjectRow = Depends(owned_project),
                       user: User = Depends(current_active_user),
                       session: AsyncSession = Depends(get_async_session)):
    body = body or LayoutIn()
    try:
        programme(project)
    except NotReady as e:
        raise HTTPException(409, str(e))
    st = get_phase8_settings()
    # one user at a time through this check, so two quick clicks cannot both get past it
    await session.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"layout:{user.id}"})
    active = list((await session.scalars(select(JobRow).where(JobRow.owner_id == user.id,
                                                              JobRow.status.in_(ACTIVE)))).all())
    for j in active:
        why = _stale(j)
        if why:
            j.status, j.error, j.finished_at = "failed", why, _now()
    busy = [j for j in active if j.status in ACTIVE]
    if len(busy) >= st.layout_jobs_per_user:
        await session.commit()
        raise HTTPException(429, detail=f"You already have {len(busy)} layout jobs running. Wait for one to "
                                        "finish and try again.", headers={"Retry-After": "30"})
    weights = (body.weights or Weights()).model_dump()
    job = JobRow(owner_id=user.id, project_id=project.id, kind="layout", status="queued", progress=0,
                 message="Waiting for the worker", weights=weights)
    session.add(job)
    await session.commit()
    try:
        enqueue_layout(str(job.id))
    except Exception:                                    # noqa: BLE001 - Redis down
        job.status, job.error, job.finished_at = "failed", "The job queue (Redis) is not running.", _now()
        await session.commit()
        raise HTTPException(503, "The job queue is not running. Start Redis and the worker, then try again.")
    return {"job_id": str(job.id), "status": job.status, "poll": f"/api/jobs/{job.id}"}


@router.get("/api/jobs/{job_id}")
async def get_job(job_id: uuid.UUID, user: User = Depends(current_active_user),
                  session: AsyncSession = Depends(get_async_session)):
    job = await session.scalar(select(JobRow).where(JobRow.id == job_id, JobRow.owner_id == user.id))
    if job is None:
        raise HTTPException(404, "Job not found")
    return await job_out(session, job, full=True)


async def _latest(session: AsyncSession, project: ProjectRow) -> JobRow | None:
    return await session.scalar(select(JobRow).where(JobRow.project_id == project.id, JobRow.kind == "layout")
                                .order_by(JobRow.created_at.desc()).limit(1))


@router.get("/api/projects/{project_id}/layout")
async def latest_layout(project: ProjectRow = Depends(owned_project),
                        session: AsyncSession = Depends(get_async_session)):
    job = await _latest(session, project)
    if job is None:
        return {"job": None, "weights": DEFAULT_WEIGHTS}
    out = await job_out(session, job, full=True)
    if out["status"] != "finished":
        # show the last finished options while a new job runs
        done = await session.scalar(select(JobRow).where(JobRow.project_id == project.id, JobRow.status == "finished")
                                    .order_by(JobRow.created_at.desc()).limit(1))
        if done is not None:
            out["previous"] = await job_out(session, done, full=True)
    return {"job": out, "weights": job.weights or DEFAULT_WEIGHTS}


@router.post("/api/projects/{project_id}/layout/rank")
async def rank_layout(body: RankIn, project: ProjectRow = Depends(owned_project),
                      session: AsyncSession = Depends(get_async_session)):
    done = await session.scalar(select(JobRow).where(JobRow.project_id == project.id, JobRow.status == "finished")
                                .order_by(JobRow.created_at.desc()).limit(1))
    if done is None:
        raise HTTPException(409, "Generate the options first.")
    opts = [option_out(o, full=False) for o in await _options(session, done.id)]
    return {"weights": body.weights.model_dump(), "options": rank(opts, body.weights.model_dump())}


@router.post("/api/projects/{project_id}/layout/options/{option_id}/choose")
async def choose_option(option_id: uuid.UUID, project: ProjectRow = Depends(owned_project),
                        session: AsyncSession = Depends(get_async_session)):
    o = await session.scalar(select(LayoutOptionRow).where(LayoutOptionRow.id == option_id,
                                                           LayoutOptionRow.project_id == project.id))
    if o is None:
        raise HTTPException(404, "Option not found")
    await session.execute(update(LayoutOptionRow).where(LayoutOptionRow.project_id == project.id)
                          .values(chosen=False))
    o.chosen = True
    project.plan = o.plan
    await session.commit()
    return {"chosen": str(o.id), "label": o.label, "plan": o.plan}


async def count_active(session: AsyncSession, user_id: uuid.UUID) -> int:
    return int(await session.scalar(select(func.count()).select_from(JobRow)
                                    .where(JobRow.owner_id == user_id, JobRow.status.in_(ACTIVE))) or 0)


KIND_TEXT = {
    None: "house room", "sleep": "bedroom / guest room (window needed)", "work": "room (window wanted)",
    "learn": "classroom / lab (window needed)", "hall": "open hall (columns allowed, rooms open off it)",
    "hub": "reception / waiting (rooms open off it)", "wet": "toilet (on a drain stack)",
    "bath": "bath / changing (on a drain stack)", "wuzu": "wuzu (on a drain stack)",
    "kitchen": "kitchen / pantry", "service": "service room (no window needed)", "store": "store",
    "parking": "parking (on the road side, columns allowed)", "shop": "shop (on the road side)",
    "unit": "flat / suite block (inside planned later)", "core": "stair / lift (same place on every floor)",
}


@router.get("/api/projects/{project_id}/layout/programme")
async def layout_programme(project: ProjectRow = Depends(owned_project)):
    """The rooms the solver will place on each floor, before solving (any use on any floor)."""
    try:
        p = programme_full(project)
    except NotReady as e:
        raise HTTPException(409, str(e))
    from app.layout.generate import compress
    from app.layout.spaces import floor_label
    _, copies = compress({lv: list(rs) for lv, rs in p["floors"].items()})
    floors = []
    for lv in sorted(p["floors"]):
        floors.append({
            "level": lv, "name": floor_label(lv),
            "height_ft": (p["heights"] or {}).get(lv, 10.5),
            "rooms": [{"id": r.id, "name": r.name, "type": r.type, "kind": r.kind,
                       "treated_as": KIND_TEXT.get(r.kind, "room"),
                       "target_sqft": round(r.area0), "size_ft": [r.w0, r.l0],
                       "opens_from_room": r.owner, "shared": r.shared}
                      for r in p["floors"][lv] if not (r.type == "passage" and r.hub_rank == 0)],
        })
    st = get_phase8_settings()
    return {"source": p["source"], "floors": floors, "notes": p["notes"],
            "typical_floors": {str(k): v for k, v in copies.items() if v},
            "city_rules": "check" if p["strict_rules"] else "advice only",
            "solver_seconds": solver_seconds(p["floors"], st.layout_solver_s) if p["source"] == "requirements"
            else st.layout_solver_s}
