// Phase 10e: building services in 3D, laid out from the plan so you can show them room by room:
//   - hvac:  split AC in every living room (indoor unit on an outside wall, outdoor unit on a bracket
//            outside, copper pipes between), ducted AC with diffusers in big halls, exhaust fans in
//            baths and a hood duct from the kitchen
//   - power: meter at the gate, a board (DB) on every floor, a riser up the stair, conduits along the
//            ceiling to every light, drops down the walls to switches (by the doors) and sockets
//   - water: overhead tank, down-take riser, cold (blue) and hot (red, from a geyser) pipes along the
//            ceiling, dropping to every WC, basin, shower and kitchen sink
//   - drain: waste pipes along the floor from every fixture to stacks on the outside wall (as in most
//            Karachi houses), vent above the roof, manholes and a sewer line to the road
//   - gas:   meter at the gate, a yellow pipe along the outside to the kitchen hob
// A CONCEPT drawn from the plan to explain the services, not an engineered design: sizes are
// rules of thumb, routes are straight lines along the ceiling, floor and outside walls.
// Plain data, no three.js, so vitest can test it. Plan feet, x right, y up the plan, z up.

import type { Door } from "@/lib/phase9/drawing";
import { INNER_T, OUTER_T, type Opening, type Plan3, type Scene, type SceneInput } from "@/lib/phase10/scene3d";
import type { Label3, MatKey, XPart } from "@/lib/phase10b/scene3dx";
import { roomName } from "@/lib/phase10c/tour";
import { toPlan, type Item3 } from "@/lib/phase10d/furniture3d";
import type { Light3 } from "@/lib/phase10d/interior";

export type Sys = "hvac" | "power" | "water" | "drain" | "gas";
export const SYSTEMS: { key: Sys; label: string; color: string; hint: string }[] = [
  { key: "hvac", label: "AC & air", color: "#18a8b8", hint: "Split and ducted AC, outdoor units, exhaust fans and the kitchen hood duct" },
  { key: "power", label: "Wiring", color: "#f08a1c", hint: "Meter, boards (DB), conduits to lights, switches and sockets" },
  { key: "water", label: "Water", color: "#2f6fd6", hint: "Tank, riser, cold (blue) and hot (red) water pipes to every tap" },
  { key: "drain", label: "Drainage", color: "#8b6a4c", hint: "Waste pipes, outside stacks with vents, manholes and the sewer line" },
  { key: "gas", label: "Gas", color: "#e7c21b", hint: "Gas meter and the pipe to the kitchen hob" },
];
export const COLORS = {
  acPipe: "#18a8b8", duct: "#b8c2c8", unit: "#f4f6f6", outdoor: "#dfe3e4", grille: "#8d979c",
  conduit: "#f08a1c", db: "#9aa3a8", plate: "#fbfbf8",
  cold: "#2f6fd6", hot: "#d8442f", tank: "#1f2224", geyser: "#e9ecec",
  drain: "#8b6a4c", manhole: "#6f6a62", gas: "#e7c21b", meter: "#d5d9db",
};

export type SvcPart = XPart & { sys: Sys };
export type Services3D = { parts: SvcPart[]; labels: (Label3 & { sys: Sys })[]; summary: Record<Sys, string[]> };

type P2 = [number, number];
type P3 = [number, number, number];
type Rect = [number, number, number, number];
type Room = { id: string; type: string; name?: string | null; x_ft: number; y_ft: number; width_ft: number; length_ft: number };
type Side = "bottom" | "top" | "left" | "right";
const SIDES: Side[] = ["bottom", "top", "left", "right"];

// --------------------------------------------------------------------------- drawing helpers
class Out {
  parts: SvcPart[] = [];
  n = 0;
  constructor(public sys: Sys) {}
  private id() { return `svc-${this.sys}-${this.n++}`; }
  box(level: number, mat: MatKey, color: string, c: P3, s: P3, yaw = 0, ref?: string) {
    this.parts.push({ id: this.id(), kind: `svc-${this.sys}`, sys: this.sys, mat, level, color, c, s, yaw, ref });
  }
  ball(level: number, color: string, c: P3, d: number, mat: MatKey = "pipe") {
    this.parts.push({ id: this.id(), kind: `svc-${this.sys}`, sys: this.sys, mat, level, color, c, s: [d, d, d], shape: "sphere" });
  }
  /** A straight pipe between two points that differ along one axis only (or any, for vertical). */
  seg(level: number, a: P3, b: P3, d: number, color: string, mat: MatKey = "pipe", square = false) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.02) return;
    const c: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const shape = square ? undefined : "cyl" as const;
    // the unit cylinder / box points along z; tilt it onto x or y
    if (Math.abs(dz) >= Math.abs(dx) && Math.abs(dz) >= Math.abs(dy)) {
      this.parts.push({ id: this.id(), kind: `svc-${this.sys}`, sys: this.sys, mat, level, color, c, s: [d, d, len], shape });
    } else {
      const yaw = Math.atan2(dy, dx);
      this.parts.push({ id: this.id(), kind: `svc-${this.sys}`, sys: this.sys, mat, level, color, c, s: [d, d, len], shape,
        tiltY: Math.PI / 2, yaw });
    }
  }
  /** A run through several points (axis-aligned steps), with round joints. */
  run(level: number, pts: P3[], d: number, color: string, mat: MatKey = "pipe") {
    for (let i = 1; i < pts.length; i++) this.seg(level, pts[i - 1], pts[i], d, color, mat);
    for (let i = 1; i < pts.length - 1; i++) this.ball(level, color, pts[i], d * 1.12, mat);
  }
}

const manhattan = (a: P2, b: P2): P2[] => (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6 ? [a, b] : [a, [b[0], a[1]], b]);
const at = (p: P2, z: number): P3 => [p[0], p[1], z];

/** A tree of straight, axis-aligned runs that joins every point to the root, each new point by
 * the shortest L to what is already built (a trunk with branches, like real pipework). */
