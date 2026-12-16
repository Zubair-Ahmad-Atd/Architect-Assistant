// Phase 10B: plain helpers for the architect-style 2D plan editor (no React, no browser), so
// vitest can test them. Plan feet, y pointing up, the same as lib/phase9/drawing.ts.
//
//  - room labels that fit their room (name, size, area), with short names for tiny rooms
//  - dimension strings whose texts never sit on top of each other
//  - door and window tags (D1, W1 ...) and a schedule, in a fixed order
//  - which wall a point is on (for dragging walls and for the add-door / add-window tools)
//  - where a new door or window would go (the ghost shown before you click)
//  - stair treads with the "UP" arrow, column grid bubbles, scale bar, north arrow
//  - zoom and pan of the view box

import type { PlanRoom } from "@/lib/phase5/plan";
import {
  chain, fmtFt, rectOf, sideLine, wallPieces, type Axis, type Door, type Drawing, type Side, type Win, type WallPiece,
} from "@/lib/phase9/drawing";

export const OUTER_T = 0.75;          // 9 in brick (same as the PDF)
export const INNER_T = 0.375;         // 4.5 in partition
const EPS = 1e-6;

// --------------------------------------------------------------------------- room labels
export const ROOM_SHORT: Record<string, string> = {
  bedroom: "BED", bath: "BATH", bath_wc: "BATH", wc: "WC", kitchen: "KITCHEN", lounge: "LOUNGE", living: "LIVING",
  drawing: "DRAWING", dining: "DINING", passage: "LOBBY", stair: "STAIR", store: "STORE", servant: "SERVANT",
  porch: "PORCH", garage: "GARAGE", laundry: "LAUNDRY", prayer: "PRAYER", other: "",
};

/** Rough width of a line of text (bold capitals ~0.64 em, normal ~0.56 em). */
export const textWidth = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.64 : 0.56);

export type RoomLabel = {
  id: string; x: number; y: number;          // centre, plan feet
  name: string; size: string; area: string;
  fs: number;                                // name font size (ft); size and area lines are smaller
  lines: 1 | 2 | 3;                          // how many of name / size / area fit
};

export function roomName(r: PlanRoom): string {
  return (r.name ?? r.type).toUpperCase();
}

export const isCupboard = (r: PlanRoom) => r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup");

/** The label of a room, made to fit inside it: full name if it fits, the name without the
 * "(...)" part, then a short name; the size and area lines are dropped when the room is low. */
export function roomLabel(r: PlanRoom, maxFs = 1.0, minFs = 0.42): RoomLabel | null {
  if (isCupboard(r)) return null;
  const w = r.width_ft - 1.0, h = r.length_ft - 0.8;
  const full = roomName(r);
  const plain = full.replace(/\s*\(.*\)\s*/g, "").trim();
  const short = ROOM_SHORT[r.type] ?? plain;
  let name = full, fs = maxFs;
  for (const cand of [full, plain, short].filter(Boolean)) {
    name = cand;
    fs = Math.min(maxFs, w / Math.max(1, textWidth(cand, 1, true)));
    if (fs >= 0.62) break;
  }
  fs = Math.max(minFs, Math.min(maxFs, fs));
  const size = `${fmtFt(r.width_ft)} × ${fmtFt(r.length_ft)}`;
  const sqft = r.width_ft * r.length_ft;
  const area = `${Math.round(sqft)} sq ft`;
  const sub = fs * 0.72;
  let lines: RoomLabel["lines"] = 3;
  if (h < fs * 1.25 + sub * 2.6 || textWidth(size, sub) > w + 0.4) lines = 2;
  if (h < fs * 1.25 + sub * 1.3 || textWidth(size, sub) > w + 0.4) lines = 1;
  const cx = r.x_ft + r.width_ft / 2, cy = r.y_ft + r.length_ft / 2;
  return { id: r.id, x: cx, y: cy, name, size, area, fs: Math.round(fs * 100) / 100, lines };
}

// --------------------------------------------------------------------------- dimensions
export type DimText = { a: number; b: number; label: string; mid: number; row: 0 | 1 };

/** A dimension chain with each text placed in row 0 (on the line) or, when it would run into
 * its neighbour or is wider than its own gap, in row 1 (one step further out). */
export function dimTexts(positions: number[], fs = 0.62): DimText[] {
  const segs = chain(positions);
  const out: DimText[] = [];
  let lastEnd0 = -Infinity, lastEnd1 = -Infinity;
  for (const s of segs) {
    const mid = (s.a + s.b) / 2, half = textWidth(s.label, fs) / 2;
    const fitsGap = half * 2 <= s.b - s.a - 0.1;
    let row: 0 | 1 = 0;
    if (!fitsGap || mid - half < lastEnd0 + 0.25) row = 1;
    if (row === 1 && mid - half < lastEnd1 + 0.25) row = 0;           // both full: keep on the line
    if (row === 0) lastEnd0 = mid + half; else lastEnd1 = mid + half;
    out.push({ a: s.a, b: s.b, label: s.label, mid, row });
  }
  return out;
}

