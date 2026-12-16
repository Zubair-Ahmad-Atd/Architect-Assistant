"""Rules engine (Phase 5, step 1).

Reads the rule pack YAML files, runs every check on a measured plan, and returns a Report.
No AI is used anywhere here: the same plan and the same pack always give the same answer.

Which rules are checked is the CHECKED list below. Every other rule in the pack is listed in
the report under "not_checked", with the reason, so nothing is silently skipped.

Bands (plot size ranges) work exactly like the Phase 4 envelope: 120-199 means 120 up to just
under 200 sq yd, and when two bands hold the plot the narrower one wins. One small change: if
two bands are equally wide (both open-ended, like height 400+ and category H 4000+) the one
that starts higher wins, so category H can be reached.
"""
from __future__ import annotations

import copy
import hashlib
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import yaml

from app.geometry.envelope import EXTRAS_PACK, MAIN_PACK, PACKS_DIR, Rules
from app.rules.measure import Element, MeasuredPlan, measure_plan, measure_project
from app.rules.plan import Plan
from app.rules.report import Report, Row, make_row
from app.schemas.project import Project
from app.site.models import Site

HABITABLE = {"bedroom", "living", "drawing", "dining", "lounge", "servant"}
WET = {"wc": "wc", "bath": "shower", "bath_wc": "bath_wc_combined"}
OTHER_ROOMS = {"store", "laundry", "prayer"}


# --------------------------------------------------------------------------- the pack
class RulePack(Rules):
    """The main pack plus the site extras, read fresh from disk, with a version stamp."""

    def __init__(self, main: dict, extras: dict, stamp: dict):
        self.pack = main.get("pack", MAIN_PACK)
        self.version = main.get("version")
        self._rules = {r["id"]: r for r in main["rules"]}
        self._rules.update({r["id"]: r for r in extras.get("rules", [])})
        self.seismic = copy.deepcopy(extras.get("seismic_zones", {}))
        self.stamp = stamp

    @property
    def ids(self) -> list[str]:
        return list(self._rules)

    def band(self, prefix: str, area_sqyd: float) -> dict | None:
        best = None
        for rid, r in self._rules.items():
            if not rid.startswith(prefix) or "abutting" in rid or not r.get("plot_band"):
                continue
            lo, hi = r["plot_band"]
            top = math.inf if hi is None else hi + 1
            if lo <= area_sqyd < top:
                key = (top - lo, -lo)
                if best is None or key < best[0]:
                    best = (key, r)
        return copy.deepcopy(best[1]) if best else None


_cache: dict[tuple, RulePack] = {}


