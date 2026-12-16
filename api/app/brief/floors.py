"""How many floors the rules allow (Phase 6, step 6).

The number comes from the same place as the Phase 4 envelope: the saved plot and the
rule pack (storeys per plot size, KBTPR 2002 clause 25-2.2.2). The brief never feeds back
into it. The app also stops at 4 floors (ground + 3), whatever the rules say.

A brief that asks for more floors than allowed is refused with the rule and its clause.
If the family plans to add a floor later, that floor has to be allowed too, so it counts.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import HTTPException

from app.brief.models import FLOOR_NAMES, MAX_FLOORS, Brief
from app.geometry.envelope import compute_envelope, default_rules
from app.projects.models import ProjectRow
from app.site.models import Site


@dataclass
class FloorLimit:
    known: bool                       # False until the plot is saved
    allowed: int                      # floors you may plan now (rules, then the app's 4)
    rules_allow: int | None = None    # what the rule pack says for this plot
    rule_id: str | None = None
    clause: str | None = None
    page: int | None = None
    assumed: bool = False
    plot_area_sqyd: float | None = None
    max_covered_sqft: list[float] = field(default_factory=list)   # per level, from the envelope
    text: str = ""

    def to_dict(self) -> dict:
        return {
            "known": self.known, "allowed": self.allowed, "rules_allow": self.rules_allow,
            "app_max": MAX_FLOORS, "rule_id": self.rule_id, "clause": self.clause, "page": self.page,
            "assumed": self.assumed, "plot_area_sqyd": self.plot_area_sqyd,
            "max_covered_sqft": [round(v, 1) for v in self.max_covered_sqft], "text": self.text,
        }

    @property
    def cite(self) -> str:
        if not self.clause:
            return f"rule {self.rule_id}" if self.rule_id else "the rule pack"
        page = f", page {self.page}" if self.page else ""
        return f"KBTPR 2002 clause {self.clause}{page}"


def floor_limit(project: ProjectRow) -> FloorLimit:
    if not project.site:
        return FloorLimit(known=False, allowed=MAX_FLOORS,
                          text="Draw and save the plot first, so we know how many floors the rules allow.")
    site = Site.model_validate(project.site)
    env = compute_envelope(site.shape, site.edges)
    rule = env.storeys or env.height
    raw = default_rules().get(rule.id) if rule else None
    src = (raw or {}).get("source") or {}
    lim = FloorLimit(
        known=True, allowed=min(env.allowed_floors, MAX_FLOORS), rules_allow=env.allowed_floors,
        rule_id=rule.id if rule else None, clause=src.get("clause"), page=src.get("page"),
        assumed=bool(rule and (rule.assumed or rule.needs_check)), plot_area_sqyd=env.plot_area_sqyd,
        max_covered_sqft=[f.max_covered_sqft for f in env.floors],
    )
    area = f"{env.plot_area_sqyd:,.0f} sq yd"
    lim.text = f"Karachi rules allow {env.allowed_floors} floor{'s' if env.allowed_floors != 1 else ''} " \
               f"(ground + {max(env.allowed_floors - 1, 0)}) on a {area} plot ({lim.cite})."
    if env.allowed_floors > MAX_FLOORS:
        lim.text += f" This app plans up to {MAX_FLOORS} floors."
    return lim


def refusal(asked: int, lim: FloorLimit, later: bool = False) -> dict | None:
    """None if the floors are allowed, else the reason with its clause."""
    total = asked + (1 if later else 0)
    if total <= lim.allowed:
        return None
    if lim.rules_allow is not None and total > lim.rules_allow:
        why = (f"You asked for {asked} floor{'s' if asked != 1 else ''}"
               + (" and one more to add later" if later else "")
               + f", but Karachi rules allow at most {lim.rules_allow} on a "
               f"{lim.plot_area_sqyd:,.0f} sq yd plot ({lim.cite}, rule {lim.rule_id}).")
    else:
        why = (f"You asked for {total} floors" + (" counting the one to add later" if later else "")
               + f", but this app plans up to {MAX_FLOORS}.")
    return {"reason": why, "asked": asked, "floor_later": later, "allowed": lim.allowed,
            "rule_id": lim.rule_id, "clause": lim.clause, "page": lim.page}


def check_brief_floors(brief: Brief, lim: FloorLimit) -> None:
    """Raise 422 with the clause if the brief has too many floors; 409 if the plot is not saved."""
    if not lim.known:
        raise HTTPException(409, lim.text)
    r = refusal(len(brief.floors), lim, brief.household.floor_later)
    if r:
        raise HTTPException(422, r)


def floor_name(level: int) -> str:
    return FLOOR_NAMES[level] if level < len(FLOOR_NAMES) else f"Floor {level}"