export function manhattanTree(root: P2, pts: P2[]): [P2, P2][] {
  const segs: [P2, P2][] = [];
  const nodes: P2[] = [root];
  const left = pts.filter((p) => Math.abs(p[0] - root[0]) + Math.abs(p[1] - root[1]) > 1e-6);
  const near = (p: P2): P2 => {
    let best: P2 = nodes[0], bd = Infinity;
    for (const n of nodes) { const d = Math.abs(n[0] - p[0]) + Math.abs(n[1] - p[1]); if (d < bd) { bd = d; best = n; } }
    for (const [a, b] of segs) {
      const q: P2 = [Math.min(Math.max(p[0], Math.min(a[0], b[0])), Math.max(a[0], b[0])), Math.min(Math.max(p[1], Math.min(a[1], b[1])), Math.max(a[1], b[1]))];
      const d = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
      if (d < bd - 1e-9) { bd = d; best = q; }
    }
    return best;
  };
  while (left.length) {
    let bi = 0, bq: P2 = root, bd = Infinity;
    left.forEach((p, i) => { const q = near(p); const d = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]); if (d < bd) { bd = d; bi = i; bq = q; } });
    const p = left.splice(bi, 1)[0];
    const path = manhattan(bq, p);
    for (let i = 1; i < path.length; i++) segs.push([path[i - 1], path[i]]);
    nodes.push(p, ...path);
  }
  return segs;
}

function drawTree(o: Out, level: number, root: P2, pts: P2[], z: number, d: number, color: string, mat: MatKey = "pipe") {
  const segs = manhattanTree(root, pts);
  for (const [a, b] of segs) o.seg(level, at(a, z), at(b, z), d, color, mat);
  const joints = new Map<string, P2>();
  for (const [a, b] of segs) for (const p of [a, b]) joints.set(`${p[0].toFixed(2)},${p[1].toFixed(2)}`, p);
  for (const p of joints.values()) o.ball(level, color, at(p, z), d * 1.1, mat);
  return segs;
}

// --------------------------------------------------------------------------- rooms and walls
const rectOf = (r: Room): Rect => [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft];
const inRect = (r: Rect, x: number, y: number, m = 0) => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m;
const NORMAL: Record<Side, P2> = { bottom: [0, 1], top: [0, -1], left: [1, 0], right: [-1, 0] };   // into the room

/** A point on a side of a room: `u` along the side, `d` into the room from the wall's inner face
 * (negative: outside the room, past the wall's other face). */
function onSide(r: Rect, side: Side, u: number, d: number, t: number): P2 {
  switch (side) {
    case "bottom": return [u, r[1] + t / 2 + d];
    case "top": return [u, r[3] - t / 2 - d];
    case "left": return [r[0] + t / 2 + d, u];
    default: return [r[2] - t / 2 - d, u];
  }
}
const span = (r: Rect, side: Side): [number, number] => (side === "bottom" || side === "top" ? [r[0], r[2]] : [r[1], r[3]]);
const lineOf = (r: Rect, side: Side) => (side === "bottom" ? r[1] : side === "top" ? r[3] : side === "left" ? r[0] : r[2]);
const axisOf = (side: Side): "x" | "y" => (side === "left" || side === "right" ? "x" : "y");
const sideYaw = (side: Side) => Math.atan2(NORMAL[side][1], NORMAL[side][0]) - Math.PI / 2;   // a box's local +y into the room

type Floor = { level: number; base: number; top: number; rooms: Room[]; rects: Rect[]; openings: Opening[]; items: Item3[] };

/** Is the plan point outside every room of the floor? */
const outside = (f: Floor, x: number, y: number) => !f.rects.some((r) => inRect(r, x, y, -0.05));

/** Free stretches of one side of a room: not under a door or window, and (when `exterior`) only
 * where the other side of the wall is outside the building. */
function freeRuns(f: Floor, r: Rect, side: Side, exterior: boolean, pad = 0.6, also: Floor[] = []): [number, number][] {
  const [s0, s1] = span(r, side);
  const line = lineOf(r, side), ax = axisOf(side);
  const ops = f.openings.filter((o) => o.axis === ax && Math.abs(o.line - line) < 0.05);
  const n = NORMAL[side];
  const out: [number, number][] = [];
  let start: number | null = null;
  const step = 0.25;
  for (let u = s0 + pad; u <= s1 - pad + 1e-9; u += step) {
    const p: P2 = ax === "y" ? [u, line - n[1] * 1.2] : [line - n[0] * 1.2, u];
    const ok = !ops.some((o) => u > o.a - 0.35 && u < o.b + 0.35) && (!exterior || (outside(f, p[0], p[1]) && also.every((g) => outside(g, p[0], p[1]))));
    if (ok && start === null) start = u;
    if (!ok && start !== null) { out.push([start, u - step]); start = null; }
  }
  if (start !== null) out.push([start, s1 - pad]);
  return out.filter(([a, b]) => b - a > 0.01);
}

/** The best spot on an outside wall of a room for something `w` wide, near `near` if given. */
function exteriorSpot(f: Floor, room: Room, w: number, near?: P2, also: Floor[] = []): { side: Side; u: number } | null {
  const r = rectOf(room);
  let best: { side: Side; u: number; score: number } | null = null;
  for (const side of SIDES) {
    for (const [a, b] of freeRuns(f, r, side, true, 0.6, also)) {
      if (b - a < w) continue;
      let u = (a + b) / 2;
      if (near) u = Math.min(Math.max(axisOf(side) === "y" ? near[0] : near[1], a + w / 2), b - w / 2);
      const p = onSide(r, side, u, 0, OUTER_T);
      const score = near ? Math.hypot(p[0] - near[0], p[1] - near[1]) : -(b - a);
      if (!best || score < best.score) best = { side, u, score };
    }
  }
  return best;
}

/** Any wall spot inside a room (inner wall allowed), longest free stretch first. */
function anySpot(f: Floor, room: Room, w: number): { side: Side; u: number; ext: boolean } | null {
  const ext = exteriorSpot(f, room, w);
  if (ext) return { ...ext, ext: true };
  const r = rectOf(room);
  let best: { side: Side; u: number; len: number } | null = null;
  for (const side of SIDES) for (const [a, b] of freeRuns(f, r, side, false)) {
    if (b - a >= w && (!best || b - a > best.len)) best = { side, u: (a + b) / 2, len: b - a };
  }
  return best ? { side: best.side, u: best.u, ext: false } : null;
}