// --------------------------------------------------------------------------- tags and schedule
export type Tagged<T> = T & { tag: string };

/** Doors and windows of one floor numbered left to right, bottom to top (D1, D2 ... W1, W2 ...).
 * Open sides of a porch (no opening drawn) get no tag. */
export function tagOpenings(drawing: Drawing, level: number): { doors: Tagged<Door>[]; windows: Tagged<Win>[] } {
  const key = (axis: Axis, line: number, at: number, w: number) => {
    const [x, y] = axis === "x" ? [line, at + w / 2] : [at + w / 2, line];
    return [Math.round(-y * 4), Math.round(x * 4)];
  };
  const order = <T extends { axis: Axis; line: number; at_ft: number; width_ft: number }>(xs: T[]) =>
    [...xs].sort((p, q) => {
      const [a1, a2] = key(p.axis, p.line, p.at_ft, p.width_ft), [b1, b2] = key(q.axis, q.line, q.at_ft, q.width_ft);
      return a1 - b1 || a2 - b2;
    });
  const doors = order(drawing.doors.filter((d) => d.level === level && d.points.length));
  const wins = order(drawing.windows.filter((w) => w.level === level));
  return {
    doors: doors.map((d, i) => ({ ...d, tag: `D${i + 1}` })),
    windows: wins.map((w, i) => ({ ...w, tag: `${w.kind === "vent" ? "V" : "W"}${i + 1}` })),
  };
}

export const DOOR_KIND_LABEL: Record<Door["kind"], string> = { door: "Door", main: "Main door", arch: "Open arch", open: "Open side" };
export const WIN_KIND_LABEL: Record<Win["kind"], string> = { window: "Window", high: "High window", vent: "Ventilator" };

// --------------------------------------------------------------------------- walls under a point
export type WallHit = {
  piece: WallPiece;
  along: number;                       // where along the wall the point is (y for axis x, x for axis y)
  dist: number;                        // how far the point is from the wall's centre line
  lo: PlanRoom | null;                 // room on the - side (left of an x wall, below a y wall)
  hi: PlanRoom | null;
};

const inRoom = (r: PlanRoom, x: number, y: number) => {
  const [x0, y0, x1, y1] = rectOf(r);
  return x0 < x && x < x1 && y0 < y && y < y1;
};

/** The wall nearest to (x, y), within tol feet, or null. */
export function wallAt(rooms: PlanRoom[], x: number, y: number, tol = 1.0, pieces = wallPieces(rooms)): WallHit | null {
  let best: WallHit | null = null;
  for (const p of pieces) {
    const [across, along] = p.axis === "x" ? [x, y] : [y, x];
    if (along < p.s - 0.2 || along > p.e + 0.2) continue;
    const d = Math.abs(across - p.line);
    if (d > tol || (best && d >= best.dist)) continue;
    const pr = 0.3;
    const lo = rooms.find((r) => (p.axis === "x" ? inRoom(r, p.line - pr, along) : inRoom(r, along, p.line - pr))) ?? null;
    const hi = rooms.find((r) => (p.axis === "x" ? inRoom(r, p.line + pr, along) : inRoom(r, along, p.line + pr))) ?? null;
    best = { piece: p, along: Math.min(Math.max(along, p.s), p.e), dist: d, lo, hi };
  }
  return best;
}

/** A room side lying on this wall piece, so the Phase 9 move_wall edit can be used. */
export function roomSideFor(rooms: PlanRoom[], piece: WallPiece): { room: PlanRoom; side: Side } | null {
  for (const r of rooms) {
    for (const side of ["left", "right", "bottom", "top"] as Side[]) {
      const l = sideLine(r, side);
      if (l.axis !== piece.axis || Math.abs(l.line - piece.line) > 1e-4) continue;
      if (Math.min(l.e, piece.e) - Math.max(l.s, piece.s) > 1e-3) return { room: r, side };
    }
  }
  return null;
}

