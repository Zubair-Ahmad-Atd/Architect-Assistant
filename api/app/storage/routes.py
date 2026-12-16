"""File routes (Phase 4, step 3).

POST /api/projects/{project_id}/files          upload (form: file, kind) -> file info
GET  /api/projects/{project_id}/files          list this project's files
GET  /api/files/{file_id}/link                 a download link that works for 10 minutes
GET  /api/files/{file_id}/download?exp=&sig=   the file, only with a valid link and only for its owner

Someone else's project or file is 404, the same as a file that does not exist.
"""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.storage import bucket
from app.storage.models import UploadRow

router = APIRouter(prefix="/api", tags=["files"])

ALLOWED = {
    "soil_report": (bucket.PDF, bucket.PNG, bucket.JPEG),     # a photo of a printed report is fine
    "style_photo": (bucket.PNG, bucket.JPEG),
}
MAX_FILES_PER_PROJECT = 50


def file_info(row: UploadRow) -> dict:
    return {
        "id": str(row.id), "kind": row.kind, "name": row.original_name,
        "content_type": row.content_type, "size_bytes": row.size_bytes,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


async def store_upload(upload: UploadFile, kind: str, project: ProjectRow, session: AsyncSession) -> UploadRow:
    count = len((await session.scalars(select(UploadRow.id).where(UploadRow.project_id == project.id))).all())
    if count >= MAX_FILES_PER_PROJECT:
        raise HTTPException(409, f"A project can hold at most {MAX_FILES_PER_PROJECT} files.")
    checked = await bucket.check_upload(upload, ALLOWED[kind])
    stored = bucket.save_bytes(project.owner_id, checked)
    row = UploadRow(owner_id=project.owner_id, project_id=project.id, kind=kind,
                    original_name=checked.original_name, stored_name=stored,
                    content_type=checked.content_type, size_bytes=len(checked.data), sha256=checked.sha256)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


async def owned_file(file_id: uuid.UUID, user: User, session: AsyncSession) -> UploadRow:
    row = await session.scalar(select(UploadRow).where(UploadRow.id == file_id, UploadRow.owner_id == user.id))
    if row is None:
        raise HTTPException(404, "File not found")
    return row


@router.post("/projects/{project_id}/files", status_code=201)
async def upload_file(
    project: ProjectRow = Depends(owned_project),
    file: UploadFile = File(...),
    kind: Literal["soil_report", "style_photo"] = Form(...),
    session: AsyncSession = Depends(get_async_session),
):
    return file_info(await store_upload(file, kind, project, session))


@router.get("/projects/{project_id}/files")
async def list_files(project: ProjectRow = Depends(owned_project), session: AsyncSession = Depends(get_async_session)):
    rows = await session.scalars(
        select(UploadRow).where(UploadRow.project_id == project.id).order_by(UploadRow.created_at.desc()))
    return [file_info(r) for r in rows]


@router.get("/files/{file_id}/link")
async def download_link(file_id: uuid.UUID, user: User = Depends(current_active_user),
                        session: AsyncSession = Depends(get_async_session)):
    row = await owned_file(file_id, user, session)
    exp, sig = bucket.sign(row.id, user.id)
    return {"url": f"/api/files/{row.id}/download?exp={exp}&sig={sig}", "expires_at": exp}


@router.get("/files/{file_id}/download")
async def download(
    file_id: uuid.UUID,
    exp: int = Query(..., ge=0, le=10**12),
    sig: str = Query(..., min_length=64, max_length=64),
    user: User = Depends(current_active_user),
    session: AsyncSession = Depends(get_async_session),
):
    row = await owned_file(file_id, user, session)
    bucket.check_signature(row.id, user.id, exp, sig)
    data = bucket.load_bytes(row.owner_id, row.stored_name)
    ext = bucket.EXT[row.content_type]
    return Response(content=data, media_type=row.content_type, headers={
        "Content-Disposition": f'attachment; filename="naqsha-{row.kind}{ext}"',
        "Cache-Control": "private, no-store",
    })
