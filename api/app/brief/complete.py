"""Turn a reader's draft into a full brief (Phase 6, step 3).

Both readers (the built-in text reader and the optional LLM) give a BriefDraft. This one
function turns it into the same Brief the form edits, so typed text and the form always
end in the same room list. It is plain code, no AI:

- a value the text did not give stays as it is in the form (or the default), and becomes a
  question if it is still missing (people, cars, floors, bedrooms, budget, style);
- floors above what the rules allow are refused with the clause and change nothing;
- bedrooms given as a total are shared out over the floors;
- the drawing and dining room go on the main floor unless the text says "no drawing room".
"""
from __future__ import annotations

from app.brief.floors import FloorLimit, floor_name, refusal
from app.brief.models import MAX_FLOORS, Brief, BriefDraft, FloorNeed, Household, StyleChoice

DEFAULT_BEDROOMS = {"family": 3, "parents": 2, "rental": 2}
PRIORITY = {"family": 0, "parents": 1, "rental": 2}
DEFAULT_EXTRAS = ["drawing", "dining"]
UPPER_EXTRAS = {"tv_lounge", "study"}            # go on the (first) family floor
MIN_BUDGET, MAX_BUDGET = 100_000, 100_000_000_000


def main_level(floors: list[FloorNeed]) -> int:
    """Where guests come in: the lowest floor that is not a rental portion."""
    return next((f.level for f in floors if f.use != "rental"), 0)


def default_brief(lim: FloorLimit | None = None) -> Brief:
    return complete(BriefDraft(), lim)[0]


