// Plot geometry for the editor. Mirrors api/app/geometry/plot.py so the area and warnings
// show up instantly while drawing; the server checks everything again on save.
// Units: feet. x to the right, y UP (the canvas flips y when it draws).

export type Pt = { x: number; y: number };

export const MAX_CORNERS = 50;
export const MIN_SIDE_FT = 1;
export const MAX_SIDE_FT = 1000;
export const CLOSE_TOL_FT = 0.1;
export const SNAP_FT = 0.5;
export const SQFT_PER_SQYD = 9;

export const snap = (v: number, step = SNAP_FT) => Math.round(v / step) * step;
export const snapPt = (p: Pt, step = SNAP_FT): Pt => ({ x: snap(p.x, step), y: snap(p.y, step) });
export const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Positive when the corners go anticlockwise. */
export function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export const areaSqft = (pts: Pt[]) => Math.abs(signedArea(pts));
export const sideLengths = (pts: Pt[]) => pts.map((p, i) => dist(p, pts[(i + 1) % pts.length]));

/** Inside angle at each corner, in degrees (90 for a rectangle, 270 at an L's inner corner). */
export function insideAngles(pts: Pt[]): number[] {
  const cw = signedArea(pts) < 0;
  return pts.map((b, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length];
    const c = pts[(i + 1) % pts.length];
    const aIn = Math.atan2(a.y - b.y, a.x - b.x);
    const aOut = Math.atan2(c.y - b.y, c.x - b.x);
    let turn = (((aIn - aOut) * 180) / Math.PI) % 360;
    if (turn < 0) turn += 360;
    return cw ? 360 - turn : turn;
  });
}

/** Unit vector pointing out of the plot from side i. */
export function outwardNormal(pts: Pt[], i: number): Pt {
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  const len = dist(a, b) || 1;
  const n = { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
  return signedArea(pts) < 0 ? { x: -n.x, y: -n.y } : n;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Compass bearing (0 = N, clockwise) of a direction, when north points northDeg clockwise from up. */
export function bearing(dir: Pt, northDeg: number): number {
  const fromUp = (Math.atan2(dir.x, dir.y) * 180) / Math.PI;
  return (((fromUp - northDeg) % 360) + 360) % 360;
}
export const compass = (b: number) => COMPASS[Math.floor((((b % 360) + 360) % 360 + 22.5) / 45) % 8];

export const rect = (w: number, d: number): Pt[] => [
  { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d },
];

/** w x d with a cw x cd piece missing at the back right. */
export const lShape = (w: number, d: number, cw: number, cd: number): Pt[] => [
  { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d - cd }, { x: w - cw, y: d - cd }, { x: w - cw, y: d }, { x: 0, y: d },
];

export type Walk = { pts: Pt[]; gap: number; angleSum: number; angleNeed: number };

/** Walk round the plot like the server: start at (0,0) heading right; anglesAtCorner[i] is the
 *  inside angle at corner i (where side i starts). */
export function walkSides(lengths: number[], anglesAtCorner: number[]): Walk {
  const n = lengths.length;
  const pts: Pt[] = [{ x: 0, y: 0 }];
  let heading = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < n; i++) {
    x += lengths[i] * Math.cos((heading * Math.PI) / 180);
    y += lengths[i] * Math.sin((heading * Math.PI) / 180);
    heading += 180 - (anglesAtCorner[(i + 1) % n] ?? 0);
    pts.push({ x, y });
  }
  const end = pts.pop()!;
  return {
    pts,
    gap: Math.hypot(end.x, end.y),
    angleSum: anglesAtCorner.reduce((s, a) => s + a, 0),
    angleNeed: (n - 2) * 180,
  };
}

function orient(a: Pt, b: Pt, c: Pt) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function onSeg(a: Pt, b: Pt, p: Pt, e: number) {
  return Math.min(a.x, b.x) - e <= p.x && p.x <= Math.max(a.x, b.x) + e &&
    Math.min(a.y, b.y) - e <= p.y && p.y <= Math.max(a.y, b.y) + e;
}
export function segmentsTouch(p1: Pt, p2: Pt, p3: Pt, p4: Pt) {
  const e = 1e-6;
  const d1 = orient(p3, p4, p1), d2 = orient(p3, p4, p2), d3 = orient(p1, p2, p3), d4 = orient(p1, p2, p4);
  if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) return true;
  return (Math.abs(d1) <= e && onSeg(p3, p4, p1, e)) || (Math.abs(d2) <= e && onSeg(p3, p4, p2, e)) ||
    (Math.abs(d3) <= e && onSeg(p1, p2, p3, e)) || (Math.abs(d4) <= e && onSeg(p1, p2, p4, e));
}

/** Same rules as the server. Returns a message for the user, or null when the outline is fine. */
export function problem(pts: Pt[]): string | null {
  const n = pts.length;
  if (n < 3) return "A plot needs at least 3 corners.";
  if (n > MAX_CORNERS) return `A plot can have at most ${MAX_CORNERS} corners (this one has ${n}).`;
  const sides = sideLengths(pts);
  for (let i = 0; i < n; i++) {
    if (sides[i] < MIN_SIDE_FT) return `Side ${i + 1} is ${sides[i].toFixed(2)} ft. Every side must be at least 1 ft.`;
    if (sides[i] > MAX_SIDE_FT) return `Side ${i + 1} is ${sides[i].toFixed(0)} ft. Every side must be at most 1000 ft.`;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsTouch(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]))
        return `Sides ${i + 1} and ${j + 1} cross or touch. The outline must not cross itself.`;
    }
  }
  if (areaSqft(pts) < 1) return "The plot has no area: the corners are all on one line.";
  return null;
}

/** Closest point on segment ab to p, and how far it is. */
export function nearestOnSegment(p: Pt, a: Pt, b: Pt): { at: Pt; d: number; t: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  const at = { x: a.x + t * dx, y: a.y + t * dy };
  return { at, d: dist(p, at), t };
}

/** Index of the side nearest to p. */
export function nearestSide(pts: Pt[], p: Pt): number {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const { d } = nearestOnSegment(p, pts[i], pts[(i + 1) % pts.length]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function bbox(pts: Pt[]) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

export const fmt = (v: number, digits = 1) =>
  v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