/** Rooms on either side of a wall that would change size if it moved, with their new sizes. */
export function wallMovePreview(rooms: PlanRoom[], piece: WallPiece, to: number): { room: PlanRoom; w: number; l: number }[] {
  const out = [];
  for (const r of rooms) {
    const [x0, y0, x1, y1] = rectOf(r);
    const [lo, hi, s, e] = piece.axis === "x" ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
    if (Math.min(e, piece.e) - Math.max(s, piece.s) <= 1e-3) continue;
    let a = lo, b = hi;
    if (Math.abs(lo - piece.line) < 1e-4) a = to;
    else if (Math.abs(hi - piece.line) < 1e-4) b = to;
    else continue;
    out.push(piece.axis === "x" ? { room: r, w: b - a, l: r.length_ft } : { room: r, w: r.width_ft, l: b - a });
  }
  return out;
}

// --------------------------------------------------------------------------- ghosts for the add tools
export type Ghost = {
  ok: boolean; why: string;
  axis: Axis; line: number; at: number; width: number;
  x: number; y: number;                   // point sent to the server (middle of the opening)
  between: string;                        // e.g. "Lounge and Bedroom 2" / "Kitchen and outside"
};

const snap4 = (v: number) => Math.round(v * 4) / 4;

/** Where a new door / window of this width would go if you clicked at (x, y). The server
 * checks again (columns, other doors); this only keeps the ghost on the wall and says when the
 * wall is plainly wrong (a window on an inside wall). */
export function ghostAt(tool: "door" | "window", rooms: PlanRoom[], drawing: Drawing, level: number,
  x: number, y: number, width: number, tol = 1.2): Ghost | null {
  const hit = wallAt(rooms, x, y, tol);
  if (!hit) return null;
  const { piece } = hit;
  const nm = (r: PlanRoom | null) => (r ? r.name ?? r.type : "outside");
  const between = `${nm(hit.lo)} and ${nm(hit.hi)}`;
  const len = piece.e - piece.s;
  const w = Math.min(width, len);
  let at = snap4(hit.along - w / 2);
  at = Math.min(Math.max(at, piece.s), piece.e - w);
  const mid = at + w / 2;
  const [px, py] = piece.axis === "x" ? [piece.line, mid] : [mid, piece.line];
  const base = { axis: piece.axis, line: piece.line, at, width: w, x: px, y: py, between };
  if (tool === "window" && hit.lo && hit.hi) return { ...base, ok: false, why: "Windows go on outside walls only" };
  if (tool === "door" && (hit.lo?.type === "porch" && !hit.hi || hit.hi?.type === "porch" && !hit.lo)) {
    return { ...base, ok: false, why: "A car porch is open: no door needed here" };
  }
  if (len < width - EPS) return { ...base, ok: false, why: `This wall is only ${fmtFt(len)} long` };
  const clash = [...drawing.doors.filter((d) => d.level === level && d.points.length), ...drawing.windows.filter((o) => o.level === level)]
    .find((o) => o.axis === piece.axis && Math.abs(o.line - piece.line) < 1e-4 && at < o.at_ft + o.width_ft + 0.4 && o.at_ft < at + w + 0.4);
  if (clash) return { ...base, ok: false, why: "Another door or window is in the way" };
  const col = drawing.columns.find((c) => {
    const [across, along] = piece.axis === "x" ? [c.x_ft, c.y_ft] : [c.y_ft, c.x_ft];
    return Math.abs(across - piece.line) <= 0.5 && along > at - 0.4 && along < at + w + 0.4;
  });
  if (col) return { ...base, ok: false, why: "A column is in the way" };
  return { ...base, ok: true, why: "" };
}

// --------------------------------------------------------------------------- stairs
export type StairDrawing = { treads: [number, number, number, number][]; split: [number, number, number, number] | null;
  arrow: [number, number][]; upAt: [number, number]; landing: [number, number, number, number] | null };

/** A dog-leg stair drawn the way the 3D model builds it: two flights side by side along the
 * long side, a landing at the far end, tread lines every ~10 in, and an arrow marked UP. */
export function stairDrawing(r: PlanRoom, treadFt = 10 / 12, riserCount = 20): StairDrawing {
  const [x0, y0, x1, y1] = rectOf(r);
  const longY = r.length_ft >= r.width_ft;
  const W = longY ? r.width_ft : r.length_ft, L = longY ? r.length_ft : r.width_ft;
  const half = W / 2, land = Math.min(half, L * 0.3);
  const perFlight = Math.max(2, Math.ceil(riserCount / 2) - 1);
  const run = L - land;
  const t = Math.min(treadFt, run / perFlight);
  const treads: [number, number, number, number][] = [];
  const P = (u: number, v: number): [number, number] => (longY ? [x0 + v, y0 + u] : [x0 + u, y0 + v]);
  for (let i = 1; i * t < run - 1e-6; i++) {
    const u = i * t;
    const [ax, ay] = P(u, 0), [bx, by] = P(u, W);
    treads.push([ax, ay, bx, by]);
  }
  const [sx0, sy0] = P(0, half), [sx1, sy1] = P(run, half);
  const arrow: [number, number][] = [P(0.6, half / 2), P(run + land / 2, half / 2), P(run + land / 2, half + half / 2), P(0.6, half + half / 2)];
  const [lx0, ly0] = P(run, 0), [lx1, ly1] = P(L, W);
  return {
    treads, split: [sx0, sy0, sx1, sy1], arrow, upAt: P(0.9, half / 2),
    landing: [Math.min(lx0, lx1), Math.min(ly0, ly1), Math.max(lx0, lx1), Math.max(ly0, ly1)],
  };
  void x1; void y1;
}