/** The nearest point just outside the building's outer wall on this floor (to leave the building). */
function nearestExterior(f: Floor, p: P2, also: Floor[] = []): { room: Room; side: Side; u: number } | null {
  let best: { room: Room; side: Side; u: number; d: number } | null = null;
  for (const room of f.rooms) {
    const r = rectOf(room);
    for (const side of SIDES) for (const [a, b] of freeRuns(f, r, side, true, 0.4, also)) {
      const u = Math.min(Math.max(axisOf(side) === "y" ? p[0] : p[1], a), b);
      const q = onSide(r, side, u, 0, OUTER_T);
      const d = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
      if (!best || d < best.d) best = { room, side, u, d };
    }
  }
  return best;
}

const wallT = (f: Floor, r: Rect, side: Side, u: number) => {
  const line = lineOf(r, side), n = NORMAL[side];
  const p: P2 = axisOf(side) === "y" ? [u, line - n[1] * 1.2] : [line - n[0] * 1.2, u];
  return outside(f, p[0], p[1]) ? OUTER_T : INNER_T;
};

// --------------------------------------------------------------------------- outside routes (round the house)
/** Shortest route on the ground from a to b that keeps out of the building footprint (0.5 ft grid). */
export function outsideRoute(block: Rect[], bound: Rect, a: P2, b: P2): P2[] {
  const cell = 0.5, x0 = bound[0], y0 = bound[1];
  const nx = Math.ceil((bound[2] - x0) / cell), ny = Math.ceil((bound[3] - y0) / cell);
  const idx = (p: P2) => Math.min(nx - 1, Math.max(0, Math.floor((p[0] - x0) / cell))) + Math.min(ny - 1, Math.max(0, Math.floor((p[1] - y0) / cell))) * nx;
  const ok = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell;
    ok[j * nx + i] = block.some((r) => inRect(r, x, y, 0.25)) ? 0 : 1;
  }
  const s = idx(a), g = idx(b);
  ok[s] = 1; ok[g] = 1;
  const prev = new Int32Array(nx * ny).fill(-2);
  prev[s] = -1;
  const q = [s];
  for (let h = 0; h < q.length && prev[g] === -2; h++) {
    const k = q[h], i = k % nx, j = Math.floor(k / nx);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const kk = jj * nx + ii;
      if (!ok[kk] || prev[kk] !== -2) continue;
      prev[kk] = k; q.push(kk);
    }
  }
  if (prev[g] === -2) return manhattan(a, b);
  const cells: number[] = [];
  for (let k = g; k >= 0; k = prev[k]) cells.push(k);
  cells.reverse();
  const pts: P2[] = cells.map((k) => [x0 + ((k % nx) + 0.5) * cell, y0 + (Math.floor(k / nx) + 0.5) * cell]);
  // keep only the corners, and start/end exactly at a and b
  const out: P2[] = [a];
  for (let i = 1; i < pts.length - 1; i++) {
    const d1 = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]], d2 = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
    if (d1[0] !== d2[0] || d1[1] !== d2[1]) out.push(pts[i]);
  }
  out.push(b);
  // straighten: make every step axis-aligned
  const fixed: P2[] = [out[0]];
  for (let i = 1; i < out.length; i++) for (const p of manhattan(fixed[fixed.length - 1], out[i]).slice(1)) fixed.push(p);
  return fixed;
}

// --------------------------------------------------------------------------- the services
const CONDITIONED_NOT = new Set(["passage", "stair", "bath", "bath_wc", "wc", "laundry", "store", "porch", "garage", "kitchen", "other", "lobby", "prayer", "shaft", "duct"]);
const WET = new Set(["bath", "bath_wc", "wc", "laundry"]);
export const tonsFor = (areaSqFt: number) => Math.min(4, Math.max(1, Math.ceil(areaSqFt / 140 * 2) / 2));

