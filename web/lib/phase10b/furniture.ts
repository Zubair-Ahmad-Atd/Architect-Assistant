// Phase 10B: furniture and fittings drawn in the 2D plan (and placed in the 3D model), so a
// room reads as what it is: a bed in a bedroom, WC and basin in a toilet, a counter with sink
// and stove in the kitchen, a sofa set, a dining table, a car in the porch.
// Only a drawing aid: nothing here is sent to the server or checked by the rules.
//
// Each piece is put against a wall that has no door on it, clear of every door's swing and
// the 3 ft in front of the door, and inside the room. If no wall works, the piece is left out.

import type { PlanRoom } from "@/lib/phase5/plan";
import { doorSwing, rectOf, type Door, type Win } from "@/lib/phase9/drawing";

export type Rect = [number, number, number, number];     // x0, y0, x1, y1 (feet)

export type Shape =
  | { k: "rect"; r: Rect; rx?: number; fill?: "soft" | "white" | "dark" | "glass" | "green" }
  | { k: "circle"; c: [number, number]; r: number; fill?: "soft" | "white" | "dark" }
  | { k: "ellipse"; c: [number, number]; rx: number; ry: number }
  | { k: "line"; a: [number, number]; b: [number, number] };

export type Piece = {
  room: string;
  what: string;                 // bed, sofa, wc, basin, counter, stove, sink, table, chair, car, shower, ...
  box: Rect;                    // footprint (for tests and for the 3D model)
  height: number;               // ft, for the 3D model
  shapes: Shape[];              // how it looks in 2D
};

type Wall = "bottom" | "top" | "left" | "right";
const WALLS: Wall[] = ["top", "left", "right", "bottom"];
const CLEAR = 0.08;             // gap between furniture and the wall face

const overlap = (a: Rect, b: Rect, m = 0) => a[0] < b[2] - m && b[0] < a[2] - m && a[1] < b[3] - m && b[1] < a[3] - m;
const inside = (a: Rect, b: Rect) => a[0] >= b[0] - 1e-6 && a[1] >= b[1] - 1e-6 && a[2] <= b[2] + 1e-6 && a[3] <= b[3] + 1e-6;