def complete(draft: BriefDraft, lim: FloorLimit | None, base: Brief | None = None,
             text: str | None = None) -> tuple[Brief, list[dict], list[str]]:
    questions: list[dict] = []
    warnings: list[str] = []
    allowed = lim.allowed if lim else MAX_FLOORS
    bh = base.household if base else Household()

    # ---------------------------------------------------------------- household
    later = draft.floor_later if draft.floor_later is not None else bh.floor_later
    if later and allowed - 1 < 1:
        r = refusal(1, lim, True) if lim else None
        warnings.append((r["reason"] if r else "One more floor later is not allowed here.")
                        + " So 'add a floor later' was not ticked.")
        later = False
    hh = Household(
        members=draft.members if draft.members is not None else bh.members,
        elderly=bool(draft.elderly) or (draft.elderly is None and bh.elderly),
        disabled=bool(draft.disabled) or (draft.disabled is None and bh.disabled),
        cars=min(draft.cars, 6) if draft.cars is not None else bh.cars,
        floor_later=later,
    )
    if draft.cars is not None and draft.cars > 6:
        warnings.append("The form takes up to 6 cars; 6 is used.")

    # ---------------------------------------------------------------- how many floors
    max_now = allowed - (1 if later else 0)
    asked = [f.level + 1 for f in draft.floors] + ([draft.floor_count] if draft.floor_count else [])
    too_many = [a for a in asked if a > max_now]
    if too_many:
        r = refusal(max(too_many), lim, later) if lim else None
        reason = r["reason"] if r else f"This app plans up to {MAX_FLOORS} floors."
        warnings.append(reason + " That part of the text was ignored; nothing else changed.")
    dfloors = {f.level: f for f in draft.floors if f.level < max_now}
    count = draft.floor_count if draft.floor_count and draft.floor_count <= max_now else 0
    n = max([lv + 1 for lv in dfloors] + [count, 0])
    text_has_floors = n > 0
    if n == 0:
        n = len(base.floors) if base else 1
        n = min(n, max_now)
        if not base:
            questions.append({"field": "floors", "question":
                              f"How many floors do you want? The rules allow up to {max_now} here."
                              if lim and lim.known else "How many floors do you want?"})

    # ---------------------------------------------------------------- use of each floor
    def base_floor(level: int) -> FloorNeed | None:
        if base and level < len(base.floors) and not text_has_floors:
            return base.floors[level]
        if base and level < len(base.floors) and level not in dfloors:
            return base.floors[level]
        return None

    uses = []
    for lv in range(n):
        d, b = dfloors.get(lv), base_floor(lv)
        uses.append((d.use if d and d.use else None) or (b.use if b else "family"))

    # ---------------------------------------------------------------- bedrooms
    beds: dict[int, int] = {}
    for lv in range(n):
        d = dfloors.get(lv)
        if d and d.bedrooms is not None:
            beds[lv] = d.bedrooms
    total = draft.total_bedrooms
    if total is not None and total < sum(beds.values()):
        warnings.append(f"The text says {total} bedrooms in all, but more are listed per floor; the per-floor numbers are used.")
        total = None
    free = [lv for lv in range(n) if lv not in beds]
    if total is not None:
        share = share_out(total - sum(beds.values()), [(lv, uses[lv]) for lv in free])
        beds.update(share)
    else:
        for lv in free:
            b = base_floor(lv)
            beds[lv] = b.bedrooms if b else DEFAULT_BEDROOMS[uses[lv]]
        if not base and not draft.floors and draft.total_bedrooms is None:
            questions.append({"field": "bedrooms", "question": "How many bedrooms do you need, and on which floor?"})
    beds = {lv: min(v, 8) for lv, v in beds.items()}

    # ---------------------------------------------------------------- extras
    floors = []
    for lv in range(n):
        d, b = dfloors.get(lv), base_floor(lv)
        extras = list(d.extras) if d else []
        if b:
            extras = list(b.extras) + [e for e in extras if e not in b.extras]
        floors.append(FloorNeed(level=lv, use=uses[lv], bedrooms=beds[lv], extras=extras))
    main = main_level(floors)
    # TV lounge and study: the family floor above the main floor if there is one, else the main floor
    family = next((f.level for f in floors if f.use == "family" and f.level != main),
                  next((f.level for f in floors if f.use == "family"), main))
    wanted = list(draft.extras)
    if not base:
        wanted = [e for e in DEFAULT_EXTRAS if e not in draft.no_extras] + wanted
    elif text_has_floors:
        # The text gave a new floor layout: keep the extras the form already had, on the new floors.
        carried = [e for f in base.floors if f.level in dfloors or f.level >= n for e in f.extras]
        wanted = [e for e in carried if e not in wanted] + wanted
    for e in wanted:
        if any(e in f.extras for f in floors):
            continue
        floors[family if e in UPPER_EXTRAS else main].extras.append(e)
    for f in floors:
        f.extras = [e for e in f.extras if e not in draft.no_extras]

    # ---------------------------------------------------------------- budget and style
    budget = base.budget_pkr if base else None
    if draft.budget_pkr is not None:
        if MIN_BUDGET <= draft.budget_pkr <= MAX_BUDGET:
            budget = draft.budget_pkr
        else:
            warnings.append(f"The budget in the text (Rs {draft.budget_pkr:,}) looks wrong, so it was not used.")
    bs = base.style if base else StyleChoice()
    style = StyleChoice(
        style=draft.style or bs.style,
        materials=list(draft.materials) or list(bs.materials),
        colours=list(draft.colours) or list(bs.colours),
        photo_file_id=bs.photo_file_id, tags_from_photo=bs.tags_from_photo, tags_confirmed=bs.tags_confirmed,
    )

    if hh.members is None:
        questions.append({"field": "members", "question": "How many people will live in the house?"})
    if hh.cars is None:
        questions.append({"field": "cars", "question": "How many cars need parking?"})
    if budget is None:
        questions.append({"field": "budget_pkr", "question": "What is your budget in rupees (for example 3 crore)?"})
    if style.style is None:
        questions.append({"field": "style", "question": "Do you want a modern, traditional or mixed look?"})

    brief = Brief(household=hh, floors=floors, budget_pkr=budget, style=style,
                  text=(text or (base.text if base else None)))
    return brief, questions, warnings


def share_out(total: int, floors: list[tuple[int, str]]) -> dict[int, int]:
    """Share bedrooms over floors: first up to each floor's usual number (family first, then
    parents, then rental, lower floors first), then any left over to the family floors."""
    out = {lv: 0 for lv, _ in floors}
    if not floors or total <= 0:
        return out
    order = sorted(floors, key=lambda t: (PRIORITY[t[1]], t[0]))
    left = total
    while left > 0:
        moved = False
        for lv, use in order:
            if left and out[lv] < DEFAULT_BEDROOMS[use]:
                out[lv] += 1
                left -= 1
                moved = True
        if not moved:
            break
    extra = [lv for lv, use in order if use == "family"] or [lv for lv, _ in order]
    i = 0
    while left > 0:
        out[extra[i % len(extra)]] += 1
        left -= 1
        i += 1
    return out


def describe(brief: Brief) -> str:
    """One line per floor, used in messages."""
    return "; ".join(f"{floor_name(f.level)}: {f.use}, {f.bedrooms} bedrooms" for f in brief.floors)
