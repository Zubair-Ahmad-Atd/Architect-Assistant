// Surroundings around the plot (road, nala, building, school, mosque, park, hospital, shops,
// empty plot), drawn as rectangles with a real size, a turn and a place. Feet, y UP, like
// geometry.ts. The server keeps them in site.features (api/app/site/models.py, Feature).
//
// Each one also tags the side of the plot it faces (road width, gap to their wall, their
// height), so the side scores and every later step keep working from site.edges as before.

import { bearing, compass, dist, nearestOnSegment, outwardNormal, sideLengths, signedArea, type Pt } from "./geometry";
import { edgeWithTag, type Edge, type Tag } from "./site";

export const FEATURE_KINDS = [
  "road", "nala", "building", "school", "mosque", "park", "hospital", "market", "open_plot",
] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

export type Feature = {
  id: string;                 // editor only, not sent
  kind: FeatureKind;
  x_ft: number;               // centre
  y_ft: number;
  length_ft: number;          // along angle_deg
  width_ft: number;           // across
  angle_deg: number;          // anticlockwise from +x (feet frame)
  name?: string;
  height_ft?: number;
};

export type FeatureInfo = {
  label: string;
  short: string;              // printed on the canvas
  tag: Tag;                   // what the side it faces becomes
  fill: string;
  stroke: string;
  ink: string;                // text colour on the symbol
  length: number;             // default size, ft (roads and nalas take the side's length)
  width: number;
  runsAlong: boolean;         // road and nala run the whole side
  height?: number;            // default height, ft (only for built things)
};

export const FEATURE_INFO: Record<FeatureKind, FeatureInfo> = {
  road:      { label: "Road", short: "ROAD", tag: "road", fill: "#62666e", stroke: "#2f3237", ink: "#ffffff", length: 0, width: 30, runsAlong: true },
  nala:      { label: "Nala (drain)", short: "NALA", tag: "nala", fill: "#cfe6f7", stroke: "#2a6fc0", ink: "#1d4f8c", length: 0, width: 12, runsAlong: true },
  building:  { label: "Building / house", short: "BUILDING", tag: "building", fill: "#f1e4d2", stroke: "#7a5530", ink: "#5a3d20", length: 40, width: 60, runsAlong: false, height: 22 },
  school:    { label: "School", short: "SCHOOL", tag: "school", fill: "#ece3f7", stroke: "#5e3a91", ink: "#4a2c75", length: 100, width: 70, runsAlong: false, height: 30 },
  mosque:    { label: "Mosque", short: "MOSQUE", tag: "mosque", fill: "#dcf1ee", stroke: "#0c6660", ink: "#0a524d", length: 60, width: 60, runsAlong: false, height: 30 },
  park:      { label: "Park", short: "PARK", tag: "park", fill: "#dcefd6", stroke: "#2f7a3e", ink: "#245f30", length: 120, width: 80, runsAlong: false },
  hospital:  { label: "Hospital / clinic", short: "HOSPITAL", tag: "building", fill: "#fde8e7", stroke: "#b3261e", ink: "#8c1d17", length: 100, width: 80, runsAlong: false, height: 40 },
  market:    { label: "Shops / market", short: "SHOPS", tag: "building", fill: "#fff0d4", stroke: "#a86a12", ink: "#7c4e0c", length: 80, width: 40, runsAlong: false, height: 20 },
  open_plot: { label: "Empty plot", short: "EMPTY PLOT", tag: "open", fill: "#f5f3ee", stroke: "#8f8a80", ink: "#6b665d", length: 40, width: 60, runsAlong: false },
};

export const isFeatureKind = (k: string): k is FeatureKind => (FEATURE_KINDS as readonly string[]).includes(k);
export const hasHeight = (k: FeatureKind) => FEATURE_INFO[k].height !== undefined;

/** A side counts as "facing" something only when it is this close. */
export const FACE_LIMIT_FT = 100;
/** While dragging, closer than this to a wall snaps it onto the wall. */
export const MAGNET_FT = 1;