/** Areas the furniture must keep clear of: every door swing and 3 ft in front of each door. */
export function keepClear(room: PlanRoom, doors: Door[]): Rect[] {
  const [x0, y0, x1, y1] = rectOf(room);
  const out: Rect[] = [];
  for (const d of doors) {
    if (!d.points.length) continue;
    const onRoom = d.axis === "x" ? (Math.abs(d.line - x0) < 1e-3 || Math.abs(d.line - x1) < 1e-3) && d.at_ft < y1 && d.at_ft + d.width_ft > y0
      : (Math.abs(d.line - y0) < 1e-3 || Math.abs(d.line - y1) < 1e-3) && d.at_ft < x1 && d.at_ft + d.width_ft > x0;
    if (!onRoom) continue;
    const depth = Math.max(d.width_ft, 3) + 0.3;
    const into = d.axis === "x" ? (Math.abs(d.line - x0) < 1e-3 ? 1 : -1) : (Math.abs(d.line - y0) < 1e-3 ? 1 : -1);
    const a = d.at_ft - 0.3, b = d.at_ft + d.width_ft + 0.3;
    const lo = Math.min(d.line, d.line + into * depth), hi = Math.max(d.line, d.line + into * depth);
    out.push(d.axis === "x" ? [lo, a, hi, b] : [a, lo, b, hi]);
    const g = doorSwing(d);
    if (g) {
      const xs = [g.hinge[0], g.tip[0], g.jamb[0]], ys = [g.hinge[1], g.tip[1], g.jamb[1]];
      out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
  }
  return out;
}

/** Wall faces that have a door on them (pieces should not stand there). */
function doorWalls(room: PlanRoom, doors: Door[]): Set<Wall> {
  const [x0, y0, x1, y1] = rectOf(room);
  const s = new Set<Wall>();
  for (const d of doors) {
    if (!d.points.length) continue;
    if (d.axis === "x" && d.at_ft < y1 && d.at_ft + d.width_ft > y0) {
      if (Math.abs(d.line - x0) < 1e-3) s.add("left");
      if (Math.abs(d.line - x1) < 1e-3) s.add("right");
    }
    if (d.axis === "y" && d.at_ft < x1 && d.at_ft + d.width_ft > x0) {
      if (Math.abs(d.line - y0) < 1e-3) s.add("bottom");
      if (Math.abs(d.line - y1) < 1e-3) s.add("top");
    }
  }
  return s;
}

/** Inner faces of the room (walls are drawn half inside each room). */
function innerRect(room: PlanRoom, t = 0.2): Rect {
  const [x0, y0, x1, y1] = rectOf(room);
  return [x0 + t, y0 + t, x1 - t, y1 - t];
}

/** A w (along the wall) x d (out from the wall) box against wall `wall`, `pos` 0..1 along it. */
function against(inner: Rect, wall: Wall, w: number, d: number, pos = 0.5): Rect {
  const [x0, y0, x1, y1] = inner;
  if (wall === "bottom" || wall === "top") {
    const a = x0 + CLEAR + (x1 - x0 - w - 2 * CLEAR) * pos;
    return wall === "bottom" ? [a, y0 + CLEAR, a + w, y0 + CLEAR + d] : [a, y1 - CLEAR - d, a + w, y1 - CLEAR];
  }
  const a = y0 + CLEAR + (y1 - y0 - w - 2 * CLEAR) * pos;
  return wall === "left" ? [x0 + CLEAR, a, x0 + CLEAR + d, a + w] : [x1 - CLEAR - d, a, x1 - CLEAR, a + w];
}

const wallLen = (inner: Rect, wall: Wall) => (wall === "bottom" || wall === "top" ? inner[2] - inner[0] : inner[3] - inner[1]);
const opposite: Record<Wall, Wall> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** Local frame of a wall: u along it, v out into the room. */
function frame(box: Rect, wall: Wall) {
  const [x0, y0, x1, y1] = box;
  return (u: number, v: number): [number, number] => {
    switch (wall) {
      case "bottom": return [x0 + u, y0 + v];
      case "top": return [x1 - u, y1 - v];
      case "left": return [x0 + v, y1 - u];
      default: return [x1 - v, y0 + u];
    }
  };
}
const R = (a: [number, number], b: [number, number]): Rect =>
  [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];

type Ctx = { room: PlanRoom; inner: Rect; clear: Rect[]; doorSides: Set<Wall>; placed: Rect[]; windows: Win[] };

function free(ctx: Ctx, box: Rect, margin = 0): boolean {
  return inside(box, ctx.inner) && !ctx.clear.some((c) => overlap(box, c)) && !ctx.placed.some((p) => overlap(box, p, -margin));
}

/** Try every wall (no-door walls first) and a few spots along it. */
function placeAgainst(ctx: Ctx, w: number, d: number, prefer: Wall[] = WALLS, spots = [0.5, 0.2, 0.8, 0, 1],
  front = 0): { box: Rect; wall: Wall } | null {
  const order = [...prefer.filter((x) => !ctx.doorSides.has(x)), ...prefer.filter((x) => ctx.doorSides.has(x))];
  for (const wall of order) {
    if (wallLen(ctx.inner, wall) < w + 2 * CLEAR) continue;
    for (const pos of spots) {
      const box = against(ctx.inner, wall, w, d, pos);
      // `front`: keep this much free in front of the piece too (to sit, to open the WC lid ...)
      const f = frame(box, wall);
      const reach = front ? R(f(0, 0), f(w, d + front)) : box;
      if (free(ctx, box) && (!front || !ctx.clear.some((c) => overlap(reach, c)))) return { box, wall };
    }
  }
  return null;
}

function add(ctx: Ctx, out: Piece[], what: string, box: Rect, height: number, shapes: Shape[]) {
  ctx.placed.push(box);
  out.push({ room: ctx.room.id, what, box, height, shapes });
}

// --------------------------------------------------------------------------- pieces
function bed(ctx: Ctx, out: Piece[]) {
  const [x0, y0, x1, y1] = ctx.inner;
  const minSide = Math.min(x1 - x0, y1 - y0);
  const bw = minSide >= 11 ? 6 : minSide >= 9 ? 5 : 3.5, bl = 6.75;
  // headboard on the wall facing the door, else the longest free wall
  const opp = [...ctx.doorSides].map((s) => opposite[s]).filter((s) => !ctx.doorSides.has(s));
  const p = placeAgainst(ctx, bw, bl, [...opp, ...WALLS], [0.5, 0.35, 0.65], 0);
  if (!p) return;
  const f = frame(p.box, p.wall);
  const shapes: Shape[] = [
    { k: "rect", r: p.box, rx: 0.15, fill: "white" },
    { k: "rect", r: R(f(0, 0), f(bw, 0.35)), fill: "dark" },                       // headboard
    { k: "line", a: f(0, 2.2), b: f(bw, 2.2) },                                    // blanket fold
    { k: "line", a: f(0, 2.2), b: f(bw * 0.35, 1.6) },
  ];
  const pw = bw >= 5 ? bw / 2 - 0.35 : bw - 0.7;
  for (let i = 0; i < (bw >= 5 ? 2 : 1); i++) {
    const u0 = 0.25 + i * (pw + 0.2);
    shapes.push({ k: "rect", r: R(f(u0, 0.5), f(u0 + pw, 1.7)), rx: 0.25, fill: "soft" });
  }
  add(ctx, out, "bed", p.box, 2, shapes);
  // side tables when there is room
  for (const u of [-1.7, bw + 0.2]) {
    const b = R(f(u, 0), f(u + 1.5, 1.5));
    if (free(ctx, b, 0)) add(ctx, out, "side table", b, 1.8, [{ k: "rect", r: b, fill: "white" }, { k: "circle", c: f(u + 0.75, 0.75), r: 0.35 }]);
  }
  // wardrobe 2 ft deep on another wall
  const wl = Math.min(6, Math.max(...WALLS.map((wl) => wallLen(ctx.inner, wl))) - 2);
  if (wl >= 4) {
    const wd = placeAgainst(ctx, wl, 2, WALLS.filter((x) => x !== p.wall), [0.5, 0, 1], 2.5);
    if (wd) {
      const g = frame(wd.box, wd.wall);
      add(ctx, out, "wardrobe", wd.box, 7, [{ k: "rect", r: wd.box, fill: "white" }, { k: "line", a: g(wl / 2, 0), b: g(wl / 2, 2) },
        { k: "line", a: g(0, 2), b: g(wl, 0) }]);
    }
  }
}

function sofaSet(ctx: Ctx, out: Piece[], formal: boolean) {
  const [x0, y0, x1, y1] = ctx.inner;
  const len = Math.max(x1 - x0, y1 - y0);
  const sw = Math.min(7.5, Math.max(5, len * 0.45)), sd = 2.8;
  const p = placeAgainst(ctx, sw, sd, WALLS, [0.5, 0.3, 0.7, 0.1, 0.9], 4);
  if (!p) return;
  const f = frame(p.box, p.wall);
  const seats = Math.max(2, Math.round((sw - 1) / 2.1));
  const shapes: Shape[] = [{ k: "rect", r: p.box, rx: 0.3, fill: "white" }, { k: "rect", r: R(f(0, 0), f(sw, 0.7)), fill: "soft" },
    { k: "rect", r: R(f(0, 0), f(0.6, sd)), fill: "soft" }, { k: "rect", r: R(f(sw - 0.6, 0), f(sw, sd)), fill: "soft" }];
  for (let i = 1; i < seats; i++) {
    const u = 0.6 + ((sw - 1.2) * i) / seats;
    shapes.push({ k: "line", a: f(u, 0.7), b: f(u, sd) });
  }
  add(ctx, out, "sofa", p.box, 2.8, shapes);
  // coffee table in front
  const tw = Math.min(4, sw - 2), tb = R(f((sw - tw) / 2, sd + 1.2), f((sw + tw) / 2, sd + 3.2));
  if (free(ctx, tb)) add(ctx, out, "table", tb, 1.5, [{ k: "rect", r: tb, rx: 0.2, fill: "white" }]);
  // two armchairs facing each other at the ends (drawing room) or a TV unit opposite (lounge)
  if (formal) {
    for (const u of [-3.1, sw + 0.4]) {
      const b = R(f(u, sd + 1.0), f(u + 2.7, sd + 3.7));
      if (free(ctx, b)) {
        const shapesA: Shape[] = [{ k: "rect", r: b, rx: 0.3, fill: "white" }];
        add(ctx, out, "armchair", b, 2.8, shapesA);
      }
    }
  } else {
    const tv = placeAgainst(ctx, Math.min(5, sw), 1.4, [opposite[p.wall]], [0.5, 0.3, 0.7], 2);
    if (tv) {
      const g = frame(tv.box, tv.wall);
      add(ctx, out, "tv unit", tv.box, 1.8, [{ k: "rect", r: tv.box, fill: "white" },
        { k: "rect", r: R(g(0.6, 0.15), g(Math.min(5, sw) - 0.6, 0.35)), fill: "dark" }]);
    }
  }
}

function dining(ctx: Ctx, out: Piece[]) {
  const [x0, y0, x1, y1] = ctx.inner;
  const W = x1 - x0, L = y1 - y0;
  const alongX = W >= L;
  const long = Math.max(W, L), short = Math.min(W, L);
  const tl = long >= 13 ? 6 : long >= 10 ? 5 : 4, tw = short >= 10 ? 3.5 : 3;
  if (tl + 3.5 > long || tw + 3.5 > short) return;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const t: Rect = alongX ? [cx - tl / 2, cy - tw / 2, cx + tl / 2, cy + tw / 2] : [cx - tw / 2, cy - tl / 2, cx + tw / 2, cy + tl / 2];
  if (!free(ctx, t)) return;
  const shapes: Shape[] = [{ k: "rect", r: t, rx: 0.2, fill: "white" }];
  const n = Math.max(1, Math.floor(tl / 2));
  const chairs: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const u = -tl / 2 + (tl / n) * (i + 0.5);
    for (const side of [-1, 1]) {
      const v0 = side * (tw / 2 + 0.25), v1 = side * (tw / 2 + 1.65);
      const [a, b] = alongX ? [[cx + u - 0.7, cy + v0], [cx + u + 0.7, cy + v1]] : [[cx + v0, cy + u - 0.7], [cx + v1, cy + u + 0.7]];
      chairs.push(R(a as [number, number], b as [number, number]));
    }
  }
  for (const side of [-1, 1]) {
    const v0 = side * (tl / 2 + 0.25), v1 = side * (tl / 2 + 1.65);
    const [a, b] = alongX ? [[cx + v0, cy - 0.7], [cx + v1, cy + 0.7]] : [[cx - 0.7, cy + v0], [cx + 0.7, cy + v1]];
    chairs.push(R(a as [number, number], b as [number, number]));
  }
  const ok = chairs.filter((c) => free(ctx, c));
  for (const c of ok) shapes.push({ k: "rect", r: c, rx: 0.2, fill: "soft" });
  const all: Rect = [Math.min(t[0], ...ok.map((c) => c[0])), Math.min(t[1], ...ok.map((c) => c[1])),
    Math.max(t[2], ...ok.map((c) => c[2])), Math.max(t[3], ...ok.map((c) => c[3]))];
  add(ctx, out, "dining table", all, 2.5, shapes);
}

