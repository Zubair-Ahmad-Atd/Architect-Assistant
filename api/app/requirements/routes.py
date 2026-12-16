"""Requirements routes (the floor-by-floor wish list).

GET  /api/requirements/catalogue                  the 15 uses with their spaces and machines
GET  /api/projects/{project_id}/requirements      saved requirements (or a blank one), summary,
                                                  and the city-rules advice
PUT  /api/projects/{project_id}/requirements      save
POST /api/projects/{project_id}/requirements/summary   summary for unsaved answers (the form
                                                  calls it after changes)

City rules never stop the owner here. If the plot is saved, the floors the rules usually allow
and the buildable area per floor are shown as advice only; the real check runs on the plans.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.db import get_async_session
from app.accounts.models import User
from app.accounts.users import current_active_user
from app.brief.floors import floor_limit
from app.projects.deps import owned_project
from app.projects.models import ProjectRow
from app.requirements.catalogue import catalogue
from app.requirements.models import Requirements, blank
from app.requirements.summary import summary

router = APIRouter(tags=["requirements"])


def rules_advice(project: ProjectRow, req: Requirements) -> tuple[dict, list[float] | None]:
    try:
        lim = floor_limit(project)
    except Exception:          # a plot the envelope cannot read must never block the wish list
        return {"known": False, "text": "", "over": False}, None
    if not lim.known:
        return {"known": False, "text": "", "over": False}, None
    over = lim.rules_allow is not None and req.floors_above > lim.rules_allow
    text = (f"For a {lim.plot_area_sqyd:,.0f} sq yd plot, Karachi rules usually allow "
            f"{lim.rules_allow} floor{'s' if lim.rules_allow != 1 else ''} ({lim.cite}).")
    if over:
        text += (f" You asked for {req.floors_above}. You can still plan them; the plans are checked "
                 "against the city rules later, and taller buildings need special approval.")
    advice = {"known": True, "rules_allow": lim.rules_allow, "plot_area_sqyd": lim.plot_area_sqyd,
              "clause": lim.clause, "text": text, "over": over}
    return advice, (lim.max_covered_sqft or None)


def answer(project: ProjectRow, req: Requirements, saved: bool) -> dict:
    advice, available = rules_advice(project, req)
    stored = project.requirements or {}
    return {
        "requirements": req.model_dump(mode="json"),
        "saved": saved,
        "saved_at": stored.get("saved_at") if saved else None,
        "summary": summary(req, available),
        "rules": advice,
    }


@router.get("/api/requirements/catalogue")
async def get_catalogue(user: User = Depends(current_active_user)) -> dict:
    return catalogue()


@router.get("/api/projects/{project_id}/requirements")
async def get_requirements(project: ProjectRow = Depends(owned_project)) -> dict:
    stored = project.requirements
    if stored and "requirements" in stored:
        return answer(project, Requirements.model_validate(stored["requirements"]), True)
    return answer(project, blank(), False)


@router.put("/api/projects/{project_id}/requirements")
async def put_requirements(req: Requirements, project: ProjectRow = Depends(owned_project),
                           session: AsyncSession = Depends(get_async_session)) -> dict:
    project.requirements = {"requirements": req.model_dump(mode="json"),
                            "saved_at": datetime.now(timezone.utc).isoformat()}
    await session.commit()
    await session.refresh(project)
    return answer(project, req, True)


@router.post("/api/projects/{project_id}/requirements/summary")
async def preview_summary(req: Requirements, project: ProjectRow = Depends(owned_project)) -> dict:
    return answer(project, req, False)
