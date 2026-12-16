// Phase 10, step 2: turn the project data into 3D shapes. Plain code, no three.js, no browser,
// so vitest can check every slab, wall gap and stair before anything is drawn.
//
// It reads the SAME data as the 2D plans and the PDF set:
//   projects.plan       rooms, floor heights, stair riser/tread           (Phases 5 and 8)
//   projects.drawing    doors, windows, ramp, columns, grid                (Phase 9)
//   projects.structure  slab thickness, column sizes and levels, tank spot (Phase 7, optional)
//   services            overhead tank gallons, solar kW                    (Phase 4, optional)
//   site                plot corners, north, front side                    (Phase 3, optional)
// so every 2D edit shows in 3D as soon as the new drawing arrives.
//
// Coordinates: plan feet, x to the right, y up the plan (away from the front, like Phases 3-9),
// z up from the ground outside. Every shape is a box: a centre and a size. Only the ramp and the
// solar panels are also tilted or turned; door leaves are drawn open 90 degrees, as in 2D.

import type { Door, Drawing, Win } from "@/lib/phase9/drawing";

// --------------------------------------------------------------------------- assumed sizes
export const PLINTH_FT = 1.5;          // same as Phase 9 (ramp): ground floor above the ground outside
export const DOOR_HEAD_FT = 7;         // top of every door and arch
export const OUTER_T = 0.75;           // 9 in brick (same as the PDF)
export const INNER_T = 0.375;          // 4.5 in partition
export const PARAPET_FT = 3;           // Phase 7 loads: 3 ft roof parapet
export const PARAPET_T = 0.375;
export const MUMTY_FT = 8;             // stair cover room on the roof (clear height)
export const TANK_FT = 4;              // water tank height (taller if the stair cover is small)
export const CU_FT_PER_GAL = 0.16054;  // imperial gallon (Phase 7 uses 10 lb per gallon)
export const PANEL = { w: 3.7, l: 7.5, kw: 0.55, tiltDeg: 20, rowGap: 2.5, edge: 1.5 };
export const DEFAULT_STAIR = { riser_in: 6.5, tread_in: 10, width_ft: 3.5 };
export const DEFAULT_SLAB_IN = 5;      // Phase 7 minimum
export const EYE_FT = 5.5;             // walkthrough eye height above the floor

// --------------------------------------------------------------------------- input
export type Room3 = {
  id: string; type: string; name?: string | null;
  x_ft: number; y_ft: number; width_ft: number; length_ft: number;
};
export type Floor3 = { level: number; floor_height_ft?: number; clear_height_ft?: number; rooms: Room3[] };
export type Plan3 = {
  floors: Floor3[];
  stair?: { width_ft?: number; riser_in?: number; tread_in?: number } | null;
  grid?: { x_ft: number[]; y_ft: number[] } | null;
};
export type Structure3 = {
  slab?: { thick_in: number } | null;
  columns?: { id: string; x_ft: number; y_ft: number; levels: number[]; size?: { b_in: number; h_in: number } }[];
  loads_per_floor?: { over_level: number; point_loads: { kind: string; x_ft: number; y_ft: number }[] }[];
  inputs?: { services?: { overhead_tank_gal?: number; solar_kw?: number } };
} | null;
export type Services3 = { overhead_tank_gal?: number | null; solar_kw?: number | null } | null;
export type Site3 = { corners: number[][]; north_deg?: number; front?: number[];
  edges?: { tag?: string; road_width_ft?: number | null; is_front?: boolean }[] } | null;   // edges: Phase 10B
export type Drawing3 = Pick<Drawing, "doors" | "windows" | "columns" | "ramp">;

export type SceneInput = {
  plan: Plan3; drawing: Drawing3; structure?: Structure3; services?: Services3; site?: Site3;
};

// --------------------------------------------------------------------------- output
export type Kind =
  | "plinth" | "slab" | "floor" | "wall" | "lintel" | "sill" | "door" | "window" | "column"
  | "step" | "landing" | "parapet" | "mumty" | "tank" | "solar" | "ramp";

export type Part = {
  id: string;
  kind: Kind;
  level: number;              // storey it belongs to; roof things use roofLevel
  ref?: string;               // what it comes from: wall key, door id, window id, room id, column id
  c: [number, number, number];  // centre (x, y, z), ft
  s: [number, number, number];  // size along x, y, z before turning, ft
  yaw?: number;               // radians about z
  tiltX?: number;             // radians about x (after yaw)
  tiltY?: number;             // radians about y (after yaw)
  color?: string;
};

export type Opening = {
  id: string; kind: "door" | "main" | "arch" | "window" | "high" | "vent"; level: number;
  axis: "x" | "y"; line: number; a: number; b: number; z0: number; z1: number; wall: string | null;
};

export type StoreyInfo = { level: number; base: number; height: number; wallTop: number; name: string };

export type Scene = {
  parts: Part[];
  openings: Opening[];
  storeys: StoreyInfo[];
  roofLevel: number;
  roofZ: number;
  slabFt: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  ground: number[][];         // plot corners (or the building outline + 10 ft)
  front: [number, number];    // unit vector, out of the front of the plot
  start: { x: number; y: number; level: number; look: [number, number] };
  notes: string[];
};

