"""End-of-phase check: 30 sample briefs give 100% valid JSON and at least 95% correct fields.

The 30 briefs (15 English, 15 Roman Urdu) are in tests/golden/briefs/briefs.json with the
form each one should fill. They run through the built-in reader (no AI key), the same way
the "Fill the form from this text" button does. A mocked LLM run checks the LLM path gives
valid JSON too. Add real briefs from your users to the file over time.
"""
import json

import pytest

from app.brief.complete import complete
from app.brief.llm_reader import read_brief
from app.brief.models import Brief, BriefDraft
from app.brief.text_reader import read_text

from .helpers import LIMIT_240, fields, golden_briefs

BRIEFS = golden_briefs()


def test_there_are_30_briefs_in_both_languages():
    assert len(BRIEFS) == 30
    assert sum(b["id"].startswith("en-") for b in BRIEFS) == 15
    assert sum(b["id"].startswith("ur-") for b in BRIEFS) == 15
    assert len({b["id"] for b in BRIEFS}) == 30


@pytest.mark.parametrize("b", BRIEFS, ids=[b["id"] for b in BRIEFS])
def test_every_brief_gives_valid_json(b):
    draft = read_text(b["text"], LIMIT_240.allowed)
    BriefDraft.model_validate_json(draft.model_dump_json())          # the reader's output
    brief, questions, warnings, method = read_brief(b["text"], LIMIT_240)
    again = Brief.model_validate_json(brief.model_dump_json())        # the filled form
    assert again == brief and method == "text"
    assert all(set(q) == {"field", "question"} for q in questions)
    json.dumps({"brief": brief.model_dump(mode="json"), "questions": questions, "warnings": warnings})


def score() -> tuple[int, int, list]:
    right = total = 0
    misses = []
    for b in BRIEFS:
        brief, *_ = read_brief(b["text"], LIMIT_240)
        exp = b["expect"]
        want = {k: exp[k] for k in ("members", "cars", "elderly", "disabled", "floor_later", "budget_pkr", "style")}
        want["floor_count"] = len(exp["floors"])
        got = fields(brief)
        for k, v in want.items():
            total += 1
            right += got[k] == v
            if got[k] != v:
                misses.append((b["id"], k, v, got[k]))
        for i, ef in enumerate(exp["floors"]):
            gf = brief.floors[i] if i < len(brief.floors) else None
            for k in ("use", "bedrooms", "extras"):
                total += 1
                g = (sorted(gf.extras) if k == "extras" else getattr(gf, k)) if gf else None
                e = sorted(ef[k]) if k == "extras" else ef[k]
                right += g == e
                if g != e:
                    misses.append((b["id"], f"floor {i} {k}", e, g))
    return right, total, misses


def test_at_least_95_percent_of_fields_are_right():
    right, total, misses = score()
    print(f"\n{right} of {total} fields right ({right / total:.1%}). Misses: {misses}")
    assert total >= 400
    assert right / total >= 0.95, misses


def test_missing_values_become_questions():
    brief, questions, _, _ = read_brief("We need 3 bedrooms.", LIMIT_240)
    asked = {q["field"] for q in questions}
    assert {"members", "cars", "budget_pkr", "style", "floors"} <= asked
    assert brief.floors[0].bedrooms == 3


def test_the_api_reads_all_30(client, plot240):
    for b in BRIEFS:
        r = client.post(f"/api/projects/{plot240}/brief/read", json={"text": b["text"]})
        assert r.status_code == 200, (b["id"], r.text)
        body = r.json()
        Brief.model_validate(body["brief"])
        assert body["method"] == "text" and body["rooms"]["floors"]


def test_mocked_llm_answers_are_valid_json_too(client, plot240, llm_mode, monkeypatch):
    """With BRIEF_READER=llm the LLM's JSON goes through the same Pydantic check and completion."""
    import app.brief.llm_reader as lr
    for b in BRIEFS[:10]:
        draft = read_text(b["text"], 3)                          # stands in for a good LLM answer
        monkeypatch.setattr(lr, "call_llm", lambda text, d=draft: d.model_dump_json())
        r = client.post(f"/api/projects/{plot240}/brief/read", json={"text": b["text"]})
        assert r.status_code == 200 and r.json()["method"] == "llm"
        want = complete(draft, LIMIT_240, text=b["text"])[0]
        assert Brief.model_validate(r.json()["brief"]).floors == want.floors
