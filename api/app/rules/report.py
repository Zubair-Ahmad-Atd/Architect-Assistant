"""Rule results and the report (Phase 5, step 1).

One Row is one rule applied to one thing (a room, a wall, a side, the whole building):
rule id, pass or fail, the measured value, the limit, the clause and page, and what it
belongs to. The wording here is what the architect reads and signs, so keep it plain.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

from app.rules.measure import Element, MeasuredPlan

# rule id prefix -> (title, what is measured)
TITLES: list[tuple[str, str, str]] = [
    ("plot.min_width", "Plot width", "frontage"),
    ("setback.front.", "Front setback", "gap to the front property line"),
    ("setback.rear.", "Rear setback", "gap to the rear property line"),
    ("setback.side.", "Side setback", "gap to the side property line"),
    ("setback.nala.", "Nala setback", "gap to the nala side"),
    ("setback.non_rectangular_min", "Setback on an odd-shaped plot", "gap to the property line"),
    ("setback.chamfer.", "Corner cut", "clear distance from the road corner"),
    ("coverage.footprint_max.", "Ground coverage", "covered area"),
    ("far.max.", "Floor area ratio (FAR)", "total floor area"),
    ("height.house_max_storeys.", "Storeys", "storeys above ground"),
    ("height.house_max.", "Building height", "height from plinth"),
    ("room.", "Room size", ""),
    ("vent.", "Window / ventilation", "window area"),
    ("stair.house.riser_max", "Stair riser", "riser"),
    ("stair.house.tread_min", "Stair tread", "tread"),
    ("stair.house.min_width", "Stair width", "width"),
    ("parking.", "Car parking", "car spaces"),
]
UNIT = {"ft": "ft", "sq_ft": "sq ft", "in": "in", "storeys": "storeys", "count": "", "percent": "%"}


def title_of(rule_id: str) -> tuple[str, str]:
    for prefix, title, what in TITLES:
        if rule_id.startswith(prefix):
            if prefix == "room.":
                if rule_id.endswith("min_area"):
                    return "Room area", "area"
                if rule_id.endswith("min_width"):
                    return "Room width", "width"
                return "Clear height", "clear height"
            return title, what
    return rule_id, "value"


def num(v: Optional[float]) -> str:
    if v is None:
        return "-"
    if abs(v - round(v)) < 0.005:
        return f"{round(v):,}"
    return f"{v:,.2f}".rstrip("0").rstrip(".")


def clause_text(rule: dict) -> str:
    if rule.get("assumed"):
        return "assumed limit, not in KBTPR 2002"
    src = rule.get("source") or {}
    page = src.get("page")
    out = f"KBTPR 2002 clause {src.get('clause', '?')}"
    if page not in (None, "n/a"):
        out += f", page {page}"
    return out


@dataclass
class Row:
    rule_id: str
    status: str                       # pass or fail
    measured: Optional[float]
    limit: float
    unit: str
    compare: str                      # min (measured must be >= limit) or max (<=)
    element: Element
    rule: dict
    extra: str = ""                   # one more sentence, e.g. "(65% of 2,160 sq ft)"
    pack_version: str = ""

    def to_dict(self) -> dict:
        title, what = title_of(self.rule_id)
        src = self.rule.get("source") or {}
        return {
            "rule_id": self.rule_id,
            "title": title,
            "category": self.rule.get("category"),
            "status": self.status,
            "measured": None if self.measured is None else round(self.measured, 3),
            "limit": round(self.limit, 3),
            "unit": self.unit,
            "compare": self.compare,
            "clause": src.get("clause"),
            "page": src.get("page"),
            "element": self.element.to_dict(),
            "message": self.message(),
            "needs_check": bool(self.rule.get("needs_check")),
            "assumed": bool(self.rule.get("assumed")),
            "pack_version": self.pack_version,
        }

    def message(self) -> str:
        _, what = title_of(self.rule_id)
        u = UNIT.get(self.unit, self.unit)
        us = f" {u}" if u else ""
        one = " storey" if self.unit == "storeys" else us
        who = self.element.label
        lim = f"{num(self.limit)}{us}"
        ref = clause_text(self.rule)
        extra = f" {self.extra}" if self.extra else ""
        if self.measured is None:
            return f"{who}: nothing is built here, so this passes (limit {lim}; {ref})."
        got = f"{num(self.measured)}{one if self.measured == 1 else us}"
        if self.status == "fail":
            if self.compare == "min":
                return f"{who}: {what} is {got}, but at least {lim} is needed{extra} ({ref})."
            return f"{who}: {what} is {got}, but at most {lim} is allowed{extra} ({ref})."
        word = "at least" if self.compare == "min" else "at most"
        return f"{who}: {what} is {got}; {word} {lim}{extra} ({ref})."


def make_row(rule: dict, measured: Optional[float], limit: float, compare: str, element: Element,
             unit: Optional[str] = None, extra: str = "", tol: float = 1e-6) -> Row:
    if measured is None:
        ok = True
    elif compare == "min":
        ok = measured >= limit - tol
    else:
        ok = measured <= limit + tol
    return Row(rule_id=rule["id"], status="pass" if ok else "fail", measured=measured, limit=float(limit),
               unit=unit or rule.get("unit", ""), compare=compare, element=element, rule=rule, extra=extra)


@dataclass
class Report:
    stamp: dict
    plan_kind: str
    rows: list[Row]
    measured: MeasuredPlan
    not_checked: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def fails(self) -> list[Row]:
        return [r for r in self.rows if r.status == "fail"]

    @property
    def passed(self) -> bool:
        return not self.fails

    def failed_rule_ids(self) -> list[str]:
        return sorted({r.rule_id for r in self.fails})

    def to_dict(self) -> dict:
        for r in self.rows:
            r.pack_version = self.stamp["label"]
        by_rule: dict[str, dict] = {}
        for r in self.rows:
            d = by_rule.setdefault(r.rule_id, {"rule_id": r.rule_id, "title": title_of(r.rule_id)[0],
                                               "status": "pass", "fails": 0, "checks": 0,
                                               "clause": (r.rule.get("source") or {}).get("clause"),
                                               "assumed": bool(r.rule.get("assumed")),
                                               "needs_check": bool(r.rule.get("needs_check"))})
            d["checks"] += 1
            if r.status == "fail":
                d["status"] = "fail"
                d["fails"] += 1
        m = self.measured
        above = m.above_ground
        rows = sorted(self.rows, key=lambda r: (r.status != "fail", r.rule_id))
        return {
            "rule_pack": self.stamp,
            "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "plan_kind": self.plan_kind,
            "passed": self.passed,
            "counts": {"rules": len(by_rule), "rules_failed": sum(1 for d in by_rule.values() if d["status"] == "fail"),
                       "checks": len(self.rows), "flags": len(self.fails), "not_checked": len(self.not_checked)},
            "failed_rules": self.failed_rule_ids(),
            "results": [r.to_dict() for r in rows],
            "rules": sorted(by_rule.values(), key=lambda d: (d["status"] != "fail", d["rule_id"])),
            "summary": {
                "plot_area_sqyd": round(m.area_sqyd, 2),
                "plot_area_sqft": round(m.area_sqft, 2),
                "frontage_ft": round(m.frontage_ft, 2),
                "footprint_sqft": round(m.footprint_sqft, 2),
                "total_floor_sqft": round(sum(f.covered_sqft for f in above), 2),
                "height_ft": round(sum(f.floor_height_ft for f in above), 2),
                "storeys": len(above),
                "basement": any(f.level < 0 for f in m.floors),
            },
            "not_checked": self.not_checked,
            "notes": self.notes,
            "signoff": ("These results come from the rule pack named above. Limits marked 'assumed' or "
                        "'needs check' are not confirmed. A licensed architect must check this report "
                        "before it is used for an approval."),
        }
