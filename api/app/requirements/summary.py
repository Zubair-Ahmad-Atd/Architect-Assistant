"""Totals for each floor and the building: area asked for, people and machine loads.

Nothing here is a rule check. The numbers help the owner see early if a floor is asking for
more than the plot can give, and give the structure step a design load per floor.
All factors come from catalogue.json and are ASSUMED typical values.
"""
from __future__ import annotations

import math

from app.requirements.catalogue import catalogue, use_of
from app.requirements.models import Floor, Requirements, floor_name

KG_TO_LB = 2.20462
HEAVY_ITEM_KG = 1000          # one item this heavy needs the engineer to look at the slab under it


def floor_summary(f: Floor, available_sqft: float | None = None) -> dict:
    use = use_of(f.use) if f.use else None
    factor = catalogue()["circulation_factor"]
    net = sum(s.count * s.area_sqft for s in f.spaces)
    gross = net * factor
    sq_per_person = use["sqft_per_person"] if use else None
    holds = math.floor(gross / sq_per_person) if (use and gross > 0) else None
    weight = sum(m.count * m.weight_kg for m in f.machines)
    power = sum(m.count * m.power_kw for m in f.machines)
    heavy = [m.name for m in f.machines if m.count > 0 and m.weight_kg >= HEAVY_ITEM_KG]
    area_for_load = gross or available_sqft or 0
    machine_psf = (weight * KG_TO_LB / area_for_load) if area_for_load else None
    notes: list[str] = []
    if f.use is None:
        notes.append("Choose what this floor is for.")
    if available_sqft and gross > available_sqft * 1.02:
        notes.append(f"Asks for about {gross:,.0f} sq ft but about {available_sqft:,.0f} sq ft can be built on this floor.")
    if holds is not None and f.people.peak and f.people.peak > holds:
        notes.append(f"{f.people.peak} people at the busiest time is more than the ~{holds} this much "
                     f"{use['name']} space usually holds; stairs and exits will need to be wider.")
    if heavy:
        notes.append("Heavy items (" + ", ".join(heavy) + "): the engineer must check the slab under them; "
                     "the ground floor or a basement is the easiest place for them.")
    return {
        "level": f.level, "name": floor_name(f.level), "use": f.use,
        "use_label": (f.use_name or use["name"]) if use else None,
        "spaces": sum(s.count for s in f.spaces if s.count > 0),
        "net_sqft": round(net, 1), "gross_sqft": round(gross, 1),
        "available_sqft": round(available_sqft, 1) if available_sqft else None,
        "people_regular": f.people.regular, "people_peak": f.people.peak, "people_usual_max": holds,
        "machine_weight_kg": round(weight, 1), "machine_power_kw": round(power, 2),
        "machine_psf": round(machine_psf, 1) if machine_psf is not None else None,
        "live_load_psf": use["live_load_psf"] if use else None,
        "heavy_items": heavy, "notes": notes,
    }


def summary(req: Requirements, available: list[float] | None = None) -> dict:
    """available[i] = buildable sq ft on floor i above ground (ground = 0), if known."""
    def avail(level: int) -> float | None:
        if not available:
            return None
        return available[min(max(level, 0), len(available) - 1)]

    floors = [floor_summary(f, avail(f.level)) for f in req.floors]
    return {
        "floors": floors,
        "total_floors": len(req.floors),
        "gross_sqft": round(sum(x["gross_sqft"] for x in floors), 1),
        "people_peak": sum(x["people_peak"] or 0 for x in floors),
        "machine_power_kw": round(sum(x["machine_power_kw"] for x in floors), 2),
        "complete": all(f.use for f in req.floors),
        "note": catalogue()["note"],
    }
