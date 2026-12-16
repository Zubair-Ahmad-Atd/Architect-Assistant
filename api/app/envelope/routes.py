"""Envelope routes (Phase 4, steps 4 and 7).

POST /api/envelope/check                  envelope for a site sent in the body; saves nothing
                                          (the canvas calls this while you draw)
GET  /api/projects/{project_id}/envelope  the saved envelope (or null)
POST /api/projects/{project_id}/envelope  work it out from the saved site and store it:
                                          projects.envelope (summary) + one PostGIS row per floor

The envelope only reads the site and the rule pack files. Ground, services and uploaded
files are never inputs, so a soil report cannot change it.
"""
from fastapi import APIRouter, Depends, HTTPException
from geoalchemy2 import WKTElement
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.envelope.models import FloorEnvelopeRow
from app.geometry.envelope import compute_envelope
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.site.models import Site

router = APIRouter(prefix="/api", tags=["envelope"])


def envelope_of(site: Site) -> dict:
    return compute_envelope(site.shape, site.edges).to_dict()


@router.post("/envelope/check")
async def check_envelope(site: Site, user: User = Depends(current_active_user)):
    return {"envelope": envelope_of(site)}


@router.get("/projects/{project_id}/envelope")
async def get_envelope(project: ProjectRow = Depends(owned_project)):
    return {"envelope": project.envelope}


@router.post("/projects/{project_id}/envelope")
async def save_envelope(project: ProjectRow = Depends(owned_project),
                        session: AsyncSession = Depends(get_async_session)):
    if not project.site:
        raise HTTPException(409, "Draw and save the plot first.")
    site = Site.model_validate(project.site)
    env = compute_envelope(site.shape, site.edges)
    summary = env.to_dict()
    await session.execute(delete(FloorEnvelopeRow).where(FloorEnvelopeRow.project_id == project.id))
    if not env.buildable.is_empty:
        wkt = WKTElement(env.buildable.wkt, srid=0)
        for f in env.floors:
            session.add(FloorEnvelopeRow(project_id=project.id, level=f.level, polygon=wkt,
                                         buildable_sqft=env.buildable_area_sqft, max_covered_sqft=f.max_covered_sqft))
    project.envelope = summary
    await session.commit()
    return {"envelope": summary}