const RAD = Math.PI / 180;
const round = (v: number, step = 0.5) => Math.round(v / step) * step;
const r2 = (v: number) => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ shape of one feature
export function featureCorners(f: Pick<Feature, "x_ft" | "y_ft" | "length_ft" | "width_ft" | "angle_deg">): Pt[] {
  const u = { x: Math.cos(f.angle_deg * RAD), y: Math.sin(f.angle_deg * RAD) };
  const v = { x: -u.y, y: u.x };
  const hl = f.length_ft / 2, hw = f.width_ft / 2;
  const c = { x: f.x_ft, y: f.y_ft };
  return [
    { x: c.x - u.x * hl - v.x * hw, y: c.y - u.y * hl - v.y * hw },
    { x: c.x + u.x * hl - v.x * hw, y: c.y + u.y * hl - v.y * hw },
    { x: c.x + u.x * hl + v.x * hw, y: c.y + u.y * hl + v.y * hw },
    { x: c.x - u.x * hl + v.x * hw, y: c.y - u.y * hl + v.y * hw },
  ];
}

/** Keep the turn between -90 and 90 so the writing on it is never upside down. */
export function tidyAngle(a: number): number {
  let x = ((a % 360) + 360) % 360;          // 0..360
  if (x > 180) x -= 360;                    // -180..180
  if (x > 90) x -= 180;
  if (x <= -90) x += 180;
  return r2(x);
}

/** Direction of side i in degrees (anticlockwise from +x), made tidy. */
export function sideAngle(plot: Pt[], i: number): number {
  const a = plot[i], b = plot[(i + 1) % plot.length];
  return tidyAngle(Math.atan2(b.y - a.y, b.x - a.x) / RAD);
}

// ------------------------------------------------------------------ distance to the plot
export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function cross(o: Pt, a: Pt, b: Pt) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Nearest points of two segments (ab on the plot, cd on the feature). */
function segGap(a: Pt, b: Pt, c: Pt, d: Pt): { d: number; from: Pt; to: Pt } {
  if (segmentsCross(a, b, c, d)) return { d: 0, from: a, to: a };
  const opts = [
    { from: nearestOnSegment(c, a, b).at, to: c },
    { from: nearestOnSegment(d, a, b).at, to: d },
    { from: a, to: nearestOnSegment(a, c, d).at },
    { from: b, to: nearestOnSegment(b, c, d).at },
  ];
  let best = opts[0], bd = dist(best.from, best.to);
  for (const o of opts.slice(1)) {
    const od = dist(o.from, o.to);
    if (od < bd) { best = o; bd = od; }
  }
  return { d: bd, ...best };
}

export type Gap = {
  side: number;               // the plot side it is nearest to (and faces)
  gap: number;                // clear distance from that wall, ft (0 when touching or overlapping)
  from: Pt;                   // on the plot wall
  to: Pt;                     // on the feature
  state: "outside" | "touching" | "overlap" | "inside";
};