export function buildServices(input: SceneInput, sc: Scene, items: Item3[], lights: Light3[]): Services3D {
  const plan = input.plan as Plan3;
  const doors = input.drawing.doors as Door[];
  const floors: Floor[] = [...plan.floors].sort((a, b) => a.level - b.level).map((f) => {
    const st = sc.storeys.find((s) => s.level === f.level)!;
    return { level: f.level, base: st.base, top: st.wallTop, rooms: f.rooms as Room[], rects: (f.rooms as Room[]).map(rectOf),
      openings: sc.openings.filter((o) => o.level === f.level), items: items.filter((i) => i.level === f.level) };
  }).filter((f) => f.rooms.length);
  const hv = new Out("hvac"), pw = new Out("power"), wa = new Out("water"), dr = new Out("drain"), gs = new Out("gas");
  const labels: (Label3 & { sys: Sys })[] = [];
  const summary: Record<Sys, string[]> = { hvac: [], power: [], water: [], drain: [], gas: [] };
  if (!floors.length) return { parts: [], labels, summary };
  const g0 = floors.find((f) => f.level === 0) ?? floors[0];
  const footprint = g0.rects;
  const corners = input.site?.corners ?? [];
  const plot: Rect = corners.length >= 3
    ? [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1]))]
    : [sc.bounds.min[0] - 6, sc.bounds.min[1] - 6, sc.bounds.max[0] + 6, sc.bounds.max[1] + 6];
  const main = doors.find((d) => d.kind === "main" && d.points?.length);
  const mainPt: P2 = main ? (main.axis === "x" ? [main.line, main.at_ft + main.width_ft / 2] : [main.at_ft + main.width_ft / 2, main.line])
    : [(plot[0] + plot[2]) / 2, plot[1]];
  // the gate: where the front of the plot is nearest the main door
  const fr = sc.front;
  const gate: P2 = Math.abs(fr[1]) >= Math.abs(fr[0])
    ? [Math.min(Math.max(mainPt[0], plot[0] + 2), plot[2] - 2), fr[1] < 0 ? plot[1] + 1 : plot[3] - 1]
    : [fr[0] < 0 ? plot[0] + 1 : plot[2] - 1, Math.min(Math.max(mainPt[1], plot[1] + 2), plot[3] - 2)];
  const road: P2 = [gate[0] + fr[0] * 4, gate[1] + fr[1] * 4];
  const yard: Rect = [plot[0] + 0.4, plot[1] + 0.4, plot[2] - 0.4, plot[3] - 0.4];
  const ground = (a: P2, b: P2) => outsideRoute(footprint, [plot[0] - 8, plot[1] - 8, plot[2] + 8, plot[3] + 8], a, b);
  void yard;

  // ======================================================== HVAC
  let splits = 0, ducted = 0, tons = 0, fans = 0;
  for (const f of floors) {
    const hz = f.top - 0.45;            // copper pipes along the ceiling
    for (const room of f.rooms) {
      const r = rectOf(room), area = room.width_ft * room.length_ft;
      if (CONDITIONED_NOT.has(room.type) || area < 60) continue;
      const t = tonsFor(area);
      if (area > 380) {
        // ducted: unit in a corner at the ceiling, a duct down the long side with diffusers
        const long = room.width_ft >= room.length_ft;
        const ext = exteriorSpot(f, room, 3) ?? null;
        const duz = f.top - 0.9;
        const a0: P2 = long ? [r[0] + 2.5, (r[1] + r[3]) / 2] : [(r[0] + r[2]) / 2, r[1] + 2.5];
        const a1: P2 = long ? [r[2] - 2, (r[1] + r[3]) / 2] : [(r[0] + r[2]) / 2, r[3] - 2];
        hv.box(f.level, "unit", COLORS.unit, [a0[0], a0[1], f.top - 0.85], long ? [3.2, 2.6, 1.3] : [2.6, 3.2, 1.3], 0, room.id);
        hv.seg(f.level, [a0[0] + (long ? 1.6 : 0), a0[1] + (long ? 0 : 1.6), duz], [a1[0], a1[1], duz], 1.0, COLORS.duct, "duct", true);
        const n = Math.max(2, Math.floor((long ? room.width_ft : room.length_ft) / 10));
        for (let k = 0; k < n; k++) {
          const u = (k + 0.7) / (n + 0.2);
          const p: P2 = [a0[0] + (a1[0] - a0[0]) * u, a0[1] + (a1[1] - a0[1]) * u];
          hv.box(f.level, "grille", COLORS.grille, [p[0], p[1], f.top - 0.12], [1.6, 1.6, 0.1]);
          hv.seg(f.level, [p[0], p[1], duz - 0.5], [p[0], p[1], f.top - 0.17], 0.8, COLORS.duct, "duct", true);
        }
        hv.box(f.level, "grille", COLORS.grille, [a0[0], a0[1], f.top - 0.12], [2.2, 1.2, 0.1]);       // return grille
        if (ext) {
          const out = onSide(r, ext.side, ext.u, -(OUTER_T + 1.3), OUTER_T);
          const inn = onSide(r, ext.side, ext.u, 0.2, OUTER_T);
          hv.box(f.level, "unit", COLORS.outdoor, [out[0], out[1], f.base + (f.level === 0 ? 1.4 : 3.2)], [3.2, 1.3, 2.6], sideYaw(ext.side));
          hv.run(f.level, [at(a0, hz), ...manhattan(a0, inn).slice(1).map((p) => at(p, hz)), at(out, hz), at(out, f.base + (f.level === 0 ? 2.7 : 4.5))], 0.14, COLORS.acPipe);
        }
        labels.push({ id: `l-ac-${room.id}`, sys: "hvac", level: f.level, text: `Ducted AC ${t} ton`, sub: roomName(room), pos: [a0[0], a0[1], f.top - 3] });
        ducted++; tons += t;
        continue;
      }
      // split unit: high on an outside wall (or any wall, then pipes along the ceiling to outside)
      const w = t >= 2 ? 3.4 : 2.9;
      const spot = anySpot(f, room, w + 0.4);
      if (!spot) continue;
      const tw = spot.ext ? OUTER_T : wallT(f, r, spot.side, spot.u);
      const ip = onSide(r, spot.side, spot.u, 0.45, tw);
      const iz = f.top - 1.0;
      hv.box(f.level, "unit", COLORS.unit, [ip[0], ip[1], iz], [w, 0.8, 1.0], sideYaw(spot.side), room.id);
      const vane = onSide(r, spot.side, spot.u, 0.86, tw);
      hv.box(f.level, "grille", COLORS.grille, [vane[0], vane[1], iz - 0.38], [w - 0.4, 0.04, 0.12], sideYaw(spot.side));
      let outPt: P2, outSide: Side, outRoom = r;
      const pipe: P3[] = [];
      const wallPt = onSide(r, spot.side, spot.u - w / 2 + 0.3, 0.12, tw);
      if (spot.ext) {
        outSide = spot.side;
        outPt = onSide(r, spot.side, spot.u, -(OUTER_T + 0.7), OUTER_T);
        const thru = onSide(r, spot.side, spot.u - w / 2 + 0.3, -(OUTER_T + 0.25), OUTER_T);
        pipe.push(at(wallPt, iz + 0.2), at(thru, iz + 0.2), [thru[0], thru[1], f.base + 3.6]);
      } else {
        const ne = nearestExterior(f, wallPt);
        if (!ne) continue;
        const rr = rectOf(ne.room);
        outSide = ne.side; outRoom = rr;
        const inn = onSide(rr, ne.side, ne.u, 0.15, OUTER_T);
        outPt = onSide(rr, ne.side, ne.u, -(OUTER_T + 0.7), OUTER_T);
        const thru = onSide(rr, ne.side, ne.u, -(OUTER_T + 0.25), OUTER_T);
        pipe.push(at(wallPt, iz + 0.2), at(wallPt, hz), ...manhattan(wallPt, inn).slice(1).map((p) => at(p, hz)), at(thru, hz), [thru[0], thru[1], f.base + 3.6]);
      }
      void outRoom;
      const oz = f.level === 0 ? f.base + 0.9 : f.base + 2.6;
      hv.box(f.level, "unit", COLORS.outdoor, [outPt[0], outPt[1], oz], [2.7, 1.1, 1.9], sideYaw(outSide));
      const fan = onSide(outRoom, outSide, axisOf(outSide) === "y" ? outPt[0] : outPt[1], -(OUTER_T + 1.27), OUTER_T);
      hv.parts.push({ id: `svc-hvac-fan-${room.id}`, kind: "svc-hvac", sys: "hvac", mat: "grille", level: f.level, color: "#3d4447",
        c: [fan[0], fan[1], oz + 0.05], s: [1.3, 1.3, 0.06], shape: "cyl", tiltX: Math.PI / 2, yaw: sideYaw(outSide) });
      if (f.level > 0) {  // a steel bracket under the outdoor unit
        const br = onSide(outRoom, outSide, axisOf(outSide) === "y" ? outPt[0] : outPt[1], -(OUTER_T + 0.6), OUTER_T);
        hv.box(f.level, "steel", "#4a5054", [br[0], br[1], oz - 1.0], axisOf(outSide) === "y" ? [2.6, 1.2, 0.12] : [1.2, 2.6, 0.12]);
      }
      hv.run(f.level, pipe, 0.13, COLORS.acPipe);
      labels.push({ id: `l-ac-${room.id}`, sys: "hvac", level: f.level, text: `Split AC ${t} ton`, sub: roomName(room), pos: [ip[0], ip[1], iz] });
      splits++; tons += t;
    }
    // exhaust: fans in baths, hood duct in the kitchen
    for (const room of f.rooms.filter((x) => WET.has(x.type) || x.type === "kitchen")) {
      const r = rectOf(room);
      if (room.type === "kitchen") {
        const counter = f.items.find((i) => i.room === room.id && i.type === "counter" && i.stove);
        if (!counter || !counter.stove) continue;
        const sx = (counter.stove[0] + counter.stove[1]) / 2;
        const hood = toPlan(counter, sx, -counter.d / 2 + 0.6);
        const hz2 = f.top - 0.6;
        const ne = nearestExterior(f, hood);
        if (!ne) continue;
        const rr = rectOf(ne.room);
        const out = onSide(rr, ne.side, ne.u, -(OUTER_T + 0.3), OUTER_T);
        hv.seg(f.level, [hood[0], hood[1], f.base + 6.3], [hood[0], hood[1], hz2], 0.6, COLORS.duct, "duct");
        hv.run(f.level, [at(hood, hz2), ...manhattan(hood, out).slice(1).map((p) => at(p, hz2))], 0.6, COLORS.duct, "duct");
        hv.box(f.level, "grille", COLORS.grille, [out[0], out[1], hz2], [1.0, 1.0, 1.0], sideYaw(ne.side));
        fans++;
        continue;
      }
      const ext = exteriorSpot(f, room, 1.2);
      const z = f.top - 1.1;
      if (ext) {
        const p = onSide(r, ext.side, ext.u, 0.05, OUTER_T);
        hv.parts.push({ id: `svc-hvac-ex-${room.id}`, kind: "svc-hvac", sys: "hvac", mat: "grille", level: f.level, color: COLORS.grille,
          c: [p[0], p[1], z], s: [1.0, 1.0, 0.12], shape: "cyl", tiltX: Math.PI / 2, yaw: sideYaw(ext.side) });
      } else {
        const c: P2 = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
        const ne = nearestExterior(f, c);
        if (!ne) continue;
        const out = onSide(rectOf(ne.room), ne.side, ne.u, -(OUTER_T + 0.2), OUTER_T);
        hv.box(f.level, "grille", COLORS.grille, [c[0], c[1], f.top - 0.12], [1.0, 1.0, 0.1]);
        hv.run(f.level, [at(c, f.top - 0.35), ...manhattan(c, out).slice(1).map((p) => at(p, f.top - 0.35))], 0.35, COLORS.duct, "duct");
      }
      fans++;
    }
  }
  summary.hvac.push(`${splits} split AC${splits === 1 ? "" : "s"}${ducted ? ` and ${ducted} ducted` : ""}, about ${tons} ton in all`, `${fans} exhaust fan${fans === 1 ? "" : "s"} / hood duct`);

  // a vertical pipe cut at every floor, so one-floor views only show that floor's piece
  const vsplit = (b: Out, p: P2, za: number, zb: number, r: number, col: string) => {
    const lo = Math.min(za, zb), hi = Math.max(za, zb);
    floors.forEach((f, i) => {
      const f0 = i === 0 ? -Infinity : f.base, f1 = i + 1 < floors.length ? floors[i + 1].base : Infinity;
      const a = Math.max(lo, f0), c = Math.min(hi, f1);
      if (c - a > 0.01) b.seg(f.level, [p[0], p[1], a], [p[0], p[1], c], r, col);
    });
  };

  // ======================================================== POWER
  const meter: P2 = [gate[0] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? 3.2 : 0), gate[1] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? 0 : 3.2)];
  pw.box(-9, "unit", COLORS.meter, [meter[0], meter[1], 4.2], [1.3, 1.3, 1.8]);
  pw.box(-9, "screen", "#20262a", [meter[0] - fr[0] * 0.66, meter[1] - fr[1] * 0.66, 4.5], [0.5, 0.5, 0.4]);
  labels.push({ id: "l-meter", sys: "power", level: g0.level, text: "Electric meter", sub: "K-Electric", pos: [meter[0], meter[1], 6] });
  let boards = 0, lamps = 0, switches = 0, sockets = 0;
  const stair0 = g0.rooms.find((r) => r.type === "stair");
  const riserXY: P2 | null = stair0 ? [stair0.x_ft + INNER_T / 2 + 0.3, stair0.y_ft + INNER_T / 2 + 0.3] : null;
  const dbz = (f: Floor) => f.base + 5.4;
  const dbOf = new Map<number, P2>();
  for (const f of floors) {
    const cz = f.top - 0.22;
    // the board: by the main door on the ground floor, at the stair on the others
    const host = f.level === g0.level && main
      ? f.rooms.find((r) => r.id === (main.from === "outside" ? main.to : main.from)) ?? f.rooms[0]
      : f.rooms.find((r) => r.type === "stair") ?? f.rooms.find((r) => r.type === "passage") ?? f.rooms[0];
    const hr = rectOf(host);
    let spot: { side: Side; u: number } | null = null;
    const target: P2 = f.level === g0.level ? mainPt : riserXY ?? [(hr[0] + hr[2]) / 2, (hr[1] + hr[3]) / 2];
    for (const side of SIDES) for (const [a, b] of freeRuns(f, hr, side, false, 0.5)) {
      if (b - a < 1.6) continue;
      const u = Math.min(Math.max(axisOf(side) === "y" ? target[0] : target[1], a + 0.8), b - 0.8);
      const p = onSide(hr, side, u, 0, INNER_T);
      const d = Math.hypot(p[0] - target[0], p[1] - target[1]);
      if (!spot || d < (spot as { d?: number }).d!) spot = Object.assign({ side, u }, { d });
    }
    if (!spot) continue;
    const t = wallT(f, hr, spot.side, spot.u);
    const db = onSide(hr, spot.side, spot.u, 0.2, t);
    pw.box(f.level, "unit", COLORS.db, [db[0], db[1], dbz(f)], [1.5, 0.4, 2.0], sideYaw(spot.side), host.id);
    const face = onSide(hr, spot.side, spot.u, 0.41, t);
    pw.box(f.level, "tail", "#c0392b", [face[0], face[1], dbz(f) + 0.7], [0.3, 0.03, 0.12], sideYaw(spot.side));
    labels.push({ id: `l-db-${f.level}`, sys: "power", level: f.level, text: "DB (board)", sub: f.level === g0.level ? "main board" : "floor board", pos: [db[0], db[1], dbz(f) + 1.5] });
    boards++;
    const top = onSide(hr, spot.side, spot.u, 0.06, t);
    dbOf.set(f.level, top);
    pw.seg(f.level, [top[0], top[1], dbz(f) + 1], [top[0], top[1], cz], 0.1, COLORS.conduit);
    const ends: P2[] = [];
    // lights
    for (const l of lights.filter((x) => x.level === f.level)) { ends.push([l.x, l.y]); lamps++; }
    // switches by each room door (inside, latch side) and sockets on free walls
    for (const room of f.rooms) {
      const r = rectOf(room);
      if (room.width_ft * room.length_ft < 12) continue;
      const myDoors = doors.filter((d) => d.level === f.level && d.points?.length && d.kind !== "open" && (d.from === room.id || d.to === room.id));
      for (const d of myDoors.slice(0, 2)) {
        const side: Side | null = d.axis === "x" ? (Math.abs(d.line - r[0]) < 0.05 ? "left" : Math.abs(d.line - r[2]) < 0.05 ? "right" : null)
          : (Math.abs(d.line - r[1]) < 0.05 ? "bottom" : Math.abs(d.line - r[3]) < 0.05 ? "top" : null);
        if (!side) continue;
        const [s0, s1] = span(r, side);
        let u = d.hinge === 1 ? d.at_ft - 0.55 : d.at_ft + d.width_ft + 0.55;
        if (u < s0 + 0.4 || u > s1 - 0.4) u = d.hinge === 1 ? d.at_ft + d.width_ft + 0.55 : d.at_ft - 0.55;
        if (u < s0 + 0.4 || u > s1 - 0.4) continue;
        const t2 = wallT(f, r, side, u);
        const sp = onSide(r, side, u, 0.03, t2);
        pw.box(f.level, "unit", COLORS.plate, [sp[0], sp[1], f.base + 4.2], [0.75, 0.06, 0.45], sideYaw(side));
        const cp = onSide(r, side, u, 0.08, t2);
        pw.seg(f.level, [cp[0], cp[1], f.base + 4.45], [cp[0], cp[1], cz], 0.08, COLORS.conduit);
        ends.push(cp); switches++;
      }
      if (WET.has(room.type) || room.type === "stair" || room.type === "passage") continue;
      let n = 0;
      const kitchen = room.type === "kitchen";
      for (const side of SIDES) {
        if (n >= 2) break;
        for (const [a, b] of freeRuns(f, r, side, false, 0.8)) {
          if (n >= 2 || b - a < 0.6) continue;
          const u = (a + b) / 2;
          const t2 = wallT(f, r, side, u);
          const sp = onSide(r, side, u, 0.03, t2);
          const behind = f.items.some((it) => it.room === room.id && !kitchen && Math.abs(sp[0] - it.x) < (Math.abs(Math.sin(it.yaw)) > 0.5 ? it.d : it.w) / 2 + 0.2
            && Math.abs(sp[1] - it.y) < (Math.abs(Math.sin(it.yaw)) > 0.5 ? it.w : it.d) / 2 + 0.2 && it.type !== "bed" && it.type !== "side table");
          if (behind) continue;
          const z = kitchen ? f.base + 3.7 : f.base + 1.2;
          pw.box(f.level, "unit", COLORS.plate, [sp[0], sp[1], z], [0.75, 0.06, 0.45], sideYaw(side));
          const cp = onSide(r, side, u, 0.08, t2);
          pw.seg(f.level, [cp[0], cp[1], z + 0.25], [cp[0], cp[1], cz], 0.08, COLORS.conduit);
          ends.push(cp); sockets++; n++;
        }
      }
    }
    // AC sockets next to each split unit
    for (const p of hv.parts.filter((x) => x.level === f.level && x.mat === "unit" && x.s[2] === 1.0 && x.ref)) {
      ends.push([p.c[0], p.c[1]]);
      pw.seg(f.level, [p.c[0], p.c[1], p.c[2] + 0.5], [p.c[0], p.c[1], cz], 0.08, COLORS.conduit);
    }
    // the riser up the stair to the next board
    if (riserXY && floors.length > 1) ends.push(riserXY);
    drawTree(pw, f.level, top, ends, cz, 0.09, COLORS.conduit);
  }
  // riser between floors, and the cable from the meter to the main board
  if (riserXY && floors.length > 1) {
    vsplit(pw, riserXY, floors[0].top - 0.22, floors[floors.length - 1].top - 0.22, 0.16, COLORS.conduit);
  }
  const db0 = dbOf.get(g0.level);
  if (db0) {
    const ne = nearestExterior(g0, db0);
    if (ne) {
      const rr = rectOf(ne.room);
      const out = onSide(rr, ne.side, ne.u, -(OUTER_T + 0.3), OUTER_T);
      const inn = onSide(rr, ne.side, ne.u, 0.06, OUTER_T);
      const path = ground(meter, out);
      pw.run(-9, [[meter[0], meter[1], 3.3], ...path.map((p) => at(p, 0.15)), [out[0], out[1], g0.base + 1.0]], 0.13, COLORS.conduit);
      pw.run(g0.level, [[out[0], out[1], g0.base + 1.0], at(inn, g0.base + 1.0), ...manhattan(inn, db0).slice(1).map((p) => at(p, g0.base + 1.0)), [db0[0], db0[1], dbz(g0) - 1]], 0.11, COLORS.conduit);
    }
  }
  summary.power.push(`${boards} board${boards === 1 ? "" : "s"} (DB), meter at the gate`, `${lamps} lights, ${switches} switch boards, ${sockets} sockets`);

  // ======================================================== WATER
  const tank = sc.parts.find((p) => p.kind === "tank");
  const taps: { f: Floor; p: P2; z: number; hot: boolean; what: string }[] = [];
  for (const f of floors) for (const it of f.items) {
    const back = (x: number) => toPlan(it, x, -it.d / 2 - 0.05);
    if (it.type === "wc") taps.push({ f, p: back(0.45), z: f.base + 2.3, hot: false, what: "WC" });
    if (it.type === "basin") { taps.push({ f, p: back(-0.3), z: f.base + 2.9, hot: false, what: "basin" }); taps.push({ f, p: back(0.3), z: f.base + 2.9, hot: true, what: "basin" }); }
    if (it.type === "shower") { taps.push({ f, p: back(-0.25), z: f.base + 4.0, hot: false, what: "shower" }); taps.push({ f, p: back(0.25), z: f.base + 4.0, hot: true, what: "shower" }); }
    if (it.type === "counter" && it.sink) {
      const m = (it.sink[0] + it.sink[1]) / 2;
      taps.push({ f, p: back(m - 0.25), z: f.base + 3.2, hot: false, what: "sink" }); taps.push({ f, p: back(m + 0.25), z: f.base + 3.2, hot: true, what: "sink" });
    }
  }
  if (taps.length) {
    // the down-take: from the tank (or the street line) down the stair corner
    const stairRoom = floors.map((f) => f.rooms.find((r) => r.type === "stair")).find(Boolean);
    const riser: P2 = stairRoom ? [stairRoom.x_ft + stairRoom.width_ft - INNER_T / 2 - 0.35, stairRoom.y_ft + INNER_T / 2 + 0.35]
      : [(footprint[0][0] + footprint[0][2]) / 2, (footprint[0][1] + footprint[0][3]) / 2];
    const hotRiser: P2 = [riser[0] - 0.4, riser[1]];
    const top = floors[floors.length - 1];
    const wet = floors.filter((f) => taps.some((t) => t.f === f));
    const lowZ = wet[0].top - 0.6;
    if (tank) {
      const tz = tank.c[2] - tank.s[2] / 2;
      wa.run(sc.roofLevel, [[tank.c[0], tank.c[1], tz + 0.4], [tank.c[0] + tank.s[0] / 2 + 0.3, tank.c[1], tz + 0.4], [tank.c[0] + tank.s[0] / 2 + 0.3, tank.c[1], tz - 0.2],
        ...manhattan([tank.c[0] + tank.s[0] / 2 + 0.3, tank.c[1]], riser).slice(1).map((p) => at(p, tz - 0.2))], 0.16, COLORS.cold);
      vsplit(wa, riser, tz - 0.2, lowZ, 0.16, COLORS.cold);
      // a gas geyser on the roof feeds the hot riser
      const gz = sc.roofZ;
      const gp: P2 = [hotRiser[0], hotRiser[1] - 1.2];
      wa.box(sc.roofLevel, "unit", COLORS.geyser, [gp[0], gp[1], gz + 2.6], [1.6, 1.6, 3.6]);
      wa.run(sc.roofLevel, [[gp[0], gp[1], gz + 0.6], [gp[0], gp[1], gz + 0.3], at(hotRiser, gz + 0.3)], 0.13, COLORS.hot);
      vsplit(wa, hotRiser, gz + 0.3, lowZ - 0.3, 0.13, COLORS.hot);
      labels.push({ id: "l-tank", sys: "water", level: sc.roofLevel, text: "Overhead tank", sub: input.services?.overhead_tank_gal ? `${input.services.overhead_tank_gal} gal` : "", pos: [tank.c[0], tank.c[1], tz + tank.s[2] + 1] });
      labels.push({ id: "l-geyser", sys: "water", level: sc.roofLevel, text: "Geyser", sub: "hot water", pos: [gp[0], gp[1], gz + 5] });
    } else {
      // no tank: the city line comes in at the gate
      const ne = nearestExterior(g0, riser);
      if (ne) {
        const out = onSide(rectOf(ne.room), ne.side, ne.u, -(OUTER_T + 0.3), OUTER_T);
        wa.run(-9, [...ground(road, out).map((p) => at(p, 0.2)), [out[0], out[1], g0.top - 0.6]], 0.16, COLORS.cold);
      }
      vsplit(wa, riser, g0.top - 0.6, top.top - 0.6, 0.16, COLORS.cold);
    }
    for (const f of wet) {
      const mine = taps.filter((t) => t.f === f);
      const cz = f.top - 0.6, hz = f.top - 0.9;
      drawTree(wa, f.level, riser, mine.filter((t) => !t.hot).map((t) => t.p), cz, 0.12, COLORS.cold);
      if (tank && mine.some((t) => t.hot)) drawTree(wa, f.level, hotRiser, mine.filter((t) => t.hot).map((t) => t.p), hz, 0.11, COLORS.hot);
      for (const t of mine) {
        const z = t.hot ? hz : cz;
        if (t.hot && !tank) continue;
        wa.seg(f.level, [t.p[0], t.p[1], z], [t.p[0], t.p[1], t.z], 0.09, t.hot ? COLORS.hot : COLORS.cold);
        wa.ball(f.level, "#c9ccce", [t.p[0], t.p[1], t.z], 0.2, "steel");
      }
    }
    summary.water.push(tank ? `Overhead tank${input.services?.overhead_tank_gal ? ` ${input.services.overhead_tank_gal} gal` : ""}, riser down the stair, geyser on the roof` : "City line at the gate (no overhead tank in Services)",
      `${taps.filter((t) => !t.hot).length} cold and ${tank ? taps.filter((t) => t.hot).length : 0} hot water points`);
  }

  // ======================================================== DRAINAGE
  const stacks: { p: P2; out: P2; top: number; side: Side }[] = [];
  let points = 0;
  for (const f of floors) {
    const byRoom = new Map<string, { p: P2; z: number }[]>();
    for (const it of f.items) {
      let p: P2 | null = null, z = f.base + 0.2;
      if (it.type === "wc") { p = toPlan(it, 0, -it.d / 2 + 1.1); }
      else if (it.type === "basin") { p = toPlan(it, 0, -it.d / 2 - 0.05); z = f.base + 1.6; }
      else if (it.type === "shower") p = [it.x, it.y];
      else if (it.type === "counter" && it.sink) { p = toPlan(it, (it.sink[0] + it.sink[1]) / 2, -it.d / 2 - 0.05); z = f.base + 2.0; }
      if (!p) continue;
      const list = byRoom.get(it.room) ?? [];
      list.push({ p, z });
      byRoom.set(it.room, list);
      points++;
    }
    const fz = f.base + 0.22;
    for (const [rid, outs] of byRoom) {
      const room = f.rooms.find((r) => r.id === rid);
      if (!room) continue;
      const r = rectOf(room);
      const cx = outs.reduce((s, o) => s + o.p[0], 0) / outs.length, cy = outs.reduce((s, o) => s + o.p[1], 0) / outs.length;
      let ext: { r: Rect; side: Side; u: number } | null = null;
      // the stack runs down to the ground, so it must be clear of the floors below too
      const below = floors.filter((g) => g.level < f.level);
      const own = exteriorSpot(f, room, 0.8, [cx, cy], below);
      if (own) ext = { r, side: own.side, u: own.u };
      else { const ne = nearestExterior(f, [cx, cy], below); if (ne) ext = { r: rectOf(ne.room), side: ne.side, u: ne.u }; }
      if (!ext) continue;
      let sp = onSide(ext.r, ext.side, ext.u, -(OUTER_T + 0.3), OUTER_T);
      // use a stack already there (a bath above a bath)
      const same = stacks.find((s) => s.side === ext!.side && Math.hypot(s.p[0] - sp[0], s.p[1] - sp[1]) < 4);
      if (same) { sp = same.p; same.top = Math.max(same.top, f.base); }
      else stacks.push({ p: sp, out: onSide(ext.r, ext.side, ext.u, -(OUTER_T + 2.2), OUTER_T), top: f.base, side: ext.side });
      const inn: P2 = axisOf(ext.side) === "y" ? [sp[0], onSide(ext.r, ext.side, 0, 0.1, OUTER_T)[1]] : [onSide(ext.r, ext.side, 0, 0.1, OUTER_T)[0], sp[1]];
      drawTree(dr, f.level, inn, outs.map((o) => o.p), fz, 0.17, COLORS.drain);
      dr.seg(f.level, at(inn, fz), at(sp, fz), 0.2, COLORS.drain);
      for (const o of outs) if (o.z > fz + 0.05) dr.seg(f.level, at(o.p, o.z), at(o.p, fz), 0.13, COLORS.drain);
    }
  }
  if (stacks.length) {
    const ventTop = sc.roofZ + 3.5;
    const manholes: P2[] = [];
    for (const s of stacks) {
      // one piece per floor, so a one-floor view shows only that floor's part of the stack
      floors.forEach((f, i) => {
        const z0 = i === 0 ? 0.3 : f.base, z1 = i + 1 < floors.length ? floors[i + 1].base : ventTop;
        dr.seg(f.level, [s.p[0], s.p[1], z0], [s.p[0], s.p[1], z1], 0.33, COLORS.drain);
      });
      dr.box(floors[floors.length - 1].level, "pipe", "#5c4632", [s.p[0], s.p[1], ventTop + 0.15], [0.45, 0.45, 0.3]);
      dr.run(-9, [[s.p[0], s.p[1], 0.3], at(s.p, 0.12), at(s.out, 0.12)], 0.3, COLORS.drain);
      dr.box(-9, "concrete", COLORS.manhole, [s.out[0], s.out[1], 0.12], [2, 2, 0.26]);
      dr.box(-9, "steel", "#3e3f40", [s.out[0], s.out[1], 0.27], [1.4, 1.4, 0.04]);
      manholes.push(s.out);
    }
    // the sewer line: every manhole to the road through the yard
    const sewer: P2 = [gate[0] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? -3 : 0), gate[1] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? 0 : -3)];
    const lastOut: P2 = [sewer[0] + fr[0] * 6, sewer[1] + fr[1] * 6];
    for (const m of manholes) dr.run(-9, ground(m, sewer).map((p) => at(p, 0.1)), 0.3, COLORS.drain);
    dr.run(-9, [at(sewer, 0.1), at(lastOut, 0.1)], 0.36, COLORS.drain);
    labels.push({ id: "l-sewer", sys: "drain", level: g0.level, text: "To the sewer", sub: "", pos: [lastOut[0], lastOut[1], 2] });
    summary.drain.push(`${stacks.length} stack${stacks.length === 1 ? "" : "s"} on the outside wall, vent above the roof`, `${points} fixture drains, ${manholes.length} manhole${manholes.length === 1 ? "" : "s"} to the sewer`);
  }

  // ======================================================== GAS
  const hobs = floors.flatMap((f) => f.items.filter((i) => i.type === "counter" && i.stove).map((it) => ({ f, it })));
  if (hobs.length) {
    const gm: P2 = [gate[0] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? -1.8 : 0), gate[1] + (Math.abs(fr[1]) >= Math.abs(fr[0]) ? 0 : -1.8)];
    gs.box(-9, "unit", "#c9b25a", [gm[0], gm[1], 2.8], [1.2, 0.8, 1.4]);
    labels.push({ id: "l-gasmeter", sys: "gas", level: g0.level, text: "Gas meter", sub: "SSGC", pos: [gm[0], gm[1], 4.4] });
    for (const { f, it } of hobs) {
      const sx = (it.stove![0] + it.stove![1]) / 2;
      const hob = toPlan(it, sx + 0.8, -it.d / 2 - 0.05);
      const ne = nearestExterior(f, hob);
      if (!ne) continue;
      const rr = rectOf(ne.room);
      const out = onSide(rr, ne.side, ne.u, -(OUTER_T + 0.15), OUTER_T);
      const inn = onSide(rr, ne.side, ne.u, 0.05, OUTER_T);
      const z1 = f.base + 2.4;
      gs.run(-9, [[gm[0], gm[1], 2.2], ...ground(gm, out).map((p) => at(p, 1.0)), [out[0], out[1], z1]], 0.1, COLORS.gas);
      gs.run(f.level, [[out[0], out[1], z1], at(inn, z1), ...manhattan(inn, hob).slice(1).map((p) => at(p, z1)), [hob[0], hob[1], f.base + 2.95]], 0.09, COLORS.gas);
      gs.box(f.level, "unit", "#d9b52a", [hob[0], hob[1], z1 + 0.25], [0.25, 0.25, 0.25]);
    }
    summary.gas.push(`Gas meter at the gate, ${hobs.length} kitchen hob${hobs.length === 1 ? "" : "s"}`);
  }
  return { parts: [...hv.parts, ...pw.parts, ...wa.parts, ...dr.parts, ...gs.parts], labels, summary };
}
