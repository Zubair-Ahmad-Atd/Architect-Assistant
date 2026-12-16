"""PDF set routes (Phase 9, step 5).

POST /api/projects/{project_id}/exports    make a new PDF set from the current plan: floor plans at
                                           1:100, door and window schedule, structure sheet, rules
                                           check report. Takes well under a second, so no worker job.
                                           409 if there is no plan or plot yet.
GET  /api/projects/{project_id}/exports    the sets made for this project, newest first
GET  /api/exports/{export_id}/file         the PDF itself, for its owner only. Anyone else (or a
                                           wrong id) gets 404, the same answer, so ids cannot be probed.

Only the newest KEEP_PER_PROJECT sets of a project are kept; older files are deleted.
"""
from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.export.models import ExportRow
from app.export.pdf import build_set
from app.layout.edit_routes import ensure_drawing
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.rules.engine import check_plan
from app.rules.plan import Plan
from app.storage.settings import get_phase4_settings

router = APIRouter(prefix="/api", tags=["exports"])
KEEP_PER_PROJECT = 10


def exports_dir(owner_id: uuid.UUID) -> Path:
    return Path(get_phase4_settings().storage_dir).resolve() / "exports" / owner_id.hex


def _path(owner_id: uuid.UUID, stored: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}\.pdf", stored):
        raise HTTPException(404, "Not found")
    return exports_dir(owner_id) / stored


def export_out(r: ExportRow) -> dict:
    return {"id": str(r.id), "filename": r.filename, "size_bytes": r.size_bytes, "pages": r.pages,
            "sheets": r.sheets, "passed": r.passed, "plan_hash": r.plan_hash, "sha256": r.sha256,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "url": f"/api/exports/{r.id}/file"}


def _slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()
    return (s or "project")[:60]


def structure_for(project: ProjectRow, plan: dict) -> dict | None:
    from app.geometry.envelope import seismic_zone
    from app.ground.routes import project_city
    from app.site.models import Site
    from app.structure.compute import run_structure
    from app.structure.settings import get_phase7_settings
    st = get_phase7_settings()
    later = bool(((project.brief or {}).get("brief") or {}).get("household", {}).get("floor_later"))
    try:
        return run_structure(Plan.model_validate(plan), ground=project.ground, services=project.services,
                             site=Site.model_validate(project.site), future_floor=later,
                             fc=st.structure_fc_psi, fy=st.structure_fy_psi,
                             footing_depth_ft=st.structure_footing_depth_ft,
                             seismic_zone=seismic_zone(project_city(project)))
    except ValueError:
        return None


@router.post("/projects/{project_id}/exports", status_code=201)
async def make_export(project: ProjectRow = Depends(owned_project), session: AsyncSession = Depends(get_async_session)):
    plan, drawing, site = await ensure_drawing(project, session)
    report = check_plan(plan, site).to_dict()
    structure = structure_for(project, plan)
    now = datetime.now(timezone.utc)
    pdf, meta = build_set(project_name=project.name, plan=plan, drawing=drawing, site=project.site,
                          report=report, structure=structure, created=now)
    stored = uuid.uuid4().hex + ".pdf"
    p = _path(project.owner_id, stored)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(pdf)
    row = ExportRow(owner_id=project.owner_id, project_id=project.id, filename=
                    f"naqsha-{_slug(project.name)}-{now:%Y%m%d-%H%M}.pdf", stored_name=stored,
                    size_bytes=len(pdf), sha256=hashlib.sha256(pdf).hexdigest(), pages=meta["pages"],
                    sheets=meta["sheets"], plan_hash=drawing["plan_hash"], passed=bool(report["passed"]))
    session.add(row)
    await session.commit()
    await session.refresh(row)
    old = list((await session.scalars(select(ExportRow).where(ExportRow.project_id == project.id)
                                      .order_by(ExportRow.created_at.desc()).offset(KEEP_PER_PROJECT))).all())
    for o in old:
        _path(o.owner_id, o.stored_name).unlink(missing_ok=True)
        await session.delete(o)
    if old:
        await session.commit()
    return export_out(row)


@router.get("/projects/{project_id}/exports")
async def list_exports(project: ProjectRow = Depends(owned_project), session: AsyncSession = Depends(get_async_session)):
    rows = (await session.scalars(select(ExportRow).where(ExportRow.project_id == project.id)
                                  .order_by(ExportRow.created_at.desc()))).all()
    return {"exports": [export_out(r) for r in rows]}


@router.get("/exports/{export_id}/file")
async def export_file(export_id: uuid.UUID, user: User = Depends(current_active_user),
                      session: AsyncSession = Depends(get_async_session)):
    row = await session.scalar(select(ExportRow).where(ExportRow.id == export_id, ExportRow.owner_id == user.id))
    if row is None:
        raise HTTPException(404, "Not found")
    p = _path(row.owner_id, row.stored_name)
    if not p.is_file():
        raise HTTPException(404, "Not found")
    data = p.read_bytes()
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{row.filename}"',
        "Cache-Control": "private, no-store"})