/** How far a shape (feature corners, or one point for a tree or pole) is from the plot. */
export function gapToPlot(shape: Pt[], plot: Pt[]): Gap | null {
  if (plot.length < 3 || shape.length < 1) return null;
  const n = plot.length, m = shape.length;
  const centre = { x: shape.reduce((s, p) => s + p.x, 0) / m, y: shape.reduce((s, p) => s + p.y, 0) / m };
  const cand: { side: number; d: number; from: Pt; to: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a = plot[i], b = plot[(i + 1) % n];
    let best: { d: number; from: Pt; to: Pt } | null = null;
    for (let j = 0; j < m; j++) {
      const g = segGap(a, b, shape[j], shape[(j + 1) % m]);
      if (!best || g.d < best.d) best = g;
    }
    cand.push({ side: i, ...best! });
  }
  const min = Math.min(...cand.map((c) => c.d));
  // Several sides can be equally near (at a corner, or a road that touches two sides):
  // take the one whose outside the shape's centre lies furthest towards.
  const near = cand.filter((c) => c.d <= min + 0.25);
  let pick = near[0], score = -Infinity;
  for (const c of near) {
    const nrm = outwardNormal(plot, c.side);
    const a = plot[c.side];
    const s = (centre.x - a.x) * nrm.x + (centre.y - a.y) * nrm.y;
    if (s > score) { score = s; pick = c; }
  }

  // Touching along an edge is not overlapping: test a copy shrunk a hair towards its centre.
  const inner = shape.length >= 3 ? shrink(shape, centre, 0.05) : shape;
  const cornersIn = inner.filter((p) => pointInPoly(p, plot)).length;
  const plotIn = inner.length >= 3 ? plot.filter((p) => pointInPoly(p, inner)).length : 0;
  let state: Gap["state"];
  if (shape.length === 1) state = cornersIn ? "inside" : min < 0.01 ? "touching" : "outside";
  else if (cornersIn === m) state = "inside";
  else if (cornersIn > 0 || plotIn > 0 || (min < 0.01 && crossesPlot(inner, plot))) state = "overlap";
  else state = min < 0.01 ? "touching" : "outside";
  return { side: pick.side, gap: state === "overlap" ? 0 : r2(pick.d), from: pick.from, to: pick.to, state };
}

function shrink(shape: Pt[], c: Pt, by: number): Pt[] {
  return shape.map((p) => {
    const d = dist(p, c) || 1;
    return { x: p.x + ((c.x - p.x) / d) * by, y: p.y + ((c.y - p.y) / d) * by };
  });
}

/** Do two convex shapes overlap (more than just touching)? Separating-axis test. */
export function shapesOverlap(a: Pt[], b: Pt[], tol = 0.05): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const ax = { x: q.y - p.y, y: p.x - q.x };
      const l = Math.hypot(ax.x, ax.y) || 1;
      const proj = (s: Pt[]) => s.map((v) => (v.x * ax.x + v.y * ax.y) / l);
      const pa = proj(a), pb = proj(b);
      if (Math.max(...pa) <= Math.min(...pb) + tol || Math.max(...pb) <= Math.min(...pa) + tol) return false;
    }
  }
  return true;
}

function crossesPlot(shape: Pt[], plot: Pt[]) {
  for (let i = 0; i < plot.length; i++)
    for (let j = 0; j < shape.length; j++)
      if (segmentsCross(plot[i], plot[(i + 1) % plot.length], shape[j], shape[(j + 1) % shape.length])) return true;
  return false;
}

/** How far the shape reaches behind side i's wall line (into the plot), ft. */
function depthBehind(shape: Pt[], plot: Pt[], i: number): number {
  const n = outwardNormal(plot, i), a = plot[i];
  return Math.max(0, ...shape.map((p) => -((p.x - a.x) * n.x + (p.y - a.y) * n.y)));
}

const moved = <T extends { x_ft: number; y_ft: number }>(f: T, dx: number, dy: number): T =>
  ({ ...f, x_ft: r2(f.x_ft + dx), y_ft: r2(f.y_ft + dy) });

/** Move the feature straight towards or away from its wall so the clear gap is `target` ft. */
export function setGap(f: Feature, plot: Pt[], target: number): Feature {
  target = Math.max(0, target);
  let g = gapToPlot(featureCorners(f), plot);
  if (!g) return f;
  let out = f;
  if (g.state === "overlap" || g.state === "inside") {
    const n = outwardNormal(plot, g.side);
    const push = depthBehind(featureCorners(out), plot, g.side) + target;
    out = moved(out, n.x * push, n.y * push);
    return out;
  }
  for (let k = 0; k < 4; k++) {
    g = gapToPlot(featureCorners(out), plot)!;
    const delta = target - g.gap;
    if (Math.abs(delta) < 0.01) break;
    let dx = g.to.x - g.from.x, dy = g.to.y - g.from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) { const n = outwardNormal(plot, g.side); dx = n.x; dy = n.y; } else { dx /= len; dy /= len; }
    out = moved(out, dx * delta, dy * delta);
  }
  return out;
}