// --------------------------------------------------------------------------- small helpers
export type Rect = [number, number, number, number];   // x0, y0, x1, y1
const EPS = 1e-6;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const rectOf = (r: Room3): Rect => [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft];
const inRect = (b: Rect, x: number, y: number) => b[0] < x && x < b[2] && b[1] < y && y < b[3];
const inAny = (bs: Rect[], x: number, y: number) => bs.some((b) => inRect(b, x, y));
export const area = (rs: Rect[]) => rs.reduce((s, [x0, y0, x1, y1]) => s + (x1 - x0) * (y1 - y0), 0);

function box(id: string, kind: Kind, level: number, x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number, ref?: string): Part {
  return { id, kind, level, ref, c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], s: [x1 - x0, y1 - y0, z1 - z0] };
}

/** The box of a part before any turn: [x0, y0, z0, x1, y1, z1]. */
export function extent(p: Part): [number, number, number, number, number, number] {
  return [p.c[0] - p.s[0] / 2, p.c[1] - p.s[1] / 2, p.c[2] - p.s[2] / 2,
    p.c[0] + p.s[0] / 2, p.c[1] + p.s[1] / 2, p.c[2] + p.s[2] / 2];
}

/** Union of `include` rectangles minus `holes`, as rectangles that do not overlap. */
export function rectUnion(include: Rect[], holes: Rect[] = []): Rect[] {
  if (!include.length) return [];
  const xs = [...new Set([...include, ...holes].flatMap((b) => [r4(b[0]), r4(b[2])]))].sort((a, b) => a - b);
  const ys = [...new Set([...include, ...holes].flatMap((b) => [r4(b[1]), r4(b[3])]))].sort((a, b) => a - b);
  // runs along x in each row of cells, then rows with the same runs merged upward
  let open = new Map<string, Rect>();
  const out: Rect[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const cy = (ys[j] + ys[j + 1]) / 2;
    const runs: [number, number][] = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2;
      if (inAny(include, cx, cy) && !inAny(holes, cx, cy)) {
        const last = runs[runs.length - 1];
        if (last && Math.abs(last[1] - xs[i]) < EPS) last[1] = xs[i + 1];
        else runs.push([xs[i], xs[i + 1]]);
      }
    }
    const next = new Map<string, Rect>();
    for (const [a, b] of runs) {
      const k = `${a}:${b}`;
      const prev = open.get(k);
      if (prev && Math.abs(prev[3] - ys[j]) < EPS) { prev[3] = ys[j + 1]; next.set(k, prev); open.delete(k); }
      else next.set(k, [a, ys[j], b, ys[j + 1]]);
    }
    for (const r of open.values()) out.push(r);
    open = next;
  }
  for (const r of open.values()) out.push(r);
  return out.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}

/** Edges of a set of rectangles that have nothing on the other side (for parapets), with the
 * side the rectangles are on (inside: +1 toward +x/+y, -1 toward -x/-y).
 * `skip`: no edge where the other side is inside one of these (stair holes, rooms above). */
export type Edge2 = { axis: "x" | "y"; line: number; s: number; e: number; inside: 1 | -1 };
export function outline(rects: Rect[], skip: Rect[] = []): Edge2[] {
  const xs = [...new Set(rects.flatMap((b) => [r4(b[0]), r4(b[2])]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((b) => [r4(b[1]), r4(b[3])]))].sort((a, b) => a - b);
  const filled = (x: number, y: number) => inAny(rects, x, y);
  const segs: Edge2[] = [];
  const d = 0.01;
  for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    if (!filled(cx, cy)) continue;
    const sides: [("x" | "y"), number, number, number, number, number, 1 | -1][] = [
      ["x", xs[i], ys[j], ys[j + 1], xs[i] - d, cy, 1], ["x", xs[i + 1], ys[j], ys[j + 1], xs[i + 1] + d, cy, -1],
      ["y", ys[j], xs[i], xs[i + 1], cx, ys[j] - d, 1], ["y", ys[j + 1], xs[i], xs[i + 1], cx, ys[j + 1] + d, -1],
    ];
    for (const [axis, line, s, e, ox, oy, inside] of sides) {
      if (filled(ox, oy) || inAny(skip, ox, oy)) continue;
      segs.push({ axis, line, s, e, inside });
    }
  }
  segs.sort((p, q) => (p.axis < q.axis ? -1 : p.axis > q.axis ? 1 : p.line - q.line || p.inside - q.inside || p.s - q.s));
  const merged: Edge2[] = [];
  for (const g of segs) {
    const m = merged[merged.length - 1];
    if (m && m.axis === g.axis && Math.abs(m.line - g.line) < EPS && m.inside === g.inside && Math.abs(m.e - g.s) < EPS) m.e = g.e;
    else merged.push({ ...g });
  }
  return merged;
}

/** The solid parts of [s, e] once the openings are cut out (same as the PDF). */
export function cut(s: number, e: number, holes: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[s, e]];
  for (const [a, b] of holes) {
    const next: [number, number][] = [];
    for (const [p, q] of parts) {
      if (b <= p || a >= q) { next.push([p, q]); continue; }
      if (a > p) next.push([p, a]);
      if (b < q) next.push([b, q]);
    }
    parts = next;
  }
  return parts.filter(([p, q]) => q - p > 1e-3);
}

export type WallPiece = { axis: "x" | "y"; line: number; s: number; e: number; outer: boolean };

/** Every wall of a floor once. Same rules as api/app/export/plan_svg.py wall_pieces: inner
 * wall with a room on both sides, outer with a room on one side, none on open porch sides,
 * and a wall between a room and the porch counts as outer. */
