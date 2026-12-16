"""Services routes (Phase 4, step 2).

GET /api/projects/{project_id}/services     saved services (or null) and hints
PUT /api/projects/{project_id}/services     save tanks, boring, solar, generator, UPS
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.building_services.models import ServicesIn, notes

router = APIRouter(prefix="/api/projects", tags=["services"])


def answer(data: dict | None) -> dict:
    return {"services": data, "notes": notes(ServicesIn.model_validate(data)) if data else []}


@router.get("/{project_id}/services")
async def get_services(project: ProjectRow = Depends(owned_project)):
    return answer(project.services)


@router.put("/{project_id}/services")
async def save_services(body: ServicesIn, project: ProjectRow = Depends(owned_project),
                        session: AsyncSession = Depends(get_async_session)):
    project.services = body.model_dump(mode="json")
    await session.commit()
    return answer(project.services)