function kitchen(ctx: Ctx, out: Piece[]) {
  const d = 2;
  // the longest wall with no door (the window wall is fine: the sink goes there)
  const walls = [...WALLS].sort((a, b) => wallLen(ctx.inner, b) - wallLen(ctx.inner, a));
  const main = walls.find((w) => !ctx.doorSides.has(w) && wallLen(ctx.inner, w) >= 4);
  if (!main) return;
  let len = wallLen(ctx.inner, main) - 2 * CLEAR;
  let box = against(ctx.inner, main, len, d, 0.5);
  while (len > 4 && !free(ctx, box)) { len -= 0.5; box = against(ctx.inner, main, len, d, 0); if (!free(ctx, box)) box = against(ctx.inner, main, len, d, 1); }
  if (!free(ctx, box)) return;
  const f = frame(box, main);
  const shapes: Shape[] = [{ k: "rect", r: box, fill: "white" }];
  // stove (4 burners) and sink
  const st = Math.min(len - 0.3, 2.6);
  shapes.push({ k: "rect", r: R(f(0.3, 0.2), f(0.3 + st, 1.8)), fill: "white" });
  for (const [u, v] of [[0.95, 0.6], [st - 0.35, 0.6], [0.95, 1.4], [st - 0.35, 1.4]]) shapes.push({ k: "circle", c: f(u, v), r: 0.28 });
  if (len >= 5.5) {
    const s0 = len - 3.0;
    shapes.push({ k: "rect", r: R(f(s0, 0.3), f(s0 + 2.4, 1.7)), rx: 0.2, fill: "white" });
    shapes.push({ k: "circle", c: f(s0 + 1.2, 1.0), r: 0.12 });
  }
  add(ctx, out, "counter", box, 2.8, shapes);
  // L return on a side wall, if free
  for (const side of WALLS.filter((w) => w !== main && w !== opposite[main] && !ctx.doorSides.has(w))) {
    const l = Math.min(wallLen(ctx.inner, side) - d - 3, 6);
    if (l < 2.5) continue;
    for (const pos of [0, 1]) {
      const b = against(ctx.inner, side, l, d, pos);
      if (free(ctx, b)) { add(ctx, out, "counter", b, 2.8, [{ k: "rect", r: b, fill: "white" }]); return; }
    }
  }
}