export function wallPieces(rooms: Room3[]): WallPiece[] {
  const boxes = rooms.map(rectOf);
  const porch = rooms.filter((r) => r.type === "porch").map(rectOf);
  const solid = rooms.filter((r) => r.type !== "porch").map(rectOf);
  const lines = new Map<string, { axis: "x" | "y"; line: number; ends: number[] }>();
  const add = (axis: "x" | "y", line: number, a: number, b: number) => {
    const k = `${axis}:${r4(line)}`;
    const v = lines.get(k) ?? { axis, line: r4(line), ends: [] };
    v.ends.push(a, b);
    lines.set(k, v);
  };
  for (const [x0, y0, x1, y1] of boxes) {
    add("x", x0, y0, y1); add("x", x1, y0, y1); add("y", y0, x0, x1); add("y", y1, x0, x1);
  }
  const out: WallPiece[] = [];
  for (const { axis, line, ends } of lines.values()) {
    const cuts = [...new Set(ends.map(r4))].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2, d = 0.05;
      const lo: [number, number] = axis === "x" ? [line - d, m] : [m, line - d];
      const hi: [number, number] = axis === "x" ? [line + d, m] : [m, line + d];
      const sLo = inAny(solid, ...lo), sHi = inAny(solid, ...hi);
      const pLo = inAny(porch, ...lo), pHi = inAny(porch, ...hi);
      if (!sLo && !sHi) continue;
      const outer = !(sLo && sHi) || pLo || pHi;
      out.push({ axis, line, s: a, e: b, outer });
    }
  }
  out.sort((p, q) => (p.axis < q.axis ? -1 : p.axis > q.axis ? 1 : p.line - q.line
    || Number(p.outer) - Number(q.outer) || p.s - q.s));
  const merged: WallPiece[] = [];
  for (const w of out) {
    const m = merged[merged.length - 1];
    if (m && m.axis === w.axis && Math.abs(m.line - w.line) < EPS && m.outer === w.outer && Math.abs(m.e - w.s) < EPS) m.e = w.e;
    else merged.push({ ...w });
  }
  return merged;
}

export const wallKey = (level: number, w: { axis: string; line: number; s: number }) =>
  `${level}:${w.axis}:${r4(w.line)}:${r4(w.s)}`;

/** Floor heights: base (top of the floor slab) of each storey, from the plinth up. */
export function storeys(plan: Plan3, slabFt: number): StoreyInfo[] {
  const fl = [...plan.floors].sort((a, b) => a.level - b.level);
  const out: StoreyInfo[] = [];
  let base = PLINTH_FT;
  const g = fl.findIndex((f) => f.level === 0);
  // basement below the plinth
  for (let i = g - 1; i >= 0; i--) base -= fl[i].floor_height_ft ?? 10.5;
  for (const f of fl) {
    const h = f.floor_height_ft ?? 10.5;
    out.push({ level: f.level, base: r4(base), height: h, wallTop: r4(base + h - slabFt), name: floorName(f.level) });
    base += h;
  }
  return out;
}

export function floorName(level: number): string {
  return level === -1 ? "Basement" : level === 0 ? "Ground" :
    (["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth"][level] ?? `Floor ${level}`);
}

// --------------------------------------------------------------------------- the stair
export type StairFlight = {
  riser: number;         // ft
  going: number;         // ft
  risers: number;        // whole storey
  parts: Part[];
  note?: string;
};

/** A dog-leg stair in one stair room, like the PDF: two flights side by side along the long
 * side, the landing at the far end, starting at the end nearer the door. */
export function stairParts(room: Room3, level: number, base: number, rise: number,
  stair: Plan3["stair"], doors: Door[], idp = room.id): StairFlight {
  const [x0, y0, x1, y1] = rectOf(room);
  const longY = y1 - y0 >= x1 - x0;
  const maxRiser = (stair?.riser_in ?? DEFAULT_STAIR.riser_in) / 12;
  const tread = (stair?.tread_in ?? DEFAULT_STAIR.tread_in) / 12;
  const short = longY ? x1 - x0 : y1 - y0;
  const long = longY ? y1 - y0 : x1 - x0;
  const land = Math.min(short / 2, 4.5);
  const d = doors.find((dd) => (dd.to === room.id || dd.from === room.id) && dd.points?.length);
  let nearStart = true;
  if (d) {
    const mx = (d.points[0][0] + d.points[1][0]) / 2, my = (d.points[0][1] + d.points[1][1]) / 2;
    nearStart = longY ? my - y0 < y1 - my : mx - x0 < x1 - mx;
  }
  const run = long - land;
  const n = Math.max(2, Math.ceil(rise / maxRiser - 1e-9));
  const riser = rise / n;
  const n1 = Math.ceil(n / 2), n2 = n - n1;
  const treads = Math.max(n1 - 1, n2 - 1, 1);
  const going = Math.min(tread, run / treads);
  const note = going < tread - 1e-6
    ? `Stair ${room.id}: the room is short for ${n} risers, so the treads are drawn ${Math.round(going * 12 * 10) / 10} in instead of ${Math.round(tread * 120) / 10} in.`
    : undefined;
  // u runs along the long side from the start end, v across it (half A: low side, half B: high)
  const u0 = longY ? (nearStart ? y0 : y1) : (nearStart ? x0 : x1);
  const dir = nearStart ? 1 : -1;
  const vLo = longY ? x0 : y0, vMid = longY ? (x0 + x1) / 2 : (y0 + y1) / 2, vHi = longY ? x1 : y1;
  const mk = (id: string, kind: Kind, p0: number, p1: number, va: number, vb: number, z1: number): Part => {
    const ua = u0 + dir * p0, ub = u0 + dir * p1;
    const [a, b] = [Math.min(ua, ub), Math.max(ua, ub)];
    return longY ? box(id, kind, level, va, a, base, vb, b, base + z1, room.id)
      : box(id, kind, level, a, va, base, b, vb, base + z1, room.id);
  };
  const parts: Part[] = [];
  for (let k = 1; k < n1; k++) parts.push(mk(`${idp}-s1-${k}`, "step", (k - 1) * going, k * going, vLo, vMid, k * riser));
  const zl = n1 * riser;
  parts.push(mk(`${idp}-landA`, "landing", (n1 - 1) * going, long, vLo, vMid, zl));
  parts.push(mk(`${idp}-landB`, "landing", (n2 - 1) * going, long, vMid, vHi, zl));
  for (let j = 1; j < n2; j++) {
    // flight 2 comes back toward the start: tread j is j risers above the landing
    const p1 = (n2 - j) * going, p0 = p1 - going;
    parts.push(mk(`${idp}-s2-${j}`, "step", p0, p1, vMid, vHi, zl + j * riser));
  }
  return { riser, going, risers: n, parts, note };
}

