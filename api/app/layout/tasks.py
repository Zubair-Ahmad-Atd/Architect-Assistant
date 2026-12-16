"""The layout job (Phase 8, step 4). RQ runs `run_layout(job_id)` in the worker.

Why a child process
  On Windows the RQ worker must be a SimpleWorker (no fork), and RQ's usual timeout uses Unix
  signals, which Windows does not have. A Python thread cannot stop OR-Tools either (it runs in
  C++). So the solver runs in a separate process (multiprocessing "spawn", which works on
  Windows and Linux alike). The worker watches it, passes its progress to the jobs row, and
  kills it at the job limit (60 s). The solver itself stops at 30 s.

Steps
  1. mark the job running; read the project (site, brief or Project v1);
  2. start the child: it builds the five options (generate.py) and sends progress messages;
  3. wait, at most LAYOUT_JOB_S seconds from the start of the job, then kill the child;
  4. save the options that passed every check, mark the job finished (or failed / killed).
"""
from __future__ import annotations

import logging
import multiprocessing as mp
import time
import traceback
import uuid
from datetime import datetime, timezone
from functools import lru_cache

from sqlalchemy import create_engine, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.accounts.models  # noqa: F401  (Phase 9 fix: the users table, so jobs.owner_id can be saved in the worker)
from app.accounts.settings import get_settings
from app.layout.models import JobRow, LayoutOptionRow
from app.layout.program import Room, from_brief_rooms, from_project
from app.layout.settings import get_phase8_settings
from app.projects.models import ProjectRow

log = logging.getLogger("naqsha.layout")


class NotReady(ValueError):
    """The project is missing something the solver needs (answered with 409)."""


def _requirements(project: ProjectRow) -> dict | None:
    """The saved Requirements, when every floor has a use and some floor has a space."""
    raw = (getattr(project, "requirements", None) or {}).get("requirements")
    if not raw or not raw.get("floors"):
        return None
    if not all(f.get("use") for f in raw["floors"]):
        return None
    if not any(sp.get("count", 0) > 0 for f in raw["floors"] for sp in f.get("spaces") or []):
        return None
    return raw


def programme_full(project: ProjectRow) -> dict:
    """Everything the solver needs: floors, parking, budget, source and, for the any-use
    requirements, floor heights, notes and strict_rules=False (City rules give advice only)."""
    if not project.site:
        raise NotReady("Draw and save the plot first (Plot step).")
    raw = _requirements(project)
    if raw is not None:
        from app.layout.spaces import from_requirements
        pr = from_requirements(raw)
        b = (project.brief or {}).get("brief") or {}
        cars = sum(sp.get("count", 0) for f in raw["floors"] for sp in f.get("spaces") or []
                   if sp.get("key") == "car_bay")
        return {"floors": pr.floors, "parking": cars, "budget": b.get("budget_pkr"), "source": "requirements",
                "heights": pr.heights, "notes": pr.notes, "strict_rules": False}
    floors, parking, budget, source = programme(project)
    # the owner put the City rules aside (15 Dec 2026): a rules failure is advice here too
    return {"floors": floors, "parking": parking, "budget": budget, "source": source,
            "heights": None, "notes": [], "strict_rules": False}


def solver_seconds(floors: dict, base: float) -> float:
    """Any-use buildings get twice the house time, +15 s for each different floor past the first
    (max 240 s): a tight plot needs time to make rooms smaller and still find 3 to 5 options."""
    from app.layout.generate import compress
    solved, _ = compress({lv: list(rs) for lv, rs in floors.items()})
    return min(240.0, 2 * base + 15.0 * max(0, len(solved) - 1))


def programme(project: ProjectRow) -> tuple[dict[int, list[Room]], int, int | None, str]:
    """(rooms per floor, parking spaces, budget, where the rooms came from)."""
    if not project.site:
        raise NotReady("Draw and save the plot first (Plot step).")
    if _requirements(project) is not None:
        p = programme_full(project)
        return p["floors"], p["parking"], p["budget"], p["source"]
    brief = project.brief or {}
    if brief.get("rooms") and brief["rooms"].get("floors"):
        b = brief.get("brief") or {}
        cars = int((b.get("household") or {}).get("cars") or 0)
        return from_brief_rooms(brief["rooms"]), cars, b.get("budget_pkr"), "brief"
    data = project.data or {}
    if data.get("floors") and any(f.get("rooms") for f in data["floors"]):
        budget = (data.get("budget_style") or {}).get("budget_pkr")
        return from_project(data), int(data.get("parking_spaces") or 0), budget, "project_v1"
    raise NotReady("Fill in the floors, their uses and the spaces on each floor first, so the solver knows "
                   "which rooms to place.")


