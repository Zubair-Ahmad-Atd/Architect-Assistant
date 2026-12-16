"""End-of-phase check: the form and the same needs typed as text give the same room list;
the form works with no AI key."""
import builtins

import pytest

from app.brief.llm_reader import read_brief
from app.brief.models import Brief
from app.brief.templates import room_list, rooms_signature

from .helpers import LIMIT_240, brief

# (typed text, the same needs filled in the form)
PAIRS = [
    ("We are 5 people, 1 car. Ground floor for parents with 2 bedrooms, first floor for us with 3 bedrooms "
     "and a study. Budget 2 crore. Modern.",
     brief([("parents", 2, ["drawing", "dining"]), ("family", 3, ["study"])])),
    ("Hum 5 log hain, ek gari. Neeche ammi abbu ke liye 2 kamre, upar hamare liye 3 kamre aur study. "
     "Budget 2 crore. Jadeed.",
     brief([("parents", 2, ["drawing", "dining"]), ("family", 3, ["study"])])),
    ("5 people, 1 car. Single storey, 3 bedrooms, a prayer room and a store. No dining room. 2 crore, modern.",
     brief([("family", 3, ["drawing", "prayer", "store"])])),
    ("5 log, 1 gari. G+2. Ground floor hamare liye 3 kamre, pehli manzil walidain ke liye 2 kamre, doosri "
     "manzil kiraye par 2 kamre. 2 crore. Modern.",
     brief([("family", 3, ["drawing", "dining"]), ("parents", 2, []), ("rental", 2, [])])),
    ("5 people and 1 car. My grandmother is old and uses a wheelchair. Two floors: ground floor for parents "
     "with 1 bedroom, first floor for us with 3 bedrooms. Budget 2 crore, modern.",
     brief([("parents", 1, ["drawing", "dining"]), ("family", 3, [])], elderly=True, disabled=True)),
    ("5 people, 1 car. Ground floor only, 3 bedrooms, we will add one more floor later. 2 crore, modern.",
     brief([("family", 3, ["drawing", "dining"])], floor_later=True)),
]


@pytest.mark.parametrize("text,form", PAIRS, ids=[f"pair-{i}" for i in range(len(PAIRS))])
def test_text_and_form_give_the_same_rooms(text, form):
    typed, _, _, _ = read_brief(text, LIMIT_240)
    filled = Brief.model_validate(form)
    assert typed.floors == filled.floors
    assert typed.household == filled.household
    assert rooms_signature(room_list(typed, LIMIT_240)) == rooms_signature(room_list(filled, LIMIT_240))


def test_same_through_the_api(client, plot240):
    text, form = PAIRS[0]
    typed = client.post(f"/api/projects/{plot240}/brief/read", json={"text": text}).json()
    filled = client.post(f"/api/projects/{plot240}/brief/rooms", json=form).json()
    assert rooms_signature(typed["rooms"]) == rooms_signature(filled["rooms"])


def test_the_form_works_with_no_ai_key(client, plot240, monkeypatch):
    """No ANTHROPIC_API_KEY and the anthropic package cannot even be imported: GET, preview,
    fill-from-text and save all still work."""
    real_import = builtins.__import__

    def no_anthropic(name, *a, **k):
        if name == "anthropic" or name.startswith("anthropic."):
            raise ImportError("anthropic is not installed")
        return real_import(name, *a, **k)

    monkeypatch.setattr(builtins, "__import__", no_anthropic)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    start = client.get(f"/api/projects/{plot240}/brief")
    assert start.status_code == 200 and start.json()["saved"] is False and start.json()["reader"] == "text"
    form = brief([("parents", 2, ["drawing", "dining"]), ("family", 3, ["study"]), ("rental", 2, [])])
    assert client.post(f"/api/projects/{plot240}/brief/rooms", json=form).status_code == 200
    r = client.post(f"/api/projects/{plot240}/brief/read", json={"text": "3 bedrooms, 2 cars"})
    assert r.status_code == 200 and r.json()["method"] == "text"
    saved = client.put(f"/api/projects/{plot240}/brief", json=form)
    assert saved.status_code == 200, saved.text
    again = client.get(f"/api/projects/{plot240}/brief").json()
    assert again["saved"] is True and again["brief"]["floors"] == saved.json()["brief"]["floors"]
    assert again["rooms"]["total_rooms"] == saved.json()["rooms"]["total_rooms"] > 10


def test_text_only_changes_what_it_mentions(client, plot240):
    """'Fill from text' keeps the rest of the form as it is."""
    form = brief([("parents", 2, ["drawing", "dining"]), ("family", 3, [])])
    r = client.post(f"/api/projects/{plot240}/brief/read", json={"text": "We have 3 cars now.", "base": form}).json()
    assert r["brief"]["household"]["cars"] == 3
    assert r["brief"]["floors"] == Brief.model_validate(form).model_dump(mode="json")["floors"]
    assert r["brief"]["budget_pkr"] == 20_000_000 and r["brief"]["style"]["style"] == "modern"


def test_text_with_a_new_layout_keeps_the_forms_extras(client, plot240):
    """The starting form has drawing + dining on the ground floor. Text that lays out the floors
    again moves them to the new main floor instead of dropping them."""
    start = client.get(f"/api/projects/{plot240}/brief").json()["brief"]
    text = "Ground floor on rent with 2 bedrooms. First floor for us with 3 bedrooms and a prayer room."
    r = client.post(f"/api/projects/{plot240}/brief/read", json={"text": text, "base": start}).json()
    floors = r["brief"]["floors"]
    assert floors[0]["use"] == "rental" and floors[0]["extras"] == []
    assert sorted(floors[1]["extras"]) == ["dining", "drawing", "prayer"]