// --------------------------------------------------------------------------- the scene
function sizeOfColumn(id: string, d: Drawing3, s: Structure3): [number, number] {
  const sc = s?.columns?.find((c) => c.id === id)?.size;
  const dc = d.columns.find((c) => c.id === id);
  const b = sc?.b_in ?? dc?.b_in ?? 9, h = sc?.h_in ?? dc?.h_in ?? 12;
  return [b / 12, h / 12];
}

function frontOf(site: Site3, bb: Rect): [number, number] {
  const cs = site?.corners;
  const i = site?.front?.[0];
  if (!cs || cs.length < 3 || i === undefined) return [0, -1];
  const [ax, ay] = cs[i], [bx, by] = cs[(i + 1) % cs.length];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let n: [number, number] = [(by - ay) / len, -(bx - ax) / len];
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
  if ((mx - cx) * n[0] + (my - cy) * n[1] < 0) n = [-n[0], -n[1]];
  return [r4(n[0]), r4(n[1])];
}

export function buildScene(input: SceneInput): Scene {
  const { plan, drawing } = input;
  const structure = input.structure ?? null;
  const notes: string[] = [];
  const slabFt = (structure?.slab?.thick_in ?? DEFAULT_SLAB_IN) / 12;
  const st = storeys(plan, slabFt);
  const byLevel = new Map(plan.floors.map((f) => [f.level, f]));
  const info = new Map(st.map((s) => [s.level, s]));
  const levels = st.map((s) => s.level);
  const top = levels[levels.length - 1];
  const roofLevel = top + 1;
  const roofZ = r4(info.get(top)!.base + info.get(top)!.height);
  const parts: Part[] = [];
  const openings: Opening[] = [];
  const rooms = (lv: number) => byLevel.get(lv)?.rooms ?? [];
  const stairs = (lv: number) => rooms(lv).filter((r) => r.type === "stair");

  // ---------------------------------------------------------------- plinth and slabs
  const lowest = levels[0];
  rectUnion(rooms(lowest).map(rectOf)).forEach((r, i) =>
    parts.push(box(`plinth-${i}`, "plinth", lowest, r[0], r[1], lowest === 0 ? 0 : info.get(lowest)!.base - slabFt,
      r[2], r[3], info.get(lowest)!.base)));
  const slabRects = new Map<number, Rect[]>();
  for (const lv of [...levels.slice(1), roofLevel]) {
    const below = rooms(lv - 1).map(rectOf);
    const here = lv === roofLevel ? [] : rooms(lv).map(rectOf);
    const holes = stairs(lv - 1).map(rectOf);
    const rs = rectUnion([...below, ...here], holes);
    slabRects.set(lv, rs);
    const z1 = lv === roofLevel ? roofZ : info.get(lv)!.base;
    rs.forEach((r, i) => parts.push(box(`slab-${lv}-${i}`, "slab", lv, r[0], r[1], z1 - slabFt, r[2], r[3], z1)));
  }
  // floor finish per room (coloured by use, so a cutaway reads like the plan)
  for (const lv of levels) for (const r of rooms(lv)) {
    if (r.type === "stair") continue;
    const z = info.get(lv)!.base;
    parts.push({ ...box(`floor-${r.id}`, "floor", lv, r.x_ft, r.y_ft, z, r.x_ft + r.width_ft, r.y_ft + r.length_ft, z + 0.03, r.id),
      color: FLOOR_COLOUR[r.type] ?? FLOOR_COLOUR.other });
  }

  // ---------------------------------------------------------------- walls with doors and windows cut out
  for (const lv of levels) {
    const s = info.get(lv)!;
    const pieces = wallPieces(rooms(lv));
    const ops: { o: Door | Win; isDoor: boolean }[] = [
      ...drawing.doors.filter((d) => d.level === lv && d.points?.length).map((o) => ({ o, isDoor: true })),
      ...drawing.windows.filter((w) => w.level === lv).map((o) => ({ o, isDoor: false })),
    ];
    const hole = new Map<string, [number, number][]>();
    for (const { o } of ops) {
      const k = `${o.axis}:${r4(o.line)}`;
      hole.set(k, [...(hole.get(k) ?? []), [o.at_ft, o.at_ft + o.width_ft]]);
    }
    const wallH = s.wallTop - s.base;
    const headZ = Math.min(DOOR_HEAD_FT, wallH - 0.25);
    // which wall piece holds each opening (by its middle)
    const holder = (o: Door | Win) => pieces.find((w) => w.axis === o.axis && Math.abs(w.line - o.line) < 1e-3
      && w.s - 1e-3 <= o.at_ft + o.width_ft / 2 && o.at_ft + o.width_ft / 2 <= w.e + 1e-3) ?? null;
    for (const { o, isDoor } of ops) {
      const w = holder(o);
      const z0 = s.base + (isDoor ? 0 : (o as Win).sill_ft);
      const z1 = s.base + (isDoor ? headZ : Math.min((o as Win).head_ft, wallH - 0.1));
      openings.push({ id: o.id, kind: o.kind as Opening["kind"], level: lv, axis: o.axis, line: o.line,
        a: o.at_ft, b: o.at_ft + o.width_ft, z0: r4(z0), z1: r4(z1), wall: w ? wallKey(lv, w) : null });
      if (!w) notes.push(`${o.id} is not on a wall of the ${floorName(lv).toLowerCase()} floor.`);
    }
    for (const w of pieces) {
      const t = w.outer ? OUTER_T : INNER_T;
      const key = wallKey(lv, w);
      const span = (a: number, b: number, z0: number, z1: number, id: string, kind: Kind) =>
        parts.push(w.axis === "x"
          ? box(id, kind, lv, w.line - t / 2, a, z0, w.line + t / 2, b, z1, key)
          : box(id, kind, lv, a, w.line - t / 2, z0, b, w.line + t / 2, z1, key));
      cut(w.s - t / 2, w.e + t / 2, hole.get(`${w.axis}:${r4(w.line)}`) ?? [])
        .forEach(([a, b], i) => span(a, b, s.base, s.wallTop, `wall-${key}-${i}`, "wall"));
      for (const op of openings.filter((p) => p.wall === key)) {
        if (op.z1 < s.wallTop - 1e-3) span(op.a, op.b, op.z1, s.wallTop, `lintel-${op.id}`, "lintel");
        if (op.z0 > s.base + 1e-3) span(op.a, op.b, s.base, op.z0, `sill-${op.id}`, "sill");
        const glass = 0.06;
        if (op.kind === "window" || op.kind === "high" || op.kind === "vent") {
          parts.push(w.axis === "x"
            ? box(`win-${op.id}`, "window", lv, w.line - glass / 2, op.a, op.z0, w.line + glass / 2, op.b, op.z1, op.id)
            : box(`win-${op.id}`, "window", lv, op.a, w.line - glass / 2, op.z0, op.b, w.line + glass / 2, op.z1, op.id));
        }
      }
    }
    // door leaves, open 90 degrees into the room they serve (as drawn in 2D)
    for (const d of drawing.doors.filter((dd) => dd.level === lv && dd.points?.length && dd.hinge !== undefined
      && dd.swing_dir !== undefined && (dd.kind === "door" || dd.kind === "main"))) {
      const op = openings.find((p) => p.id === d.id)!;
      const at = d.hinge === 0 ? d.at_ft : d.at_ft + d.width_ft;
      const leaf = d.width_ft - 0.1, th = 0.15;
      const sd = d.swing_dir!;
      const [a, b] = sd > 0 ? [d.line, d.line + leaf] : [d.line - leaf, d.line];
      const [p, q] = d.hinge === 0 ? [at, at + th] : [at - th, at];
      parts.push(d.axis === "x"
        ? box(`door-${d.id}`, "door", lv, a, p, op.z0, b, q, op.z1 - 0.05, d.id)
        : box(`door-${d.id}`, "door", lv, p, a, op.z0, q, b, op.z1 - 0.05, d.id));
    }
  }

  // ---------------------------------------------------------------- columns
  const colLevels = (id: string, x: number, y: number) => {
    const sc = structure?.columns?.find((c) => c.id === id);
    if (sc?.levels?.length) return sc.levels.filter((l) => info.has(l));
    return levels.filter((l) => rooms(l).some((r) => {
      const [x0, y0, x1, y1] = rectOf(r);
      return x0 - 0.26 <= x && x <= x1 + 0.26 && y0 - 0.26 <= y && y <= y1 + 0.26;
    }));
  };
  for (const c of drawing.columns) {
    const [b, h] = sizeOfColumn(c.id, drawing, structure);
    for (const lv of colLevels(c.id, c.x_ft, c.y_ft)) {
      const s = info.get(lv)!;
      const z0 = lv === lowest && lv === 0 ? 0 : s.base;
      parts.push(box(`col-${c.id}-${lv}`, "column", lv, c.x_ft - b / 2, c.y_ft - h / 2, z0, c.x_ft + b / 2, c.y_ft + h / 2, s.wallTop, c.id));
    }
  }

  // ---------------------------------------------------------------- stairs (and the stair cover on the roof)
  for (const lv of levels) for (const r of stairs(lv)) {
    const s = info.get(lv)!;
    const f = stairParts(r, lv, s.base, s.height, plan.stair, drawing.doors.filter((d) => d.level === lv));
    parts.push(...f.parts);
    if (f.note) notes.push(f.note);
  }
  const mumty: Rect[] = stairs(top).map(rectOf);
  mumty.forEach((m, i) => {
    const [x0, y0, x1, y1] = m, t = INNER_T * 2, z0 = roofZ, z1 = roofZ + MUMTY_FT;
    const id = `mumty-${i}`;
    parts.push(box(`${id}-w1`, "mumty", roofLevel, x0 - t / 2, y0 - t / 2, z0, x1 + t / 2, y0 + t / 2, z1));
    parts.push(box(`${id}-w2`, "mumty", roofLevel, x0 - t / 2, y1 - t / 2, z0, x1 + t / 2, y1 + t / 2, z1));
    parts.push(box(`${id}-w3`, "mumty", roofLevel, x0 - t / 2, y0 + t / 2, z0, x0 + t / 2, y1 - t / 2, z1));
    // door to the roof: a 3 ft gap in the fourth wall, at the landing end
    const mid = (y0 + y1) / 2, gap = Math.min(3, (y1 - y0) / 2);
    parts.push(box(`${id}-w4a`, "mumty", roofLevel, x1 - t / 2, y0 + t / 2, z0, x1 + t / 2, mid - gap / 2, z1));
    parts.push(box(`${id}-w4b`, "mumty", roofLevel, x1 - t / 2, mid + gap / 2, z0, x1 + t / 2, y1 - t / 2, z1));
    parts.push(box(`${id}-w4c`, "mumty", roofLevel, x1 - t / 2, mid - gap / 2, z0 + DOOR_HEAD_FT, x1 + t / 2, mid + gap / 2, z1));
    parts.push(box(`${id}-roof`, "slab", roofLevel, x0 - t / 2, y0 - t / 2, z1, x1 + t / 2, y1 + t / 2, z1 + slabFt));
  });

  // ---------------------------------------------------------------- parapets on the roof and open terraces
  for (const lv of [...levels.slice(1), roofLevel]) {
    const covered = lv === roofLevel ? [] : rooms(lv).map(rectOf);
    const open = rectUnion(slabRects.get(lv)!, covered);           // slab open to the sky
    const holes = stairs(lv - 1).map(rectOf);
    const z0 = lv === roofLevel ? roofZ : info.get(lv)!.base;
    outline(open, [...holes, ...covered]).forEach((e, i) => {
      const a = e.line, b = e.line + e.inside * PARAPET_T;
      const [p0, p1] = [Math.min(a, b), Math.max(a, b)];
      parts.push(e.axis === "x"
        ? box(`parapet-${lv}-${i}`, "parapet", lv, p0, e.s, z0, p1, e.e, z0 + PARAPET_FT)
        : box(`parapet-${lv}-${i}`, "parapet", lv, e.s, p0, z0, e.e, p1, z0 + PARAPET_FT));
    });
  }

  // ---------------------------------------------------------------- water tank and solar panels
  const svc = {
    gal: Number(input.services?.overhead_tank_gal ?? structure?.inputs?.services?.overhead_tank_gal ?? 0) || 0,
    kw: Number(input.services?.solar_kw ?? structure?.inputs?.services?.solar_kw ?? 0) || 0,
  };
  const roofRects = slabRects.get(roofLevel) ?? [];
  let tankBox: Rect | null = null;
  if (svc.gal > 0) {
    const spotLoad = structure?.loads_per_floor?.flatMap((l) => l.point_loads).find((p) => p.kind === "water");
    const m = mumty[0];
    const rb = roofRects.length ? bboxOf(roofRects) : null;
    const [sx, sy] = spotLoad ? [spotLoad.x_ft, spotLoad.y_ft]
      : m ? [(m[0] + m[2]) / 2, (m[1] + m[3]) / 2] : rb ? [(rb[0] + rb[2]) / 2, (rb[1] + rb[3]) / 2] : [0, 0];
    const onMumty = m && inRect(m, sx, sy);
    const vol = svc.gal * CU_FT_PER_GAL;
    let side = Math.sqrt(vol / TANK_FT), h = TANK_FT;
    const maxSide = onMumty ? Math.min(m[2] - m[0], m[3] - m[1]) - 0.5 : 12;
    if (side > maxSide) { side = maxSide; h = vol / (side * side); }
    const z0 = onMumty ? roofZ + MUMTY_FT + slabFt : roofZ;
    tankBox = [sx - side / 2, sy - side / 2, sx + side / 2, sy + side / 2];
    parts.push(box("tank", "tank", roofLevel, tankBox[0], tankBox[1], z0, tankBox[2], tankBox[3], z0 + h));
  }
  if (svc.kw > 0) {
    const panels = Math.ceil(svc.kw / PANEL.kw - 1e-9);
    const placed = solarLayout(roofRects, [...mumty, ...(tankBox ? [tankBox] : [])], panels, input.site?.north_deg ?? 0);
    placed.forEach((p, i) => parts.push({ ...box(`solar-${i}`, "solar", roofLevel, p.x0, p.y0, roofZ + 1.2, p.x1, p.y1, roofZ + 1.3),
      s: p.size, c: [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, roofZ + 1 + (PANEL.l / 2) * Math.sin(p.tilt)], yaw: p.yaw, tiltX: p.tilt }));
    if (placed.length < panels) notes.push(`Only ${placed.length} of ${panels} solar panels (${PANEL.kw} kW each) fit on the roof.`);
  }

  // ---------------------------------------------------------------- ramp at the entrance
  const ramp = drawing.ramp;
  if (ramp?.needed && ramp.fits && ramp.landing && ramp.run && ramp.up) {
    const [lx0, ly0, lx1, ly1] = ramp.landing;
    parts.push(box("ramp-landing", "ramp", lowest, lx0, ly0, 0, lx1, ly1, PLINTH_FT));
    const [rx0, ry0, rx1, ry1] = ramp.run;
    const alongX = ramp.up[0] !== 0;
    const run = alongX ? rx1 - rx0 : ry1 - ry0;
    const ang = Math.atan2(ramp.rise_ft, run), th = 0.33;
    const len = Math.hypot(run, ramp.rise_ft);
    const p: Part = { ...box("ramp", "ramp", lowest, rx0, ry0, 0, rx1, ry1, ramp.rise_ft) };
    p.c = [(rx0 + rx1) / 2, (ry0 + ry1) / 2, ramp.rise_ft / 2 - th / 2];
    if (alongX) { p.s = [len, ry1 - ry0, th]; p.tiltY = ramp.up[0] < 0 ? ang : -ang; }
    else { p.s = [rx1 - rx0, len, th]; p.tiltX = ramp.up[1] > 0 ? ang : -ang; }
    parts.push(p);
  }

  // ---------------------------------------------------------------- ground, bounds, where the walk starts
  const all = plan.floors.flatMap((f) => f.rooms.map(rectOf));
  const bb = all.length ? bboxOf(all) : [0, 0, 10, 10] as Rect;
  const ground = input.site?.corners?.length ? input.site.corners.map((c) => [c[0], c[1]])
    : [[bb[0] - 10, bb[1] - 10], [bb[2] + 10, bb[1] - 10], [bb[2] + 10, bb[3] + 10], [bb[0] - 10, bb[3] + 10]];
  let zMax = roofZ + PARAPET_FT;
  for (const p of parts) zMax = Math.max(zMax, p.c[2] + p.s[2] / 2);
  return {
    parts, openings, storeys: st, roofLevel, roofZ, slabFt, notes,
    bounds: { min: [bb[0], bb[1], 0], max: [bb[2], bb[3], r4(zMax)] },
    ground, front: frontOf(input.site ?? null, bb),
    start: walkStart(drawing, info.get(0) ? 0 : lowest, bb),
  };
}

