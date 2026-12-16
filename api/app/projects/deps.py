"""The one ownership check. Every route that takes a project id must use it."""
import uuid

from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.projects.models import ProjectRow


async def get_owned_project(project_id: uuid.UUID, user: User, session: AsyncSession) -> ProjectRow:
    """Load a project only if it belongs to this user.

    Another user's project and a project that does not exist both give the same 404,
    so nobody can tell whether someone else's project id is real.
    """
    row = await session.scalar(
        select(ProjectRow).where(ProjectRow.id == project_id, ProjectRow.owner_id == user.id)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return row


async def owned_project(
    project_id: uuid.UUID,
    user: User = Depends(current_active_user),
    session: AsyncSession = Depends(get_async_session),
) -> ProjectRow:
    """Route dependency: `project: ProjectRow = Depends(owned_project)`."""
    return await get_owned_project(project_id, user, session)
