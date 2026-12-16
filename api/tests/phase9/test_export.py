"""Step 3: plan SVG with dimensions, the A3 PDF set at 1:100.
Roadmap check: "At 1:100, a 10 ft line measures 30.48 mm in the PDF; dimension strings add up"."""
import io
import xml.etree.ElementTree as ET

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.export.pdf import build_set, fit_floor
from app.export.plan_svg import draw_floor, floor_svg
from app.export.sheet import Frame, Sheet, Text, chain, fmt_in, inches, parse_ft_in
from app.rules.engine import check_plan
from app.rules.plan import Plan
from app.site.models import Site
from app.structure.compute import run_structure

from .helpers import ELDERLY, built, pdf_segments, plan_files, seg_len

NAMES = [p.stem for p in plan_files()]
A3 = (420.0, 297.0)


def make_set(name, brief=ELDERLY):
    plan, dr, site = built(name, brief)
    rep = check_plan(plan, site).to_dict()
    stc = run_structure(Plan.model_validate(plan), site=Site.model_validate(site))
    return build_set(project_name=f"Test {name}", plan=plan, drawing=dr, site=site, report=rep, structure=stc), plan, dr, site


@pytest.fixture(scope="module")
def sets():
    return {n: make_set(n) for n in NAMES}


# --------------------------------------------------------------------------- feet and inches
def test_feet_inches():
    assert fmt_in(121) == "10'-1\"" and fmt_in(0) == "0'-0\"" and fmt_in(inches(12.5)) == "12'-6\""
    assert parse_ft_in("10'-1\"") == 121 and parse_ft_in("0'-6\"") == 6


@settings(max_examples=300, deadline=None)
@given(st.lists(st.floats(min_value=0, max_value=200, allow_nan=False), min_size=2, max_size=15))
def test_chain_labels_always_add_up(ps):
    segs = chain(ps)
    if not segs:
        return
    total = inches(segs[-1][1]) - inches(segs[0][0])
    assert sum(parse_ft_in(lbl) for _, _, lbl in segs) == total


# --------------------------------------------------------------------------- dimension strings on the plans
def _dim_rows(sh: Sheet):
    """Group the dimension labels by the row they sit on (same y for horizontal rows)."""
    rows = {}
    for s in sh.shapes:
        if isinstance(s, Text) and "'-" in s.text and " x " not in s.text:
            key = ("h", round(s.y, 0)) if not s.rotate else ("v", round(s.x, 0))
            rows.setdefault(key, []).append(parse_ft_in(s.text))
    return rows


@pytest.mark.parametrize("name", NAMES)
def test_dimension_strings_add_up_on_every_floor(name):
    plan, dr, site = built(name)
    s = Site.model_validate(site)
    corners = [tuple(p) for p in s.shape.corners]
    for f in plan["floors"]:
        sh = Sheet(600, 600)
        draw_floor(sh, Frame(-10, -10, 60, 60, 100), plan, dr, f["level"], corners, None)
        xs = sorted({v for r in f["rooms"] for v in (r["x_ft"], r["x_ft"] + r["width_ft"])})
        ys = sorted({v for r in f["rooms"] for v in (r["y_ft"], r["y_ft"] + r["length_ft"])})
        # room chain == overall building == middle part of the plot chain
        for pos, plot_len in ((xs, s.shape.width_ft), (ys, s.shape.depth_ft)):
            segs = chain(pos)
            overall = inches(pos[-1]) - inches(pos[0])
            assert sum(parse_ft_in(l) for _, _, l in segs) == overall
        rows = _dim_rows(sh)
        sums = sorted(sum(v) for v in rows.values())
        # the plot rows (setbacks + building) add up to the plot width and depth
        assert inches(s.shape.width_ft) in sums and inches(s.shape.depth_ft) in sums
        assert inches(xs[-1] - xs[0]) in sums or (inches(xs[-1]) - inches(xs[0])) in sums


# --------------------------------------------------------------------------- SVG
@pytest.mark.parametrize("name", NAMES)
def test_svg_is_valid_and_at_1_to_100(name):
    plan, dr, site = built(name)
    for f in plan["floors"]:
        svg = floor_svg(plan, dr, f["level"], site)
        root = ET.fromstring(svg)
        w = float(root.get("width").removesuffix("mm"))
        vb = [float(v) for v in root.get("viewBox").split()]
        assert vb[2] == pytest.approx(w, abs=0.01)                  # 1 user unit = 1 mm
        texts = [t.text for t in root.iter("{http://www.w3.org/2000/svg}text")]
        assert any("PLAN" in (t or "") for t in texts) and "SCALE 1:100" in texts
        assert "<script" not in svg