@lru_cache
def _engine():
    url = make_url(get_settings().database_url).set(drivername="postgresql+psycopg")
    return create_engine(url, poolclass=NullPool)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _update(job_id: uuid.UUID, **values) -> None:
    with Session(_engine()) as s:
        job = s.get(JobRow, job_id)
        if job is None:
            return
        for k, v in values.items():
            setattr(job, k, v)
        s.commit()


# ---------------------------------------------------------------- child processes
def solve_child(conn, payload: dict) -> None:
    """Runs in the child process: build the options and send them back."""
    try:
        from app.layout.generate import generate

        def progress(pct: int, msg: str) -> None:
            conn.send(("progress", pct, msg))

        out = generate(payload["site"], payload["floors"], parking=payload["parking"],
                       budget_pkr=payload["budget"], weights=payload["weights"], seconds=payload["seconds"],
                       threads=payload["threads"], progress=progress, heights=payload.get("heights"),
                       strict_rules=payload.get("strict_rules", True), notes=payload.get("notes"))
        conn.send(("done", out))
    except Exception as e:                  # noqa: BLE001 - reported on the job
        conn.send(("error", f"{type(e).__name__}: {e}", traceback.format_exc()))
    finally:
        conn.close()


def stall_child(conn, payload: dict) -> None:
    """A child that never finishes (used by the tests to prove the 60 s kill works)."""
    conn.send(("progress", 5, "pretending to be stuck"))
    while True:
        time.sleep(1)


CHILDREN = {"solve": solve_child, "stall": stall_child}