function bboxOf(rs: Rect[]): Rect {
  return [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])),
    Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
}

/** Just inside the main door, looking into the house. */
function walkStart(d: Drawing3, level: number, bb: Rect): Scene["start"] {
  const m = d.doors.find((x) => x.kind === "main" && x.points?.length)
    ?? d.doors.find((x) => x.level === level && x.points?.length);
  if (!m) return { x: (bb[0] + bb[2]) / 2, y: (bb[1] + bb[3]) / 2, level, look: [0, 1] };
  const mid = m.at_ft + m.width_ft / 2;
  // into the room the door serves (swing side), else away from the plot middle
  let sgn = m.swing_dir ?? 0;
  if (!sgn) sgn = m.axis === "x" ? (m.line < (bb[0] + bb[2]) / 2 ? 1 : -1) : (m.line < (bb[1] + bb[3]) / 2 ? 1 : -1);
  const into = 2.5;
  return m.axis === "x"
    ? { x: m.line + sgn * into, y: mid, level: m.level, look: [sgn, 0] }
    : { x: mid, y: m.line + sgn * into, level: m.level, look: [0, sgn] };
}

/** Solar panels in rows on the open roof, facing south (snapped to the nearest plan side),
 * clear of the edges, the stair cover and the tank. */
export function solarLayout(roof: Rect[], avoid: Rect[], count: number, northDeg: number):
  { x0: number; y0: number; x1: number; y1: number; size: [number, number, number]; yaw: number; tilt: number }[] {
  if (!roof.length || count <= 0) return [];
  // south in plan: north is northDeg clockwise from +y, so south points at angle 180 + northDeg
  const q = ((Math.round(((180 + northDeg) % 360) / 90) % 4) + 4) % 4;     // 0 +y, 1 +x, 2 -y, 3 -x
  const southY = q === 0 || q === 2;
  const tilt = (PANEL.tiltDeg * Math.PI) / 180;
  const across = PANEL.w, deep = PANEL.l * Math.cos(tilt);
  const fw = southY ? across : deep, fd = southY ? deep : across;       // footprint along x, y
  const stepX = southY ? across + 0.2 : deep + PANEL.rowGap;
  const stepY = southY ? deep + PANEL.rowGap : across + 0.2;
  const inner = roof.map(([x0, y0, x1, y1]) => [x0, y0, x1, y1] as Rect);
  const bb = bboxOf(roof);
  const fits = (x0: number, y0: number, x1: number, y1: number) => {
    const m = PANEL.edge;
    const okRoof = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, (y0 + y1) / 2]]
      .every(([x, y]) => inner.some((r) => r[0] + m - 1e-6 <= x && x <= r[2] - m + 1e-6 && r[1] + m - 1e-6 <= y && y <= r[3] - m + 1e-6));
    const clear = avoid.every((a) => x1 <= a[0] - 1 || x0 >= a[2] + 1 || y1 <= a[1] - 1 || y0 >= a[3] + 1);
    return okRoof && clear;
  };
  // yaw turns the panel (made facing -y) to face south
  const yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][q];
  const out = [];
  for (let y = bb[1] + PANEL.edge; y + fd <= bb[3] - PANEL.edge + 1e-6 && out.length < count; y += stepY) {
    for (let x = bb[0] + PANEL.edge; x + fw <= bb[2] - PANEL.edge + 1e-6 && out.length < count; x += stepX) {
      if (fits(x, y, x + fw, y + fd)) {
        out.push({ x0: r4(x), y0: r4(y), x1: r4(x + fw), y1: r4(y + fd), size: [across, PANEL.l, 0.15] as [number, number, number], yaw, tilt });
      }
    }
  }
  return out;
}

