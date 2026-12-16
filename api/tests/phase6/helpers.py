"""Helpers for the Phase 6 tests."""
import io
import json
from pathlib import Path

from app.brief.floors import FloorLimit

GOLDEN = Path(__file__).resolve().parents[1] / "golden" / "briefs" / "briefs.json"
# What floor_limit() gives for a 240 sq yd plot; used where no database is needed.
LIMIT_240 = FloorLimit(known=True, allowed=3, rules_allow=3, rule_id="height.house_max_storeys.upto_399",
                       clause="25-2.2.2", page=275, plot_area_sqyd=240, max_covered_sqft=[1500, 1500, 1500])
LIMIT_400 = FloorLimit(known=True, allowed=2, rules_allow=2, rule_id="height.house_max_storeys.400_plus",
                       clause="25-2.2.2", page=275, plot_area_sqyd=400, max_covered_sqft=[2400, 2400])


def golden_briefs() -> list[dict]:
    return json.loads(GOLDEN.read_text(encoding="utf-8"))["briefs"]


def rect_site(w, d, front_road=40):
    edges = [{"tag": "road", "road_width_ft": front_road, "is_front": True}, {}, {}, {}]
    return {"plot": {"mode": "rect", "width_ft": w, "depth_ft": d}, "edges": edges}


def save_plot(client, project, w, d):
    r = client.put(f"/api/projects/{project}/site", json=rect_site(w, d))
    assert r.status_code == 200, r.text


def png(colour=(245, 245, 242), size=(64, 48), second=None) -> bytes:
    from PIL import Image
    im = Image.new("RGB", size, colour)
    if second:
        for x in range(size[0] // 2):
            for y in range(size[1]):
                im.putpixel((x, y), second)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def upload_photo(client, project, data: bytes, name="front.png"):
    r = client.post(f"/api/projects/{project}/files", files={"file": (name, data, "image/png")},
                    data={"kind": "style_photo"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def brief(floors, **household):
    """A form brief: floors = [(use, bedrooms, [extras]), ...]."""
    return {
        "household": {"members": 5, "cars": 1, **household},
        "floors": [{"level": i, "use": u, "bedrooms": b, "extras": e} for i, (u, b, e) in enumerate(floors)],
        "budget_pkr": 20_000_000,
        "style": {"style": "modern"},
    }


def fields(b) -> dict:
    """The fields the golden file checks, from a Brief."""
    return {
        "members": b.household.members, "cars": b.household.cars, "elderly": b.household.elderly,
        "disabled": b.household.disabled, "floor_later": b.household.floor_later,
        "budget_pkr": b.budget_pkr, "style": b.style.style, "floor_count": len(b.floors),
    }
