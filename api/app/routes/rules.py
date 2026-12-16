"""Read-only rule packs, for the architect review page.

GET /api/rules            -> list of available packs
GET /api/rules/{pack}     -> header, known gaps and every rule of one pack
"""
import re
from pathlib import Path

import yaml
from fastapi import APIRouter, HTTPException

PACKS_DIR = Path(__file__).resolve().parents[2] / "rules" / "packs"
_NAME = re.compile(r"^[a-z0-9_]{1,50}$")

router = APIRouter(prefix="/api/rules", tags=["rules"])


def _load(pack: str) -> dict:
    if not _NAME.match(pack):
        raise HTTPException(status_code=400, detail="bad pack name")
    path = PACKS_DIR / f"{pack}.yaml"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="rule pack not found")
    with path.open(encoding="utf-8") as f:
        return yaml.safe_load(f)


@router.get("")
def list_packs() -> list[dict]:
    out = []
    for path in sorted(PACKS_DIR.glob("*.yaml")):
        data = _load(path.stem)
        out.append({
            "pack": data.get("pack", path.stem),
            "version": data.get("version"),
            "source_doc": data.get("source_doc"),
            "amended_to": data.get("amended_to"),
            "rule_count": len(data.get("rules", [])),
        })
    return out


@router.get("/{pack}")
def get_pack(pack: str) -> dict:
    data = _load(pack)
    rules = data.get("rules", [])
    for r in rules:
        r["needs_check"] = bool(r.get("needs_check"))
        r["assumed"] = bool(r.get("assumed"))
    return {
        "pack": data.get("pack", pack),
        "version": data.get("version"),
        "source_doc": data.get("source_doc"),
        "amended_to": data.get("amended_to"),
        "authority": data.get("authority"),
        "disclaimer": data.get("disclaimer"),
        "known_gaps": data.get("known_gaps", []),
        "summary": {
            "total": len(rules),
            "needs_check": sum(r["needs_check"] for r in rules),
            "assumed": sum(r["assumed"] for r in rules),
            "categories": sorted({r.get("category", "other") for r in rules}),
        },
        "rules": rules,
    }