// --------------------------------------------------------------------------- colours
export const FLOOR_COLOUR: Record<string, string> = {
  bedroom: "#d9c7a7", drawing: "#d6c4a0", lounge: "#d9c7a7", dining: "#d9c7a7", living: "#d9c7a7",
  kitchen: "#c9d3c0", bath_wc: "#b8cdd8", bath: "#b8cdd8", wc: "#b8cdd8", store: "#cfcac2",
  servant: "#d3c8b4", prayer: "#e0d3b4", laundry: "#b8cdd8", garage: "#bdbab4", porch: "#bdbab4",
  passage: "#e4dccd", other: "#d6d2ca",
};
export const COLOUR: Record<Kind, string> = {
  plinth: "#a59c8c", slab: "#cfc9bf", floor: "#d9c7a7", wall: "#f2ece2", lintel: "#f2ece2", sill: "#f2ece2",
  door: "#8a5a32", window: "#7fb6d9", column: "#c9c1b4", step: "#bdb5a7", landing: "#bdb5a7",
  parapet: "#e7dfd1", mumty: "#efe8dc", tank: "#3d4a55", solar: "#1f3563", ramp: "#b3ab9c",
};

// --------------------------------------------------------------------------- views (used by the viewer)
export type View = "top" | "front" | "corner" | "walk";
export type Camera = { position: [number, number, number]; target: [number, number, number] };

