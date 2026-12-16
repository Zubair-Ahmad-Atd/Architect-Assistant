"""2D plan routes (Phase 9, steps 1 and 2).

GET  /api/projects/{project_id}/drawing              the plan with its doors, windows, ramp and locked
                                                     columns, and the rules check. Made the first time
                                                     (and again whenever the plan was changed somewhere
                                                     else, e.g. a new option chosen in Generate).
POST /api/projects/{project_id}/drawing/rebuild      throw away moved doors and work everything out again
POST /api/projects/{project_id}/drawing/edit         {"edit": {"op": "move_wall", "level": 0, "room_id": "L0-4",
                                                     "side": "top", "to_ft": 36}, "dry_run": false}
                                                     ops: move_wall, move_door {door_id, at_ft},
                                                     flip_door {door_id, what: hinge|swing}, undo.
                                                     Phase 10B: add_door {level, x_ft, y_ft, width_ft},
                                                     edit_door {door_id, at_ft?, width_ft?}, delete_door
                                                     {door_id}, add_window {level, x_ft, y_ft, width_ft,
                                                     kind?}, edit_window {window_id, at_ft?, width_ft?,
                                                     kind?}, delete_window {window_id}.
                                                     422 with a plain reason if the edit is not allowed.
GET  /api/projects/{project_id}/drawing/floors/{level}.svg
                                                     one floor at 1:100 as SVG (same drawing as the PDF)

Another user's project is 404 (owned_project), like every other project route.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.layout.edit import EditError, EditIn, apply_edit, recheck
from app.layout.models import LayoutOptionRow
from app.layout.openings import DRAWING_VERSION, build_drawing, plan_hash
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.site.models import Site

router = APIRouter(prefix="/api/projects", tags=["drawing"])


def _site(project: ProjectRow) -> Site:
    if not project.site:
        raise HTTPException(409, "Draw the plot first (Plot step).")
    try:
        return Site.model_validate(project.site)
    except ValidationError:
        raise HTTPException(409, "The saved plot is not valid. Open the Plot step and save it again.")


def _sizes(project: ProjectRow) -> dict | None:
    st = project.structure or {}
    out = {}
    for c in st.get("columns", []):
        s = c.get("size") or {}
        if "b_in" in s:
            out[c["id"]] = (s["b_in"], s["h_in"])
    return out or None


async def ensure_drawing(project: ProjectRow, session: AsyncSession, rebuild: bool = False) -> tuple[dict, dict, Site]:
    """(plan, drawing, site), making or refreshing the drawing when needed (and saving it)."""
    if not project.plan or not any(f.get("rooms") for f in project.plan.get("floors", [])):
        raise HTTPException(409, "There is no plan yet. Press Generate and choose an option (or place the "
                                 "rooms in City rules) first.")
    site = _site(project)
    dr = project.drawing
    fresh = (rebuild or not dr or dr.get("drawing_version") != DRAWING_VERSION
             or dr.get("plan_hash") != plan_hash(project.plan))
    if fresh:
        hints = None
        chosen = await session.scalar(select(LayoutOptionRow).where(LayoutOptionRow.project_id == project.id,
                                                                    LayoutOptionRow.chosen.is_(True)))
        if chosen is not None:
            hints = {k: v for k, v in (chosen.detail.get("parents") or {}).items() if v}
        previous = None if rebuild or not dr else {**dr, "history": dr.get("history", [])}
        plan, drawing = build_drawing(project.plan, site, project.brief, hints=hints, previous=previous,
                                      column_sizes=_sizes(project))
        project.plan, project.drawing = plan, drawing
        await session.commit()
    return project.plan, project.drawing, site


def drawing_out(plan: dict, drawing: dict, check: dict, **extra) -> dict:
    d = {k: v for k, v in drawing.items() if k != "history"}
    return {"plan": plan, "drawing": d, "check": check, "can_undo": bool(drawing.get("history")),
            "levels": sorted(f["level"] for f in plan["floors"] if f["rooms"]), **extra}


@router.get("/{project_id}/drawing")
async def get_drawing(project: ProjectRow = Depends(owned_project), session: AsyncSession = Depends(get_async_session)):
    plan, drawing, site = await ensure_drawing(project, session)
    return drawing_out(plan, drawing, recheck(plan, drawing, site))


@router.post("/{project_id}/drawing/rebuild")
async def rebuild_drawing(project: ProjectRow = Depends(owned_project),
                          session: AsyncSession = Depends(get_async_session)):
    plan, drawing, site = await ensure_drawing(project, session, rebuild=True)
    return drawing_out(plan, drawing, recheck(plan, drawing, site))


@router.post("/{project_id}/drawing/edit")
async def edit_drawing(body: EditIn, project: ProjectRow = Depends(owned_project),
                       session: AsyncSession = Depends(get_async_session)):
    plan, drawing, site = await ensure_drawing(project, session)
    try:
        out = apply_edit(plan, drawing, site, body.edit, project.brief)
    except EditError as e:
        raise HTTPException(422, str(e))
    if not body.dry_run:
        project.plan, project.drawing = out["plan"], out["drawing"]
        await session.commit()
    return drawing_out(out["plan"], out["drawing"], out["check"], touched=out["touched"],
                       warnings=out["warnings"], ms=out["ms"], saved=not body.dry_run)


@router.get("/{project_id}/drawing/floors/{level}.svg")
async def floor_svg_route(level: int, project: ProjectRow = Depends(owned_project),
                          session: AsyncSession = Depends(get_async_session)):
    from app.export.plan_svg import floor_svg
    plan, drawing, _ = await ensure_drawing(project, session)
    if level not in [f["level"] for f in plan["floors"] if f["rooms"]]:
        raise HTTPException(404, "No such floor")
    svg = floor_svg(plan, drawing, level, project.site)
    return Response(svg, media_type="image/svg+xml",
                    headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})
