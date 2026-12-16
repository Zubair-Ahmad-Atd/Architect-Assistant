from pathlib import Path

import pytest
import yaml

PACK = Path(__file__).resolve().parents[1] / "rules" / "packs" / "karachi_sbca.yaml"


@pytest.fixture(scope="module")
def pack():
    with PACK.open(encoding="utf-8") as f:
        return yaml.safe_load(f)


def test_header(pack):
    for key in ("pack", "version", "source_doc", "amended_to"):
        assert key in pack, f"header missing {key}"


def test_every_rule_has_required_fields(pack):
    rules = pack["rules"]
    assert rules, "no rules"
    for r in rules:
        rid = r.get("id", "<no id>")
        for key in ("id", "value", "unit", "source"):
            assert key in r and r[key] is not None, f"{rid}: missing {key}"
        assert r["source"].get("clause"), f"{rid}: source.clause empty"
        assert r["source"].get("page"), f"{rid}: source.page empty"


def test_ids_unique(pack):
    ids = [r["id"] for r in pack["rules"]]
    assert len(ids) == len(set(ids)), "duplicate rule ids"


def test_assumed_rules_are_flagged(pack):
    for r in pack["rules"]:
        if r.get("assumed"):
            assert r.get("needs_check") is True, f"{r['id']}: assumed rule must have needs_check: true"
            assert "ASSUMED" in r["source"]["clause"], f"{r['id']}: source.clause must say ASSUMED"
            assert r.get("note"), f"{r['id']}: assumed rule needs a note with its basis"


def test_bands_do_not_overlap(pack):
    groups = {}
    for r in pack["rules"]:
        band = r.get("plot_band")
        if not band or "abutting" in r["id"] or r["id"].endswith("cat_G") or r["id"].endswith("cat_H"):
            continue
        prefix = r["id"].rsplit(".", 1)[0]
        lo, hi = band[0], band[1] if band[1] is not None else float("inf")
        for olo, ohi, oid in groups.get(prefix, []):
            assert hi < olo or lo > ohi, f"{r['id']} overlaps {oid}"
        groups.setdefault(prefix, []).append((lo, hi, r["id"]))