// --------------------------------------------------------------------------- grid bubbles, scale bar, north
export const gridLetter = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : "");

/** Nice scale bar length (ft) for a plan this wide: 10, 15 or 20 ft with 5 ft steps. */
export function scaleBar(widthFt: number): { total: number; step: number } {
  const total = widthFt > 70 ? 20 : widthFt > 35 ? 15 : 10;
  return { total, step: 5 };
}

/** North arrow rotation in SVG degrees (clockwise from up) for the plot's north_deg
 * (Phase 3: degrees clockwise from plan up). */
export const northRotation = (northDeg = 0) => ((northDeg % 360) + 360) % 360;

// --------------------------------------------------------------------------- zoom and pan
export type ViewBox = { x: number; y: number; w: number; h: number };

/** Zoom by factor k (k > 1 zooms in) keeping the point (px, py) where it is on screen. */
export function zoomAt(vb: ViewBox, k: number, px: number, py: number, minW = 8, maxW = 600): ViewBox {
  const w = Math.min(maxW, Math.max(minW, vb.w / k));
  const f = w / vb.w;
  return { x: px - (px - vb.x) * f, y: py - (py - vb.y) * f, w, h: vb.h * f };
}

export const panBy = (vb: ViewBox, dx: number, dy: number): ViewBox => ({ ...vb, x: vb.x - dx, y: vb.y - dy });

// --------------------------------------------------------------------------- opening drag
/** New [at, width] while one end (or the middle) of a door or window is dragged to `to`. */
export function dragOpening(at: number, width: number, grip: "start" | "end" | "move", to: number, grab = 0,
  min = 1.5, max = 10): [number, number] {
  const end = at + width;
  if (grip === "move") return [snap4(to - grab), width];
  if (grip === "start") {
    const a = Math.min(snap4(to), end - min);
    return [Math.max(a, end - max), end - Math.max(a, end - max)];
  }
  const b = Math.max(snap4(to), at + min);
  return [at, Math.min(b, at + max) - at];
}

/** Clear distance from an opening to the ends of its wall (shown while it is selected). */
export function offsets(piece: WallPiece | null, at: number, width: number): [number, number] | null {
  if (!piece) return null;
  return [at - piece.s, piece.e - (at + width)];
}

export function pieceOf(pieces: WallPiece[], o: { axis: Axis; line: number; at_ft: number; width_ft: number }): WallPiece | null {
  const mid = o.at_ft + o.width_ft / 2;
  return pieces.find((p) => p.axis === o.axis && Math.abs(p.line - o.line) < 1e-3 && p.s - 1e-3 <= mid && mid <= p.e + 1e-3) ?? null;
}

// --------------------------------------------------------------------------- airwells
/** Open-to-sky spaces enclosed by rooms (airwells, light shafts): parts of the floor's outline
 * that no room covers and that do not reach the outside. Returned as grid cells (x0, y0, x1, y1). */
export function airwells(rooms: PlanRoom[]): [number, number, number, number][] {
  if (!rooms.length) return [];
  const xs = [...new Set(rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]))].sort((a, b) => a - b);
  const ys = [...new Set(rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const covered = (i: number, j: number) => rooms.some((r) => inRoom(r, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2));
  const outside = new Set<string>();
  const stack: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    if ((i === 0 || j === 0 || i === nx - 1 || j === ny - 1) && !covered(i, j)) { outside.add(`${i},${j}`); stack.push([i, j]); }
  }
  while (stack.length) {
    const [i, j] = stack.pop()!;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= nx || b >= ny || outside.has(`${a},${b}`) || covered(a, b)) continue;
      outside.add(`${a},${b}`);
      stack.push([a, b]);
    }
  }
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    if (!covered(i, j) && !outside.has(`${i},${j}`) && xs[i + 1] - xs[i] > 0.3 && ys[j + 1] - ys[j] > 0.3) {
      out.push([xs[i], ys[j], xs[i + 1], ys[j + 1]]);
    }
  }
  return out;
}
