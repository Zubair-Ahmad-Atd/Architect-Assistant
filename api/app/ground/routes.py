"""Ground routes (Phase 4, steps 1 and 3).

GET  /api/projects/{project_id}/ground          saved ground, seismic zone from the city, soil list
PUT  /api/projects/{project_id}/ground          save (soil type from the list, or confirmed report numbers)
POST /api/projects/{project_id}/ground/report   upload a soil report; returns the numbers read from it
                                                for the user to confirm. Saves the file, not the numbers.
"""
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.geometry.envelope import seismic_zone
from app.ground.extract import read_report
from app.ground.models import SOIL_TYPES, GroundIn
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.storage import bucket
from app.storage.models import UploadRow
from app.storage.routes import file_info, store_upload

router = APIRouter(prefix="/api/projects", tags=["ground"])


def project_city(project: ProjectRow) -> str:
    return ((project.data or {}).get("city_rules") or {}).get("city") or "karachi"


async def report_file(project: ProjectRow, file_id: str | None, session: AsyncSession) -> UploadRow | None:
    if not file_id:
        return None
    try:
        fid = uuid.UUID(file_id)
    except ValueError:
        return None
    return await session.scalar(select(UploadRow).where(
        UploadRow.id == fid, UploadRow.project_id == project.id, UploadRow.kind == "soil_report"))


async def ground_answer(project: ProjectRow, session: AsyncSession) -> dict:
    city = project_city(project)
    ground = dict(project.ground) if project.ground else None
    row = await report_file(project, (ground or {}).get("soil_report_file_id"), session)
    return {
        "ground": ground,
        "city": city,
        "seismic_zone": seismic_zone(city),
        "seismic_note": "From the Building Code of Pakistan seismic zone map. An engineer must confirm it.",
        "soil_types": SOIL_TYPES,
        "report_file": file_info(row) if row else None,
    }


@router.get("/{project_id}/ground")
async def get_ground(project: ProjectRow = Depends(owned_project), session: AsyncSession = Depends(get_async_session)):
    return await ground_answer(project, session)


@router.put("/{project_id}/ground")
async def save_ground(body: GroundIn, project: ProjectRow = Depends(owned_project),
                      session: AsyncSession = Depends(get_async_session)):
    if body.soil_report_file_id and await report_file(project, body.soil_report_file_id, session) is None:
        raise HTTPException(422, "That soil report is not part of this project.")
    data = body.model_dump(mode="json")
    data["seismic_zone"] = seismic_zone(project_city(project))       # always from the city
    project.ground = data
    await session.commit()
    return await ground_answer(project, session)


@router.post("/{project_id}/ground/report", status_code=201)
async def upload_report(project: ProjectRow = Depends(owned_project), file: UploadFile = File(...),
                        session: AsyncSession = Depends(get_async_session)):
    row = await store_upload(file, "soil_report", project, session)
    data = bucket.load_bytes(row.owner_id, row.stored_name)
    reading = read_report(data, row.content_type)
    return {"file": file_info(row), "reading": reading.to_dict()}
