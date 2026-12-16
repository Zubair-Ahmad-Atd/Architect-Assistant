"""Drawing primitives shared by the SVG and the PDF (Phase 9, step 3).

Everything on a sheet is first drawn as a list of simple shapes in MILLIMETRES ON PAPER
(origin bottom-left, y up, like PDF). plan_svg.py writes that list as SVG; pdf.py writes the
very same list into the PDF. So the screen preview and the printed sheet cannot disagree, and
the scale is set in one place:

    paper_mm = feet * 304.8 / scale        at 1:100, 1 ft = 3.048 mm, 10 ft = 30.48 mm

Feet-and-inches labels and dimension chains are here too. A chain rounds each wall POSITION
to the nearest inch (not each length), so the lengths written along a chain always add up
exactly to the overall length written below it.
"""
from __future__ import annotations

from dataclasses import dataclass, field

MM_PER_FT = 304.8


@dataclass
class Line:
    x1: float
    y1: float
    x2: float
    y2: float
    width: float = 0.18          # mm
    dash: tuple | None = None    # mm on, mm off
    color: str = "#000000"


@dataclass
class Rect:
    x: float
    y: float
    w: float
    h: float
    fill: str | None = None
    stroke: str | None = "#000000"
    width: float = 0.18
    dash: tuple | None = None


@dataclass
class Poly:
    points: list[tuple[float, float]]
    fill: str | None = None
    stroke: str | None = "#000000"
    width: float = 0.18
    closed: bool = True
    dash: tuple | None = None


@dataclass
class Arc:
    cx: float
    cy: float
    r: float
    start: float                 # degrees, anticlockwise from +x
    extent: float
    width: float = 0.13
    dash: tuple | None = None
    color: str = "#000000"


@dataclass
class Circle:
    cx: float
    cy: float
    r: float
    fill: str | None = None
    stroke: str | None = "#000000"
    width: float = 0.18


@dataclass
class Text:
    x: float
    y: float
    text: str
    size: float = 2.5            # mm (cap height-ish; 2.5 mm is about 7 pt)
    anchor: str = "middle"       # start | middle | end
    rotate: float = 0.0          # degrees anticlockwise
    bold: bool = False
    color: str = "#000000"


Shape = Line | Rect | Poly | Arc | Circle | Text


@dataclass
class Sheet:
    width: float                 # mm
    height: float
    shapes: list = field(default_factory=list)

    def add(self, *shapes) -> None:
        self.shapes.extend(shapes)


class Frame:
    """Feet on the plot -> mm on the paper, for one drawing placed on a sheet."""

    def __init__(self, x0_ft: float, y0_ft: float, ox_mm: float, oy_mm: float, scale: float = 100):
        self.x0, self.y0, self.ox, self.oy, self.scale = x0_ft, y0_ft, ox_mm, oy_mm, scale

    @property
    def mm_per_ft(self) -> float:
        return MM_PER_FT / self.scale

    def x(self, ft: float) -> float:
        return self.ox + (ft - self.x0) * self.mm_per_ft

    def y(self, ft: float) -> float:
        return self.oy + (ft - self.y0) * self.mm_per_ft

    def p(self, x_ft: float, y_ft: float) -> tuple[float, float]:
        return self.x(x_ft), self.y(y_ft)

    def len(self, ft: float) -> float:
        return ft * self.mm_per_ft


# --------------------------------------------------------------------------- feet and inches
def inches(ft: float) -> int:
    return int(round(ft * 12))


def fmt_in(total_in: int) -> str:
    """121 -> 10'-1". Negative never happens on a drawing."""
    f, i = divmod(abs(int(total_in)), 12)
    return f"{f}'-{i}\""


def fmt_ft(ft: float) -> str:
    return fmt_in(inches(ft))


def parse_ft_in(s: str) -> int:
    """10'-1" -> 121 (inches). Used by the tests to add up a chain from its labels."""
    s = s.strip().replace("′", "'").replace("″", '"')
    f, rest = s.split("'")
    i = rest.strip("-\" ")
    return int(f) * 12 + (int(i) if i else 0)


def chain(positions_ft: list[float]) -> list[tuple[float, float, str]]:
    """Dimension chain through these positions: [(from_ft, to_ft, label)]. Labels come from
    positions rounded to the inch, so they always add up to the overall label."""
    ps = sorted(set(round(p, 4) for p in positions_ft))
    out = []
    for a, b in zip(ps, ps[1:]):
        if b - a < 1e-3:
            continue
        out.append((a, b, fmt_in(inches(b) - inches(a))))
    return out