/** Camera for a preset view, in plan feet (x, y, z up). */
export function presetCamera(view: View, sc: Scene, level?: number): Camera {
  const { min, max } = sc.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  const lv = sc.storeys.find((s) => s.level === level);
  const cz = lv ? lv.base + 3 : (max[2] + min[2]) / 3;
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const dist = size * 1.5 + 10;
  const [fx, fy] = sc.front;
  if (view === "top") return { position: [cx, cy - 0.01, Math.max(max[2], cz) + dist * 1.2], target: [cx, cy, cz] };
  if (view === "front") return { position: [cx + fx * dist, cy + fy * dist, cz + size * 0.25], target: [cx, cy, cz] };
  if (view === "corner") {
    // 45 degrees off the front, to the left as you face the house, and higher
    const ox = fx - fy, oy = fy + fx, n = Math.hypot(ox, oy) || 1;
    return { position: [cx + (ox / n) * dist, cy + (oy / n) * dist, cz + dist * 0.6], target: [cx, cy, cz] };
  }
  const s = sc.start;
  const base = sc.storeys.find((x) => x.level === (level ?? s.level))?.base ?? PLINTH_FT;
  const z = base + EYE_FT;
  return { position: [s.x, s.y, z], target: [s.x + s.look[0] * 5, s.y + s.look[1] * 5, z] };
}

