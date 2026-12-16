"""Brief routes (Phase 6, steps 3 to 8).

GET  /api/projects/{project_id}/brief         saved brief (or a starting one), its room list,
                                              the floor limit with its clause, and the word lists
PUT  /api/projects/{project_id}/brief         save the brief; floors above the rules -> 422 with
                                              the clause; no plot yet -> 409
POST /api/projects/{project_id}/brief/rooms   room list for a brief, without saving (the form
                                              calls this after every change)
POST /api/projects/{project_id}/brief/read    typed English / Roman Urdu -> filled form, questions
                                              and warnings. Saves nothing.
POST /api/projects/{project_id}/style/read    style tags for an uploaded style photo. Saves nothing.

The brief is kept in projects.brief. It never changes site, envelope, plan or the rule pack.
"""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.brief.complete import default_brief
from app.brief.floors import check_brief_floors, floor_limit, refusal
from app.brief.llm_reader import read_brief
from app.brief.models import COLOURS, EXTRAS, MATERIALS, MAX_FLOORS, USES, Brief, ReadIn, StyleReadIn
from app.brief.settings import get_phase6_settings
from app.brief.style import read_style
from app.brief.templates import room_list
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.security import ratelimit
from app.storage import bucket
from app.storage.models import UploadRow

router = APIRouter(prefix="/api/projects", tags=["brief"])

OPTIONS = {
    "uses": USES, "extras": EXTRAS, "materials": MATERIALS, "colours": COLOURS, "max_floors": MAX_FLOORS,
    "styles": {"modern": "Modern", "traditional": "Traditional", "mixed": "A mix of both"},
}


async def read_limit(user: User = Depends(current_active_user)) -> User:
    """N text/photo reads per user per minute (an LLM call costs money)."""
    k = ratelimit.key("brief_read", str(user.id))
    await ratelimit.check([(k, get_phase6_settings().brief_reads_per_min)])
    await ratelimit.hit([k], 60)
    return user


async def style_photo(project: ProjectRow, file_id: str | None, session: AsyncSession) -> UploadRow | None:
    if not file_id:
        return None
    try:
        fid = uuid.UUID(file_id)
    except ValueError:
        return None
    return await session.scalar(select(UploadRow).where(
        UploadRow.id == fid, UploadRow.project_id == project.id, UploadRow.kind == "style_photo"))


def answer(project: ProjectRow, brief: Brief, saved: bool) -> dict:
    lim = floor_limit(project)
    stored = project.brief or {}
    return {
        "brief": brief.model_dump(mode="json"),
        "saved": saved,
        "saved_at": stored.get("saved_at") if saved else None,
        "rooms": room_list(brief, lim),
        "floor_limit": lim.to_dict(),
        "too_many_floors": refusal(len(brief.floors), lim, brief.household.floor_later) if lim.known else None,
        "options": OPTIONS,
        "reader": get_phase6_settings().brief_reader,
    }


@router.get("/{project_id}/brief")
async def get_brief(project: ProjectRow = Depends(owned_project)):
    stored = (project.brief or {}).get("brief")
    if stored:
        return answer(project, Brief.model_validate(stored), saved=True)
    return answer(project, default_brief(floor_limit(project)), saved=False)


@router.put("/{project_id}/brief")
async def save_brief(body: Brief, project: ProjectRow = Depends(owned_project),
                     session: AsyncSession = Depends(get_async_session)):
    lim = floor_limit(project)
    check_brief_floors(body, lim)
    if body.style.needs_confirm:
        raise HTTPException(422, "Please confirm the style tags read from the photo.")
    if body.style.photo_file_id and await style_photo(project, body.style.photo_file_id, session) is None:
        raise HTTPException(422, "That style photo is not part of this project.")
    rooms = room_list(body, lim)
    project.brief = {
        "brief": body.model_dump(mode="json"),
        "rooms": rooms,
        "floor_limit": lim.to_dict(),
        "saved_at": datetime.now(timezone.utc).isoformat(),
    }
    await session.commit()
    return answer(project, body, saved=True)


@router.post("/{project_id}/brief/rooms")
async def preview_rooms(body: Brief, project: ProjectRow = Depends(owned_project)):
    return answer(project, body, saved=False)


@router.post("/{project_id}/brief/read")
async def read_text_brief(body: ReadIn, project: ProjectRow = Depends(owned_project),
                          user: User = Depends(read_limit)):
    lim = floor_limit(project)
    brief, questions, warnings, method = read_brief(body.text, lim if lim.known else None, body.base)
    if not lim.known:
        warnings.append("The plot is not saved yet, so floors were not checked against the rules.")
    out = answer(project, brief, saved=False)
    out.update({"questions": questions, "warnings": warnings, "method": method})
    return out


@router.post("/{project_id}/style/read")
async def read_style_photo(body: StyleReadIn, project: ProjectRow = Depends(owned_project),
                           user: User = Depends(read_limit),
                           session: AsyncSession = Depends(get_async_session)):
    row = await style_photo(project, body.file_id, session)
    if row is None:
        raise HTTPException(404, "Style photo not found in this project.")
    data = bucket.load_bytes(row.owner_id, row.stored_name)
    return {"file_id": str(row.id), **read_style(data, row.content_type)}
