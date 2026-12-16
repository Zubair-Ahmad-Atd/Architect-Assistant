"""Project routes. Every route needs a logged-in user (401 otherwise), and every route with
{project_id} loads the project through owned_project (404 for anyone else's project).

POST   /api/projects                 create
GET    /api/projects                 list my projects, newest first
GET    /api/projects/{project_id}    open
PATCH  /api/projects/{project_id}    update name and/or data
DELETE /api/projects/{project_id}    delete
"""
from fastapi import APIRouter, Depends, HTTPException, Response
from geoalchemy2 import WKTElement
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.projects.schemas import ProjectCreate, ProjectOut, ProjectSummary, ProjectUpdate
from app.schemas.project import SCHEMA_VERSION, Project

router = APIRouter(prefix="/api/projects", tags=["projects"])

MAX_PROJECTS_PER_USER = 200


def _check_data(data: dict, name: str) -> dict:
    """Validate with the frozen schema. The row's name wins over data.name."""
    data = {**data, "name": name}
    data.setdefault("schema_version", SCHEMA_VERSION)
    try:
        project = Project.model_validate(data)
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=e.errors(include_url=False, include_context=False))
    return project.model_dump(mode="json", exclude_none=True)


def _plot_polygon(data: dict | None) -> WKTElement | None:
    """Plot outline in feet: the drawn polygon if there is one, else a width x depth rectangle."""
    if not data:
        return None
    plot = data.get("plot") or {}
    pts = plot.get("polygon_ft")
    if pts:
        coords = [(p["x_ft"], p["y_ft"]) for p in pts]
    elif plot.get("width_ft") and plot.get("depth_ft"):
        w, d = plot["width_ft"], plot["depth_ft"]
        coords = [(0, 0), (w, 0), (w, d), (0, d)]
    else:
        return None
    coords.append(coords[0])
    return WKTElement("POLYGON((" + ", ".join(f"{x} {y}" for x, y in coords) + "))", srid=0)


@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(
    body: ProjectCreate,
    user: User = Depends(current_active_user),
    session: AsyncSession = Depends(get_async_session),
):
    count = await session.scalar(select(func.count()).where(ProjectRow.owner_id == user.id))
    if count >= MAX_PROJECTS_PER_USER:
        raise HTTPException(status_code=400, detail="Too many projects")
    data = _check_data(body.data, body.name) if body.data is not None else None
    row = ProjectRow(owner_id=user.id, name=body.name, data=data,
                     schema_version=SCHEMA_VERSION, plot_polygon=_plot_polygon(data))
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


@router.get("", response_model=list[ProjectSummary])
async def list_projects(
    user: User = Depends(current_active_user),
    session: AsyncSession = Depends(get_async_session),
):
    rows = await session.scalars(
        select(ProjectRow).where(ProjectRow.owner_id == user.id).order_by(ProjectRow.updated_at.desc())
    )
    return rows.all()


@router.get("/{project_id}", response_model=ProjectOut)
async def open_project(project: ProjectRow = Depends(owned_project)):
    return project


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    body: ProjectUpdate,
    project: ProjectRow = Depends(owned_project),
    session: AsyncSession = Depends(get_async_session),
):
    if body.name is not None:
        project.name = body.name
    if body.data is not None:
        project.data = _check_data(body.data, project.name)
        project.plot_polygon = _plot_polygon(project.data)
    elif body.name is not None and project.data:
        project.data = {**project.data, "name": project.name}
    await session.commit()
    await session.refresh(project)
    return project


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project: ProjectRow = Depends(owned_project),
    session: AsyncSession = Depends(get_async_session),
):
    await session.delete(project)
    await session.commit()
    return Response(status_code=204)