function toilet(ctx: Ctx, out: Piece[]) {
  // WC: 1.6 wide, 2.4 deep, with 1.8 ft free in front
  const wc = placeAgainst(ctx, 1.7, 2.4, WALLS, [1, 0, 0.5], 1.6);
  if (wc) {
    const f = frame(wc.box, wc.wall);
    add(ctx, out, "wc", wc.box, 2.6, [
      { k: "rect", r: R(f(0.1, 0), f(1.6, 0.65)), rx: 0.1, fill: "white" },
      { k: "ellipse", c: f(0.85, 1.55), rx: 0.62, ry: 0.85 },
    ]);
    const e = out[out.length - 1].shapes[1] as { k: "ellipse"; rx: number; ry: number };
    if (wc.wall === "left" || wc.wall === "right") { const t = e.rx; e.rx = e.ry; e.ry = t; }
  }
  // basin 1.8 x 1.4
  const bs = placeAgainst(ctx, 1.8, 1.4, WALLS, [0, 1, 0.5], 1.5);
  if (bs) {
    const f = frame(bs.box, bs.wall);
    const e: Shape = { k: "ellipse", c: f(0.9, 0.7), rx: 0.6, ry: 0.42 };
    if (bs.wall === "left" || bs.wall === "right") { e.rx = 0.42; e.ry = 0.6; }
    add(ctx, out, "basin", bs.box, 2.8, [{ k: "rect", r: bs.box, rx: 0.1, fill: "white" }, e]);
  }
  // shower in a corner when the bath is big enough
  if (ctx.room.type !== "wc" && ctx.room.width_ft * ctx.room.length_ft >= 30) {
    const sh = placeAgainst(ctx, 3, 3, WALLS, [0, 1], 0);
    if (sh) add(ctx, out, "shower", sh.box, 0.1, [{ k: "rect", r: sh.box, fill: "glass" },
      { k: "line", a: [sh.box[0], sh.box[1]], b: [sh.box[2], sh.box[3]] }, { k: "line", a: [sh.box[0], sh.box[3]], b: [sh.box[2], sh.box[1]] },
      { k: "circle", c: [(sh.box[0] + sh.box[2]) / 2, (sh.box[1] + sh.box[3]) / 2], r: 0.15 }]);
  }
}