/** Turn the feature to run along side i, keeping its gap. */
export function alignToSide(f: Feature, plot: Pt[], i: number): Feature {
  const before = gapToPlot(featureCorners(f), plot);
  const turned = { ...f, angle_deg: sideAngle(plot, i) };
  return before && before.state !== "overlap" && before.state !== "inside" ? setGap(turned, plot, before.gap) : setGap(turned, plot, 0);
}

let seq = 0;
export const newId = (p = "f") => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** A new feature dropped at `at`: lined up with the nearest wall. Dropped on or near the plot
 *  it sits right against that wall; dropped further out it stays where it was dropped. */
export function placeFeature(kind: FeatureKind, at: Pt, plot: Pt[], side: number, others: Feature[] = []): Feature {
  const info = FEATURE_INFO[kind];
  const a = plot[side], b = plot[(side + 1) % plot.length];
  const lens = sideLengths(plot);
  const n = outwardNormal(plot, side);
  const on = nearestOnSegment(at, a, b);
  const length = info.runsAlong ? round(lens[side] + 40) : info.length;
  const width = info.width;
  const angle = sideAngle(plot, side);
  const away = (at.x - on.at.x) * n.x + (at.y - on.at.y) * n.y;      // + outside the side
  const base = info.runsAlong ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : on.at;
  let f: Feature = {
    id: newId(), kind, length_ft: length, width_ft: width, angle_deg: angle,
    x_ft: r2(base.x + n.x * width / 2), y_ft: r2(base.y + n.y * width / 2),
    ...(info.height !== undefined ? { height_ft: info.height } : {}),
  };
  if (away > width / 2 + 5 && !pointInPoly(at, plot)) {
    f = { ...f, x_ft: round(at.x), y_ft: round(at.y) };
    const g = gapToPlot(featureCorners(f), plot);
    if (g && (g.state === "overlap" || g.state === "inside")) f = setGap(f, plot, 0);
  } else {
    f = stackOutside(setGap(f, plot, 0), plot, others);
  }
  return f;
}

/** Placed against a wall where something already stands (say a park on the road side): move it
 *  out past what is there, so the two sit one behind the other instead of on top. */
export function stackOutside(f: Feature, plot: Pt[], others: Feature[]): Feature {
  const g = gapToPlot(featureCorners(f), plot);
  if (!g) return f;
  const n = outwardNormal(plot, g.side), a = plot[g.side];
  const along = (pts: Pt[]) => pts.map((p) => (p.x - a.x) * n.x + (p.y - a.y) * n.y);
  const same = others.filter((o) => gapToPlot(featureCorners(o), plot)?.side === g.side);
  let out = f;
  for (let k = 0; k < 20; k++) {
    const mine = featureCorners(out);
    const hit = same.find((o) => shapesOverlap(mine, featureCorners(o)));
    if (!hit) break;
    const push = Math.max(...along(featureCorners(hit))) - Math.min(...along(mine));
    out = moved(out, n.x * push, n.y * push);
  }
  return out;
}

/** Snap onto the wall when it is dragged within MAGNET_FT of it. */
export function magnet(f: Feature, plot: Pt[]): Feature {
  const g = gapToPlot(featureCorners(f), plot);
  if (g && g.state === "outside" && g.gap < MAGNET_FT) return setGap(f, plot, 0);
  return f;
}

// ------------------------------------------------------------------ readings
export type Reading = {
  gap: Gap | null;
  faces: string | null;       // compass direction of the side it faces, e.g. "N"
  direction: string | null;   // where it is, seen from the plot's centre
  area_sqft: number;
};

