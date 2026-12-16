"""Structure routes (Phase 7, step 4). No AI is used.

POST /api/projects/{project_id}/structure   work out the column grid, loads and sizes.
                                            Body (all optional):
                                              {"plan": {...}}            use this plan (not saved)
                                              {"future_floor": true}     include a floor to add later
                                                                         (empty = from the Needs brief)
                                              {"generator_on_roof": true}
                                              {"save": true}             keep it for the structure sheet
                                            With no plan in the body: the saved drawn plan.
GET  /api/projects/{project_id}/structure   the last saved structure sheet (or null)

Reads only: plan (Phase 5), ground and services (Phase 4), site (Phase 3), brief (Phase 6).
It never changes any of them. The answer always carries the engineer notice.
"""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.geometry.envelope import seismic_zone
from app.ground.routes import project_city
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.rules.plan import Plan
from app.site.models import Site
from app.structure.compute import run_structure
from app.structure.constants import NOTICE
from app.structure.settings import get_phase7_settings

router = APIRouter(prefix="/api/projects", tags=["structure"])


class StructureIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: Optional[Plan] = None
    future_floor: Optional[bool] = None
    generator_on_roof: bool = False
    save: bool = False


def _site(project: ProjectRow):
    if not project.site:
        return None
    try:
        return Site.model_validate(project.site)
    except ValidationError:
        return None


@router.post("/{project_id}/structure")
async def structure(body: StructureIn | None = None, project: ProjectRow = Depends(owned_project),
                    session: AsyncSession = Depends(get_async_session)):
    body = body or StructureIn()
    plan = body.plan
    source = "sent"
    if plan is None:
        if not project.plan:
            raise HTTPException(409, "Place the rooms in the City rules step and save the plan first.")
        plan = Plan.model_validate(project.plan)
        source = "saved"
    if not any(f.rooms for f in plan.floors):
        raise HTTPException(409, "The plan has no rooms yet. Place the rooms in the City rules step first.")

    later = body.future_floor
    if later is None:
        later = bool(((project.brief or {}).get("brief") or {}).get("household", {}).get("floor_later"))
    st = get_phase7_settings()
    result = run_structure(
        plan, ground=project.ground, services=project.services, site=_site(project), future_floor=later,
        generator_on_roof=body.generator_on_roof, fc=st.structure_fc_psi, fy=st.structure_fy_psi,
        footing_depth_ft=st.structure_footing_depth_ft, seismic_zone=seismic_zone(project_city(project)),
    )
    result["plan_source"] = source
    result["computed_at"] = datetime.now(timezone.utc).isoformat()
    result["saved"] = False
    if body.save:
        result["saved"] = True
        project.structure = result
        await session.commit()
    return result


@router.get("/{project_id}/structure")
async def saved_structure(project: ProjectRow = Depends(owned_project)):
    return {"structure": project.structure, "notice": NOTICE}