function car(ctx: Ctx, out: Piece[]) {
  const [x0, y0, x1, y1] = ctx.inner;
  const W = x1 - x0, L = y1 - y0;
  const along = L >= W ? "y" : "x";
  const cw = 6, cl = 14.5;
  if (Math.max(W, L) < cl + 0.3 || Math.min(W, L) < cw + 0.3) return;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const b: Rect = along === "y" ? [cx - cw / 2, cy - cl / 2, cx + cw / 2, cy + cl / 2] : [cx - cl / 2, cy - cw / 2, cx + cl / 2, cy + cw / 2];
  const ws: Rect = along === "y" ? [b[0] + 0.6, cy + 1.6, b[2] - 0.6, cy + 3.4] : [cx + 1.6, b[1] + 0.6, cx + 3.4, b[3] - 0.6];
  add(ctx, out, "car", b, 4.8, [{ k: "rect", r: b, rx: 1.1, fill: "white" }, { k: "rect", r: ws, rx: 0.3, fill: "glass" },
    { k: "rect", r: along === "y" ? [b[0] + 0.7, cy - 3.2, b[2] - 0.7, cy + 1.4] : [cx - 3.2, b[1] + 0.7, cx + 1.4, b[3] - 0.7], rx: 0.4 }]);
}

function prayer(ctx: Ctx, out: Piece[]) {
  const p = placeAgainst(ctx, 2.2, 4, WALLS, [0.5], 0);
  if (p) add(ctx, out, "prayer mat", p.box, 0.02, [{ k: "rect", r: p.box, rx: 0.1, fill: "green" }]);
}