export function plotCentre(plot: Pt[]): Pt {
  const a = signedArea(plot);
  if (Math.abs(a) < 1e-9) return plot[0] ?? { x: 0, y: 0 };
  let cx = 0, cy = 0;
  for (let i = 0; i < plot.length; i++) {
    const p = plot[i], q = plot[(i + 1) % plot.length];
    const k = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * k; cy += (p.y + q.y) * k;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function readFeature(f: Feature, plot: Pt[], northDeg: number): Reading {
  const gap = plot.length >= 3 ? gapToPlot(featureCorners(f), plot) : null;
  const c = plot.length >= 3 ? plotCentre(plot) : null;
  return {
    gap,
    faces: gap ? compass(bearing(outwardNormal(plot, gap.side), northDeg)) : null,
    direction: c && (f.x_ft !== c.x || f.y_ft !== c.y)
      ? compass(bearing({ x: f.x_ft - c.x, y: f.y_ft - c.y }, northDeg)) : null,
    area_sqft: f.length_ft * f.width_ft,
  };
}

export function readPoint(p: Pt, plot: Pt[]): Gap | null {
  return plot.length >= 3 ? gapToPlot([p], plot) : null;
}

/** Move a point (tree or pole) straight towards or away from its nearest wall so it is `target` ft
 *  from it, on the same side of the wall as now. */
export function setPointGap(p: Pt, plot: Pt[], target: number): Pt {
  const g = readPoint(p, plot);
  if (!g) return p;
  const n = outwardNormal(plot, g.side);
  const sign = g.state === "inside" ? -1 : 1;
  const base = g.from;
  // keep sliding along the wall where it is; only the distance changes
  return { x: r2(base.x + n.x * sign * Math.max(0, target)), y: r2(base.y + n.y * sign * Math.max(0, target)) };
}

// ------------------------------------------------------------------ sides they face
type Facing = { f: Feature; gap: number };

/** For each side, the nearest feature that faces it (within FACE_LIMIT_FT). */
export function facingBySide(features: Feature[], plot: Pt[]): (Facing | null)[] {
  const out: (Facing | null)[] = plot.map(() => null);
  if (plot.length < 3) return out;
  for (const f of features) {
    const g = gapToPlot(featureCorners(f), plot);
    if (!g || g.state === "inside" || g.gap > FACE_LIMIT_FT) continue;
    const cur = out[g.side];
    // a road beats anything else on the same side (it decides access); otherwise nearest wins
    const better = !cur
      || (f.kind === "road" && cur.f.kind !== "road")
      || ((f.kind === "road") === (cur.f.kind === "road") && g.gap < cur.gap);
    if (better) out[g.side] = { f, gap: g.gap };
  }
  return out;
}

/** What a side looks like when this feature is in front of it. */
export function edgeFromFeature(e: Edge, f: Feature, gap: number): Edge {
  const info = FEATURE_INFO[f.kind];
  const next = edgeWithTag(e, info.tag);
  if (info.tag === "road") {
    next.road_width_ft = Math.min(300, Math.max(5, round(f.width_ft)));
    delete next.gap_ft;
    delete next.neighbour_height_ft;
  } else if (info.tag !== "open") {
    next.gap_ft = Math.min(500, Math.max(0, round(gap)));
    if (f.height_ft !== undefined) next.neighbour_height_ft = Math.min(500, Math.max(0, f.height_ft));
    else delete next.neighbour_height_ft;
  } else {
    delete next.gap_ft;
    delete next.neighbour_height_ft;
  }
  return next;
}

/** Bring the side tags in line with the features. A side that a feature used to set, and that
 *  no feature faces any more, goes back to "open". Sides no feature touches are left alone. */
export function syncEdges(edges: Edge[], plot: Pt[], before: Feature[], after: Feature[]): Edge[] {
  const was = facingBySide(before, plot);
  const now = facingBySide(after, plot);
  let out = edges.map((e, i) => {
    const f = now[i];
    if (f) return edgeFromFeature(e, f.f, f.gap);
    const old = was[i];
    if (old && e.tag === FEATURE_INFO[old.f.kind].tag && e.tag !== "open") {
      const reset = edgeWithTag(e, "open");
      delete reset.gap_ft; delete reset.neighbour_height_ft;
      return reset;
    }
    return e;
  });
  // the first road becomes the front unless a front is already set
  if (!out.some((e) => e.is_front)) {
    const r = out.findIndex((e) => e.tag === "road");
    if (r >= 0) out = out.map((e, j) => (j === r ? { ...e, is_front: true } : e));
  }
  return out;
}
