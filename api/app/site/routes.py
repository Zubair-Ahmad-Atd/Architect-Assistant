"""Site routes (Phase 3).

POST /api/site/check                    check a site and score its sides, without saving
GET  /api/projects/{project_id}/site    the saved site (or nulls), with shape and scores
PUT  /api/projects/{project_id}/site    save the site; also updates the project's plot_polygon

All need a logged-in user. The project routes load the project through owned_project, so
someone else's project gives 404. A bad outline or unknown tag gives 422 with a message.
"""
from fastapi import APIRouter, Depends
from geoalchemy2 import WKTElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.site.models import Site
from app.site.score import scores_dict

router = APIRouter(prefix="/api", tags=["site"])


def site_answer(site: Site | None) -> dict:
    if site is None:
        return {"site": None, "shape": None, "scores": None}
    return {
        "site": site.model_dump(mode="json"),
        "shape": site.shape.to_dict(),
        "scores": scores_dict(site),
    }


def polygon_wkt(site: Site) -> WKTElement:
    pts = site.shape.corners + [site.shape.corners[0]]
    return WKTElement("POLYGON((" + ", ".join(f"{x} {y}" for x, y in pts) + "))", srid=0)


@router.post("/site/check")
async def check_site(site: Site, user: User = Depends(current_active_user)):
    return site_answer(site)


@router.get("/projects/{project_id}/site")
async def get_site(project: ProjectRow = Depends(owned_project)):
    if not project.site:
        return site_answer(None)
    return site_answer(Site.model_validate(project.site))


@router.put("/projects/{project_id}/site")
async def save_site(
    site: Site,
    project: ProjectRow = Depends(owned_project),
    session: AsyncSession = Depends(get_async_session),
):
    project.site = site.model_dump(mode="json")
    project.plot_polygon = polygon_wkt(site)
    await session.commit()
    return site_answer(site)