# ---------------------------------------------------------------- the job
def run_layout(job_id: str, child: str = "solve") -> dict:
    """RQ entry point. Returns a short summary (RQ keeps it 24 h); the options go to Postgres."""
    st = get_phase8_settings()
    jid = uuid.UUID(str(job_id))
    t0 = time.monotonic()
    with Session(_engine()) as s:
        job = s.get(JobRow, jid)
        if job is None or job.status != "queued":
            return {"skipped": True}
        project = s.get(ProjectRow, job.project_id)
        if project is None:
            job.status, job.error, job.finished_at = "failed", "The project was deleted.", _now()
            s.commit()
            return {"status": "failed"}
        job.status, job.started_at, job.progress, job.message = "running", _now(), 2, "Starting the solver"
        weights = job.weights
        try:
            prog = programme_full(project)
            floors, parking, budget, source = prog["floors"], prog["parking"], prog["budget"], prog["source"]
        except NotReady as e:
            job.status, job.error, job.finished_at = "failed", str(e), _now()
            s.commit()
            return {"status": "failed"}
        solver_s = solver_seconds(floors, st.layout_solver_s) if source == "requirements" else st.layout_solver_s
        job_s = st.layout_job_s + (solver_s - st.layout_solver_s)
        from app.layout.generate import EMERGENCY_S
        job_s += EMERGENCY_S + 10                   # the last try when nothing was found
        from app.layout.generate import FLATS_TOTAL_S
        job_s += FLATS_TOTAL_S + 30                 # the rooms inside the flats, the backup plans, saving
        payload = {"site": project.site, "floors": floors, "parking": parking, "budget": budget,
                   "weights": weights, "seconds": solver_s, "threads": st.layout_threads,
                   "heights": prog["heights"], "strict_rules": prog["strict_rules"], "notes": prog["notes"]}
        project_id = project.id
        s.commit()

    ctx = mp.get_context("spawn")
    recv, send = ctx.Pipe(duplex=False)
    proc = ctx.Process(target=CHILDREN[child], args=(send, payload), daemon=True)
    proc.start()
    send.close()
    result, error, last_pct = None, None, 2
    try:
        _update(jid, message=f"Solving (up to about {round(job_s / 60, 1):g} min)")
        while True:
            left = job_s - (time.monotonic() - t0)
            if left <= 0:
                break
            if recv.poll(min(1.0, left)):
                try:
                    msg = recv.recv()
                except EOFError:
                    if result is None and error is None:
                        error = "The solver stopped without an answer."
                    break
                if msg[0] == "progress":
                    if msg[1] > last_pct:
                        last_pct = msg[1]
                        _update(jid, progress=int(msg[1]), message=str(msg[2])[:300])
                elif msg[0] == "done":
                    result = msg[1]
                    break
                else:
                    error = msg[1]
                    log.error("layout job %s failed: %s", job_id, msg[2] if len(msg) > 2 else msg[1])
                    break
            elif not proc.is_alive() and not recv.poll(0):
                error = error or "The solver stopped without an answer."
                break
    except BaseException as e:            # the worker stopped us (RQ timeout, Ctrl+C): say so on the job
        _update(jid, status="failed", finished_at=_now(), progress=100, message="Stopped",
                error=f"The worker stopped this job ({type(e).__name__}). Press Generate again.")
        raise
    finally:
        if proc.is_alive():
            proc.terminate()
            proc.join(5)
            if proc.is_alive():
                proc.kill()
                proc.join(5)
        recv.close()

    elapsed = round(time.monotonic() - t0, 2)
    if result is None and error is None:
        _update(jid, status="killed", finished_at=_now(), progress=100,
                error=f"Stopped: the job ran past its {job_s:g} s limit.", message="Stopped")
        return {"status": "killed", "seconds": elapsed}
    if result is None:
        _update(jid, status="failed", finished_at=_now(), error=error, message="Failed")
        return {"status": "failed", "seconds": elapsed}

    with Session(_engine()) as s:
        job = s.get(JobRow, jid)
        best = min(result["options"], key=lambda o: o["rank"]) if result["options"] else None
        auto = best is not None and source == "requirements"
        if auto:
            # the owner's new requirements show in 2D at once: the best option becomes the project's
            # plan (any other option can still be chosen on the Generate page)
            s.execute(update(LayoutOptionRow).where(LayoutOptionRow.project_id == project_id).values(chosen=False))
            proj = s.get(ProjectRow, project_id)
            if proj is not None:
                proj.plan = best["plan"]
        for o in result["options"]:
            s.add(LayoutOptionRow(
                chosen=auto and o is best,
                project_id=project_id, job_id=jid, label=o["label"], variant=o["variant"], rank=o["rank"],
                total=o["total"], scores=o["scores"], cost_pkr=o["cost_pkr"], plan=o["plan"],
                detail={k: v for k, v in o.items() if k not in ("plan", "scores", "label", "variant", "rank",
                                                                  "total", "cost_pkr")},
            ))
        job.status = "finished" if result["options"] else "failed"
        if not result["options"]:
            job.error = (f"No plan could be made (solver {result.get('solver_version', '?')}). "
                         + "; ".join(r["why"] for r in result["rejected"])[:900])
        job.progress, job.finished_at = 100, _now()
        job.message = (f"{len(result['options'])} option{'s' if len(result['options']) != 1 else ''} ready "
                       f"(solver {result.get('solver_version', '?')})")
        if auto:
            job.message += f"; option {best['label']} is now in the 2D plans (choose another any time)"
        job.result = {"rejected": result["rejected"], "dropped": result["dropped"], "context": result["context"],
                      "solver_seconds": result["seconds"], "job_seconds": elapsed, "source": source,
                      "notes": result.get("notes", []), "typical_floors": result.get("typical_floors", {}),
                      "solver_version": result.get("solver_version"),
                      "weights": result["weights"]}
        s.commit()
    return {"status": "finished", "options": len(result["options"]), "seconds": elapsed}


def latest_options(session: Session, job_id: uuid.UUID) -> list[LayoutOptionRow]:
    return list(session.scalars(select(LayoutOptionRow).where(LayoutOptionRow.job_id == job_id)
                                .order_by(LayoutOptionRow.rank)))