# --------------------------------------------------------------------------- the PDF
def test_10_ft_is_30_48_mm_in_the_pdf(sets):
    """The scale bar on every floor sheet is a single line drawn 10 ft long at 1:100. Read the
    finished PDF back and measure it."""
    for name, ((pdf, meta), plan, dr, site) in sets.items():
        floor_pages = [i for i, s in enumerate(meta["sheets"]) if s["number"].startswith("A-1")]
        assert floor_pages
        for i in floor_pages:
            assert meta["sheets"][i]["scale"] == "1:100"
            segs = pdf_segments(pdf, i)
            bars = [s for s in segs if abs(s[1] - s[3]) < 1e-6 and abs(seg_len(s) - 30.48) < 0.01]
            assert bars, f"{name} page {i + 1}: no 30.48 mm line"
            print(f"  {name} {meta['sheets'][i]['number']}: 10 ft = {seg_len(bars[0]):.3f} mm")


def test_overall_dimension_ticks_match_the_building_at_1_to_100(sets):
    """The overall building width, read from the tick marks in the PDF, is width_ft x 3.048 mm."""
    for name, ((pdf, meta), plan, dr, site) in sets.items():
        i = next(k for k, s in enumerate(meta["sheets"]) if s["number"] == "A-101")
        ground = min(plan["floors"], key=lambda f: f["level"])
        xs = [v for r in ground["rooms"] for v in (r["x_ft"], r["x_ft"] + r["width_ft"])]
        want = (max(xs) - min(xs)) * 3.048
        ticks = [s for s in pdf_segments(pdf, i) if abs(s[0] - s[2]) < 1e-6 and 3.1 < seg_len(s) < 3.3]
        by_y = {}
        for t in ticks:
            by_y.setdefault(round(min(t[1], t[3]), 2), []).append(t[0])
        spans = [max(v) - min(v) for v in by_y.values() if len(v) == 2]
        assert any(abs(sp - want) < 0.01 for sp in spans), (name, want, spans)


def test_sheets_are_a3_and_complete(sets):
    from pypdf import PdfReader
    for name, ((pdf, meta), plan, dr, site) in sets.items():
        r = PdfReader(io.BytesIO(pdf))
        assert len(r.pages) == meta["pages"]
        for pg in r.pages:
            w, h = float(pg.mediabox.width) * 25.4 / 72, float(pg.mediabox.height) * 25.4 / 72
            assert sorted((round(w, 1), round(h, 1))) == sorted(A3)
        nums = [s["number"] for s in meta["sheets"]]
        floors = len([f for f in plan["floors"] if f["rooms"]])
        assert nums[0] == "A-000"
        assert sum(n.startswith("A-1") for n in nums) == floors
        assert any(n.startswith("A-2") for n in nums)
        assert "S-101" in nums and "S-102" in nums and "R-101" in nums
        text = "".join(p.extract_text() for p in r.pages)
        assert "RULES CHECK REPORT" in text and "COLUMN LAYOUT" in text and "GROUND FLOOR PLAN" in text
        assert "PRELIMINARY - NOT FOR CONSTRUCTION" in text
        assert f"1 of {meta['pages']}" in text
        root = r.trailer["/Root"]
        assert not ({"/OpenAction", "/AA", "/Names", "/AcroForm"} & set(root.keys()))   # no scripts, no forms
        assert all("/Annots" not in pg for pg in r.pages)                               # no links or actions
        assert not r.is_encrypted


def test_rules_report_lists_every_checked_rule(sets):
    from pypdf import PdfReader
    (pdf, meta), plan, dr, site = sets[NAMES[0]]
    rep = check_plan(plan, site).to_dict()
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages)
    for r in rep["rules"]:
        assert r["rule_id"] in text
    assert rep["rule_pack"]["label"] in text


def test_same_input_same_pdf():
    a = make_set(NAMES[0])[0][0]
    b = make_set(NAMES[0])[0][0]
    assert a == b


def test_big_plot_drops_to_1_to_200():
    plan = {"plan_version": 1, "floors": [{"level": 0, "rooms": [
        {"id": "a", "type": "living", "x_ft": 10, "y_ft": 10, "width_ft": 100, "length_ft": 150}]}]}
    size, scale, _ = fit_floor(plan, [(0, 0), (120, 0), (120, 170), (0, 170)])
    assert scale == 200
    size, scale, _ = fit_floor(plan | {"floors": [{"level": 0, "rooms": [plan["floors"][0]["rooms"][0] | {"width_ft": 30, "length_ft": 60}]}]},
                               [(0, 0), (50, 0), (50, 80), (0, 80)])
    assert scale == 100


def test_pdf_with_no_structure_still_builds():
    plan, dr, site = built(NAMES[0])
    rep = check_plan(plan, site).to_dict()
    pdf, meta = build_set(project_name="x", plan=plan, drawing=dr, site=site, report=rep, structure=None)
    assert pdf.startswith(b"%PDF-") and not any(s["number"].startswith("S-") for s in meta["sheets"])