def load_pack(main: str = MAIN_PACK, extras: str = EXTRAS_PACK, folder: Path = PACKS_DIR) -> RulePack:
    """Read both YAML files. The stamp has the pack name, its version number and a SHA-256 of
    the exact bytes, so a result always says which rules it was checked against, even if
    someone edits the file without changing the version number."""
    paths = [folder / f"{main}.yaml", folder / f"{extras}.yaml"]
    key = tuple((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in paths)
    if key in _cache:
        return _cache[key]
    raw = [p.read_bytes() for p in paths]
    m, x = (yaml.safe_load(b.decode("utf-8")) for b in raw)
    sha = hashlib.sha256(raw[0]).hexdigest()
    xsha = hashlib.sha256(raw[1]).hexdigest()
    both = hashlib.sha256(raw[0] + b"\n--extras--\n" + raw[1]).hexdigest()
    stamp = {
        "pack": m.get("pack", main),
        "version": m.get("version"),
        "sha256": sha,
        "amended_to": m.get("amended_to"),
        "extras": {"pack": x.get("pack", extras), "version": x.get("version"), "sha256": xsha},
        "label": f"{m.get('pack', main)} v{m.get('version')} ({both[:12]})",
    }
    _cache.clear()
    _cache[key] = RulePack(m, x, stamp)
    return _cache[key]


# --------------------------------------------------------------------------- checks
Check = Callable[[MeasuredPlan, RulePack], list[Row]]

# Rule ids (exact) and id prefixes that the checks below can test. tests/phase5 makes sure
# every one of them has a passing and a failing case.
CHECKED_IDS = [
    "plot.min_width",
    "setback.nala.extra", "setback.non_rectangular_min",
    "room.habitable.min_area", "room.habitable.min_width",
    "room.kitchen.min_area", "room.kitchen.min_width",
    "room.wc.min_area", "room.wc.min_width",
    "room.shower.min_area", "room.shower.min_width",
    "room.bath_wc_combined.min_area", "room.bath_wc_combined.min_width",
    "room.habitable.min_clear_height", "room.kitchen.min_clear_height", "room.bath_wc.min_clear_height",
    "room.garage_porch.min_clear_height", "room.passage.min_clear_height",
    "vent.habitable.opening_min", "vent.kitchen.permanent_opening_min", "vent.wc_bath.opening_min",
    "vent.other_room.opening_min", "vent.garage.opening_min",
    "stair.house.riser_max", "stair.house.tread_min", "stair.house.min_width",
]
CHECKED_PREFIXES = [
    "setback.front.", "setback.rear.", "setback.side.", "setback.chamfer.",
    "coverage.footprint_max.", "far.max.", "height.house_max.", "height.house_max_storeys.",
    "parking.house.min_spaces",
]


def is_checked(rule_id: str) -> bool:
    if "abutting" in rule_id:
        return False
    return rule_id in CHECKED_IDS or any(rule_id.startswith(p) for p in CHECKED_PREFIXES)


def check_plot(m: MeasuredPlan, pack: RulePack) -> list[Row]:
    r = pack.get("plot.min_width")
    return [make_row(r, m.frontage_ft, r["value"], "min", m.frontage_el)] if r else []


def check_setbacks(m: MeasuredPlan, pack: RulePack) -> list[Row]:
    rows = []
    for s in m.setbacks:
        for use, limit in s.parts:
            rule = pack.get(use.id)
            if rule is None:
                continue
            rows.append(make_row(rule, s.measured_ft, limit, "min", s.element, unit="ft", tol=0.01))
    for c in m.chamfers:
        rule = pack.get(c.rule.id)
        if rule is not None:
            rows.append(make_row(rule, c.measured_ft, c.length_ft, "min", c.element, unit="ft", tol=0.01,
                                 extra="(measured along each road)"))
    return rows


def check_bulk(m: MeasuredPlan, pack: RulePack) -> list[Row]:
    rows = []
    building = Element(kind="building", label="Whole building")
    cov = pack.band("coverage.footprint_max.", m.area_sqyd)
    if cov:
        cap = cov["value"] / 100 * m.area_sqft
        pct = 100 * m.footprint_sqft / m.area_sqft if m.area_sqft else 0
        rows.append(make_row(cov, m.footprint_sqft, cap, "max", building, unit="sq_ft",
                             extra=f"({pct:.1f}% of the plot; the limit is {cov['value']}% of {m.area_sqft:,.0f} sq ft)"))
    far = pack.band("far.max.", m.area_sqyd)
    if far:
        total = sum(f.covered_sqft for f in m.above_ground)
        porch = sum(f.porch_sqft for f in m.above_ground)
        ex_rule = pack.get("far.excl.car_porch_max_area")
        excluded = min(porch, ex_rule["value"]) if ex_rule and porch else 0.0
        extra = f"(FAR 1:{far['value']} on {m.area_sqft:,.0f} sq ft"
        extra += f"; {excluded:,.0f} sq ft car porch not counted)" if excluded else ")"
        rows.append(make_row(far, total - excluded, far["value"] * m.area_sqft, "max", building, unit="sq_ft",
                             extra=extra))
    h = pack.band("height.house_max.", m.area_sqyd)
    if h:
        rows.append(make_row(h, sum(f.floor_height_ft for f in m.above_ground), h["value"], "max", building, unit="ft",
                             extra="(floor-to-floor heights added up, parapet not counted)"))
    st = pack.band("height.house_max_storeys.", m.area_sqyd)
    if st:
        rows.append(make_row(st, len(m.above_ground), st["value"], "max", building, unit="storeys",
                             extra="(a basement is not counted)" if any(f.level < 0 for f in m.floors) else ""))
    return rows


def check_rooms(m: MeasuredPlan, pack: RulePack) -> list[Row]:
    rows = []
    g = pack.get

    def add(rule_id, measured, limit_of=None, compare="min", unit=None, el=None, extra=""):
        rule = g(rule_id)
        if rule is None:
            return
        limit = rule["value"] if limit_of is None else limit_of(rule)
        rows.append(make_row(rule, measured, limit, compare, el, unit=unit, extra=extra))

    for r in m.rooms:
        el = r.element
        if r.type in HABITABLE:
            add("room.habitable.min_area", r.area_sqft, el=el)
            add("room.habitable.min_width", r.width_ft, el=el)
            add("room.habitable.min_clear_height", r.clear_height_ft, el=el)
            add("vent.habitable.opening_min", r.window_sqft, lambda x: x["value"] / 100 * r.area_sqft,
                unit="sq_ft", el=el, extra=f"({g('vent.habitable.opening_min')['value']}% of {r.area_sqft:,.0f} sq ft floor)")
        elif r.type == "kitchen":
            add("room.kitchen.min_area", r.area_sqft, el=el)
            add("room.kitchen.min_width", r.width_ft, el=el)
            add("room.kitchen.min_clear_height", r.clear_height_ft, el=el)
            add("vent.kitchen.permanent_opening_min", r.window_sqft, lambda x: x["value"] / 100 * r.area_sqft,
                unit="sq_ft", el=el,
                extra=f"({g('vent.kitchen.permanent_opening_min')['value']}% of {r.area_sqft:,.0f} sq ft floor)")
        elif r.type in WET:
            k = WET[r.type]
            add(f"room.{k}.min_area", r.area_sqft, el=el)
            add(f"room.{k}.min_width", r.width_ft, el=el)
            add("room.bath_wc.min_clear_height", r.clear_height_ft, el=el)
            add("vent.wc_bath.opening_min", r.window_sqft, el=el)
        elif r.type in OTHER_ROOMS:
            add("vent.other_room.opening_min", r.window_sqft, lambda x: x["value"] / 100 * r.area_sqft,
                unit="sq_ft", el=el, extra=f"({g('vent.other_room.opening_min')['value']}% of {r.area_sqft:,.0f} sq ft floor)")
        elif r.type in ("garage", "porch"):
            add("room.garage_porch.min_clear_height", r.clear_height_ft, el=el)
            if r.type == "garage":
                add("vent.garage.opening_min", r.window_sqft, lambda x: x["value"] / 100 * r.area_sqft,
                    unit="sq_ft", el=el, extra=f"({g('vent.garage.opening_min')['value']}% of {r.area_sqft:,.0f} sq ft floor)")
        elif r.type == "passage":
            add("room.passage.min_clear_height", r.clear_height_ft, el=el)
    return rows


def check_stair_parking(m: MeasuredPlan, pack: RulePack) -> list[Row]:
    rows = []
    if m.stair is not None:
        el = Element(kind="stair", label="Stair")
        for rid, val, cmp in (("stair.house.riser_max", m.stair.riser_in, "max"),
                              ("stair.house.tread_min", m.stair.tread_in, "min"),
                              ("stair.house.min_width", m.stair.width_ft, "min")):
            rule = pack.get(rid)
            if rule:
                rows.append(make_row(rule, val, rule["value"], cmp, el))
    p = pack.band("parking.house.min_spaces", m.area_sqyd)
    if p:
        rows.append(make_row(p, m.parking_spaces, p["value"], "min", Element(kind="parking", label="Car parking"),
                             unit="count"))
    return rows


CHECKS: list[Check] = [check_plot, check_setbacks, check_bulk, check_rooms, check_stair_parking]


# --------------------------------------------------------------------------- run
def _not_checked(pack: RulePack, m: MeasuredPlan) -> list[dict]:
    out = []
    for rid in pack.ids:
        r = pack.get(rid)
        if is_checked(rid):
            continue
        if r.get("unit") in ("flag", "method"):
            why = "Written rule with no number to measure; the architect checks it by eye."
        elif "abutting" in rid:
            why = "Conditional rule; the book does not say 50% of what (needs check)."
        else:
            why = "Needs details the plan does not hold yet (later phases), or applies to other buildings."
        out.append({"rule_id": rid, "reason": why})
    if m.stair is None:
        for rid in ("stair.house.riser_max", "stair.house.tread_min", "stair.house.min_width"):
            out.append({"rule_id": rid, "reason": "No stair in this plan yet."})
    if m.kind == "project_v1" and m.corner_plot:
        out.append({"rule_id": "setback.chamfer.*", "reason": "Corner cut needs room positions; draw the plan to check it."})
    return out


def run_checks(m: MeasuredPlan, pack: RulePack | None = None) -> Report:
    pack = pack or load_pack()
    rows: list[Row] = []
    for check in CHECKS:
        rows.extend(check(m, pack))
    return Report(stamp=pack.stamp, plan_kind=m.kind, rows=rows, measured=m,
                  not_checked=_not_checked(pack, m), notes=list(m.notes))


def check_project(project: Project | dict, pack: RulePack | None = None) -> Report:
    """Check a Project v1 (a dict is validated first; a bad one raises ValidationError)."""
    pack = pack or load_pack()
    p = project if isinstance(project, Project) else Project.model_validate(project)
    return run_checks(measure_project(p, pack), pack)


def check_plan(plan: Plan | dict, site: Site | dict, pack: RulePack | None = None) -> Report:
    """Check a drawn or generated plan on its site."""
    pack = pack or load_pack()
    pl = plan if isinstance(plan, Plan) else Plan.model_validate(plan)
    st = site if isinstance(site, Site) else Site.model_validate(site)
    return run_checks(measure_plan(pl, st, pack), pack)
