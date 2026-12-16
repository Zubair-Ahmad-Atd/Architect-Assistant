"""Rules checker routes (Phase 5, step 2). No AI is used.

POST /api/projects/{project_id}/check         check the plan and return the report.
                                              Body (all optional):
                                                {"plan": {...}}  check this drawn plan (not saved)
                                                {"save": true}   also store the report
                                              With no plan in the body: the saved drawn plan,
                                              or else the saved Project v1 data.
GET  /api/projects/{project_id}/checks        the last 20 saved checks (summary only)
GET  /api/projects/{project_id}/checks/{id}   one saved report, for the print page
GET  /api/projects/{project_id}/plan          the saved drawn plan (or null)
PUT  /api/projects/{project_id}/plan          save the drawn plan
POST /api/check                               check a plan sent in the body, saves nothing:
                                              {"project": {...Project v1...}} or
                                              {"plan": {...}, "site": {...}}

Every report carries rule_pack (name, version, SHA-256) and every result row carries
pack_version, so a printed report always says which rules it used.
"""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.rules.engine import check_plan, check_project, load_pack
from app.rules.models import RuleCheckRow
from app.rules.plan import Plan
from app.schemas.project import Project
from app.site.models import Site

router = APIRouter(prefix="/api", tags=["rules checker"])


class CheckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: Optional[Plan] = None
    save: bool = False


class CheckAnyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project: Optional[Project] = None
    plan: Optional[Plan] = None
    site: Optional[Site] = None

    @model_validator(mode="after")
    def one_kind(self):
        if self.project is not None and (self.plan is not None or self.site is not None):
            raise ValueError("send either project, or plan with site, not both")
        if self.project is None and (self.plan is None or self.site is None):
            raise ValueError("send project, or plan with site")
        return self


def _report_for(project: ProjectRow, plan: Plan | None) -> dict:
    pack = load_pack()
    if plan is None and project.plan:
        plan = Plan.model_validate(project.plan)
    if plan is not None:
        if not project.site:
            raise HTTPException(409, "Draw and save the plot first.")
        return check_plan(plan, Site.model_validate(project.site), pack).to_dict()
    if project.data:
        return check_project(project.data, pack).to_dict()
    raise HTTPException(409, "Nothing to check yet. Draw the rooms in the City rules step.")


@router.post("/check")
async def check_any(body: CheckAnyIn, user: User = Depends(current_active_user)):
    pack = load_pack()
    if body.project is not None:
        return check_project(body.project, pack).to_dict()
    return check_plan(body.plan, body.site, pack).to_dict()


@router.post("/projects/{project_id}/check")
async def check(body: Optional[CheckIn] = None,
                project: ProjectRow = Depends(owned_project),
                session: AsyncSession = Depends(get_async_session)):
    body = body or CheckIn()
    report = _report_for(project, body.plan)
    if body.save:
        stamp = report["rule_pack"]
        row = RuleCheckRow(project_id=project.id, plan_kind=report["plan_kind"], pack=stamp["pack"],
                           pack_version=str(stamp["version"]), pack_sha256=stamp["sha256"],
                           passed=report["passed"], flags=report["counts"]["flags"], report=report)
        session.add(row)
        await session.commit()
        report = {**report, "check_id": str(row.id)}
    return report


@router.get("/projects/{project_id}/checks")
async def list_checks(project: ProjectRow = Depends(owned_project),
                      session: AsyncSession = Depends(get_async_session)):
    rows = (await session.scalars(
        select(RuleCheckRow).where(RuleCheckRow.project_id == project.id)
        .order_by(RuleCheckRow.created_at.desc()).limit(20)
    )).all()
    return [{"id": str(r.id), "created_at": r.created_at.isoformat(), "plan_kind": r.plan_kind,
             "pack": r.pack, "pack_version": r.pack_version, "pack_sha256": r.pack_sha256,
             "passed": r.passed, "flags": r.flags} for r in rows]


@router.get("/projects/{project_id}/checks/{check_id}")
async def get_check(check_id: uuid.UUID, project: ProjectRow = Depends(owned_project),
                    session: AsyncSession = Depends(get_async_session)):
    row = await session.scalar(select(RuleCheckRow).where(RuleCheckRow.id == check_id,
                                                          RuleCheckRow.project_id == project.id))
    if row is None:
        raise HTTPException(404, "Report not found")
    return {**row.report, "check_id": str(row.id), "saved_at": row.created_at.isoformat()}


@router.get("/projects/{project_id}/plan")
async def get_plan(project: ProjectRow = Depends(owned_project)):
    return {"plan": project.plan}


@router.put("/projects/{project_id}/plan")
async def save_plan(plan: Plan, project: ProjectRow = Depends(owned_project),
                    session: AsyncSession = Depends(get_async_session)):
    project.plan = plan.model_dump(mode="json")
    await session.commit()
    return {"plan": project.plan}
