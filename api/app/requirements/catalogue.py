"""The use catalogue: 15 building uses (plus "something else"), each with its usual spaces and
machines. Read from catalogue.json (written by make_catalogue.py). Values are ASSUMED typical
starting values; see the note inside the file."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

CATALOGUE_FILE = Path(__file__).with_name("catalogue.json")


@lru_cache
def catalogue() -> dict:
    return json.loads(CATALOGUE_FILE.read_text(encoding="utf-8"))


def use_keys() -> set[str]:
    return {u["key"] for u in catalogue()["uses"]}


def use_of(key: str) -> dict:
    for u in catalogue()["uses"]:
        if u["key"] == key:
            return u
    return catalogue()["uses"][-1]          # "other"
