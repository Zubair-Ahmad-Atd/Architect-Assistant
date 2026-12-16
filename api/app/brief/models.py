"""The needs brief (Phase 6, steps 2, 5 and 6).

One JSON document holds everything the Needs, Floors and Budget-and-style steps collect.
It is saved in projects.brief together with the room list worked out from it.

- Brief       what the form edits and saves. Every field is checked here; floors are also
              checked against the city rules (app/brief/floors.py) before saving.
- BriefDraft  what a reader (text or LLM) gets out of typed words. Everything is optional;
              missing values become questions (app/brief/complete.py). A draft can never hold
              anything else: extra keys are an error (extra="forbid").
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

MAX_FLOORS = 4                      # the app plans up to 4 floors (ground + 3); rules may allow fewer

Use = Literal["family", "parents", "rental"]
Extra = Literal["drawing", "dining", "tv_lounge", "prayer", "study", "servant", "store", "laundry", "guest"]
StyleName = Literal["modern", "traditional", "mixed"]
Material = Literal["brick", "concrete", "glass", "wood", "stone", "marble", "tiles", "plaster", "metal"]
Colour = Literal["white", "cream", "beige", "grey", "black", "brown", "terracotta", "red", "blue",
                 "green", "yellow"]

USES: dict[str, str] = {
    "family": "Family floor",
    "parents": "Parents' floor",
    "rental": "Rental portion",
}
EXTRAS: dict[str, str] = {
    "drawing": "Drawing room (with guest WC)",
    "dining": "Dining room",
    "tv_lounge": "TV lounge",
    "prayer": "Prayer room",
    "study": "Study / office",
    "servant": "Servant room (with WC)",
    "store": "Store",
    "laundry": "Laundry",
    "guest": "Guest bedroom (with bath)",
}
MATERIALS = list(Material.__args__)          # type: ignore[attr-defined]
COLOURS = list(Colour.__args__)              # type: ignore[attr-defined]
FLOOR_NAMES = ["Ground floor", "First floor", "Second floor", "Third floor"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


def _unique(values: list) -> list:
    out: list = []
    for v in values:
        if v not in out:
            out.append(v)
    return out


# --------------------------------------------------------------------------- saved brief
class Household(Strict):
    members: Optional[int] = Field(default=None, ge=1, le=30)
    elderly: bool = False            # adds a ground-floor bedroom + bath, a ramp, room for a lift
    disabled: bool = False           # same, with a wider accessible bath
    cars: Optional[int] = Field(default=None, ge=0, le=6)
    floor_later: bool = False        # one more floor will be built later (must also be allowed)


class FloorNeed(Strict):
    level: int = Field(ge=0, le=MAX_FLOORS - 1)
    use: Use = "family"
    bedrooms: int = Field(default=2, ge=0, le=8)
    extras: list[Extra] = Field(default_factory=list, max_length=len(EXTRAS))

    @field_validator("extras")
    @classmethod
    def _one_each(cls, v):
        return _unique(v)


class StyleChoice(Strict):
    style: Optional[StyleName] = None
    materials: list[Material] = Field(default_factory=list, max_length=len(MATERIALS))
    colours: list[Colour] = Field(default_factory=list, max_length=len(COLOURS))
    photo_file_id: Optional[str] = Field(default=None, max_length=100)
    tags_from_photo: bool = False    # the tags were filled from the photo ...
    tags_confirmed: bool = False     # ... and the user said they are right

    @field_validator("materials", "colours")
    @classmethod
    def _one_each(cls, v):
        return _unique(v)

    @property
    def needs_confirm(self) -> bool:
        """Tags read from the photo must be confirmed before saving (checked by the save route,
        so the room preview still works while the user is looking at them)."""
        return self.tags_from_photo and not self.tags_confirmed


class Brief(Strict):
    household: Household = Field(default_factory=Household)
    floors: list[FloorNeed] = Field(min_length=1, max_length=MAX_FLOORS)
    # Saved now; Phase 8 ranks plan options by it, Phase 14 checks the cost estimate against it.
    budget_pkr: Optional[int] = Field(default=None, ge=100_000, le=100_000_000_000)
    style: StyleChoice = Field(default_factory=StyleChoice)
    text: Optional[str] = Field(default=None, max_length=4000)      # what the user typed, if any

    @model_validator(mode="after")
    def levels(self):
        lv = [f.level for f in self.floors]
        if lv != list(range(len(lv))):
            raise PydanticCustomError("floors", "Floors must be listed from the ground floor up, with no gaps.")
        return self


# --------------------------------------------------------------------------- reader output
class DraftFloor(Strict):
    level: int = Field(ge=0, le=20)                  # up to 20 so "6 floors" can be seen and refused
    use: Optional[Use] = None
    bedrooms: Optional[int] = Field(default=None, ge=0, le=20)
    extras: list[Extra] = Field(default_factory=list, max_length=len(EXTRAS))


class BriefDraft(Strict):
    """Only these fields can come out of typed text or the LLM. Nothing about rules, setbacks,
    the plot or the envelope exists here, so a brief cannot change them."""
    members: Optional[int] = Field(default=None, ge=1, le=30)
    elderly: Optional[bool] = None
    disabled: Optional[bool] = None
    cars: Optional[int] = Field(default=None, ge=0, le=20)
    floor_later: Optional[bool] = None
    floor_count: Optional[int] = Field(default=None, ge=1, le=20)
    total_bedrooms: Optional[int] = Field(default=None, ge=0, le=30)
    floors: list[DraftFloor] = Field(default_factory=list, max_length=20)
    extras: list[Extra] = Field(default_factory=list, max_length=len(EXTRAS))      # house-wide wishes
    no_extras: list[Extra] = Field(default_factory=list, max_length=len(EXTRAS))   # "no drawing room"
    budget_pkr: Optional[int] = Field(default=None, ge=0, le=10**12)
    style: Optional[StyleName] = None
    materials: list[Material] = Field(default_factory=list, max_length=len(MATERIALS))
    colours: list[Colour] = Field(default_factory=list, max_length=len(COLOURS))


class ReadIn(Strict):
    text: str = Field(min_length=1, max_length=4000)
    base: Optional[Brief] = None      # the form as it is now; text only changes what it mentions


class StyleReadIn(Strict):
    file_id: str = Field(min_length=1, max_length=100)


class StyleTags(Strict):
    """Only these can come out of a style photo."""
    style: Optional[StyleName] = None
    materials: list[Material] = Field(default_factory=list, max_length=len(MATERIALS))
    colours: list[Colour] = Field(default_factory=list, max_length=len(COLOURS))