/** Parts to show: everything, or (cutaway) only the chosen floor and those below it. */
export function visibleParts(sc: Scene, level: number | null, cutaway: boolean): Part[] {
  if (level === null || !cutaway) return sc.parts;
  return sc.parts.filter((p) => p.level <= level);
}

/** Walls and columns that block walking on one floor, as plan rectangles. */
export function blockers(sc: Scene, level: number): Rect[] {
  const s = sc.storeys.find((x) => x.level === level);
  if (!s) return [];
  const knee = s.base + 1.5;       // anything solid at knee height blocks (walls, sills, columns, stair)
  return sc.parts
    .filter((p) => p.level === level && ["wall", "sill", "column", "door"].includes(p.kind))
    .filter((p) => p.c[2] - p.s[2] / 2 <= knee && knee <= p.c[2] + p.s[2] / 2)
    .map((p) => { const e = extent(p); return [e[0], e[1], e[3], e[4]] as Rect; });
}

/** One walking step with sliding along walls. Body radius r (ft). */
export function walkMove(x: number, y: number, dx: number, dy: number, walls: Rect[], r = 0.7): [number, number] {
  const hit = (px: number, py: number) => walls.some(([x0, y0, x1, y1]) =>
    px > x0 - r && px < x1 + r && py > y0 - r && py < y1 + r);
  let nx = x, ny = y;
  if (!hit(x + dx, y)) nx = x + dx;
  if (!hit(nx, y + dy)) ny = y + dy;
  return [nx, ny];
}

/** Every 2D item (wall piece, door, window) of each floor, for the 2D/3D compare. */
export function itemsIn2D(input: SceneInput) {
  return input.plan.floors.map((f) => ({
    level: f.level,
    walls: wallPieces(f.rooms).map((w) => wallKey(f.level, w)),
    doors: input.drawing.doors.filter((d) => d.level === f.level && d.points?.length).map((d) => d.id),
    windows: input.drawing.windows.filter((w) => w.level === f.level).map((w) => w.id),
  }));
}