function store(ctx: Ctx, out: Piece[]) {
  const p = placeAgainst(ctx, Math.min(6, wallLen(ctx.inner, "top") - 0.4), 1.5, WALLS, [0.5, 0, 1], 0);
  if (!p) return;
  const f = frame(p.box, p.wall);
  const w = p.wall === "top" || p.wall === "bottom" ? p.box[2] - p.box[0] : p.box[3] - p.box[1];
  add(ctx, out, "shelves", p.box, 7, [{ k: "rect", r: p.box, fill: "white" }, { k: "line", a: f(0, 0.75), b: f(w, 0.75) }]);
}

/** All the furniture of one floor. */
export function furnish(rooms: PlanRoom[], doors: Door[], windows: Win[] = []): Piece[] {
  const out: Piece[] = [];
  for (const room of rooms) {
    const ds = doors.filter((d) => d.points.length);
    const ctx: Ctx = { room, inner: innerRect(room), clear: keepClear(room, ds), doorSides: doorWalls(room, ds), placed: [],
      windows: windows.filter((w) => w.room === room.id) };
    switch (room.type) {
      case "bedroom": case "servant": bed(ctx, out); break;
      case "lounge": case "living": sofaSet(ctx, out, false); break;
      case "drawing": sofaSet(ctx, out, true); break;
      case "dining": dining(ctx, out); break;
      case "kitchen": kitchen(ctx, out); break;
      case "bath": case "bath_wc": case "wc": toilet(ctx, out); break;
      case "porch": case "garage": car(ctx, out); break;
      case "prayer": prayer(ctx, out); break;
      case "store": case "laundry": store(ctx, out); break;
      default: break;
    }
  }
  return out;
}
