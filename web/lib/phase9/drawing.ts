// Phase 9: the 2D plan editor and the PDF set. Same shapes as api/app/layout/openings.py,
// api/app/layout/edit.py and api/app/export/sheet.py. Feet, y pointing up (like Phases 3 to 8).
// Everything here is plain functions so vitest can test it without a browser.

import { api, jsonBody } from "@/lib/api";
import type { PlanRoom } from "@/lib/phase5/plan";

export type Axis = "x" | "y";
export type Side = "left" | "right" | "top" | "bottom";

export type Door = {
  id: string;
  level: number;
  from: string;               // room id, or "outside"
  to: string;
  kind: "door" | "main" | "arch" | "open";
  axis: Axis;                 // "x" = on a vertical wall at x = line
  line: number;
  at_ft: number;              // start along the wall
  width_ft: number;
  points: number[][];
  pinned: boolean;
  swing_into?: string;
  swing_dir?: 1 | -1;         // +1: the leaf opens toward +x (axis x) or +y (axis y)
  hinge?: 0 | 1;              // 0: hinge at the start of the opening, 1: at the end
  user?: boolean;             // Phase 10B: added by the user in the 2D editor
  sized?: boolean;            // Phase 10B: width set by the user
};

export type Win = {
  id: string;
  level: number;
  room: string;
  side: Side;
  kind: "window" | "high" | "vent";
  axis: Axis;
  line: number;
  at_ft: number;
  width_ft: number;
  sill_ft: number;
  head_ft: number;
  area_sqft: number;
  faces: string;
  tag: string;
  open_ft: number;
  why: string;
  user?: boolean;             // Phase 10B: added by the user
};

export type Column = { id: string; x_ft: number; y_ft: number; b_in: number; h_in: number };

export type Ramp = {
  needed: boolean; fits: boolean; rise_ft: number; slope: string; run_ft: number; width_ft: number;
  landing: number[] | null; run: number[] | null; up: number[] | null; note: string;
};

export type Drawing = {
  drawing_version: number;
  plan_hash: string;
  doors: Door[];
  windows: Win[];
  ramp: Ramp | null;
  columns: Column[];
  grid: { x_ft: number[]; y_ft: number[] } | null;
  notes: string[];
  assumed: string[];
  removed_doors?: { level: number; from: string; to: string }[];   // Phase 10B
  manual_windows?: string[];                                       // Phase 10B: rooms whose windows the user set
};

export type Floor = { level: number; rooms: PlanRoom[]; floor_height_ft?: number; clear_height_ft?: number };
export type Plan = { plan_version: 1; floors: Floor[]; grid?: { x_ft: number[]; y_ft: number[] } };

export type CheckFail = { rule_id: string; title: string; message: string; clause?: string; page?: number };
export type Check = {
  passed: boolean; rules_passed: boolean; failed_rules: string[]; fails: CheckFail[]; rule_pack: string;
  reachable: boolean; unreached: string[]; columns_in_rooms: string[];
  counts: { rules: number; rules_failed: number; checks: number; flags: number; not_checked: number };
};

export type DrawingResponse = {
  plan: Plan; drawing: Drawing; check: Check; can_undo: boolean; levels: number[];
  touched?: string[]; warnings?: string[]; ms?: number; saved?: boolean;
};

export type Edit =
  | { op: "move_wall"; level: number; room_id: string; side: Side; to_ft: number }
  | { op: "move_door"; door_id: string; at_ft: number }
  | { op: "flip_door"; door_id: string; what: "hinge" | "swing" }
  | { op: "undo" }
  // Phase 10B
  | { op: "add_door"; level: number; x_ft: number; y_ft: number; width_ft: number }
  | { op: "edit_door"; door_id: string; at_ft?: number; width_ft?: number }
  | { op: "delete_door"; door_id: string }
  | { op: "add_window"; level: number; x_ft: number; y_ft: number; width_ft: number; kind?: Win["kind"] }
  | { op: "edit_window"; window_id: string; at_ft?: number; width_ft?: number; kind?: Win["kind"] }
  | { op: "delete_window"; window_id: string };

// --------------------------------------------------------------------------- API
export const loadDrawing = (projectId: string) => api<DrawingResponse>(`/api/projects/${projectId}/drawing`);
export const rebuildDrawing = (projectId: string) =>
  api<DrawingResponse>(`/api/projects/${projectId}/drawing/rebuild`, { method: "POST" });
export const sendEdit = (projectId: string, edit: Edit) =>
  api<DrawingResponse>(`/api/projects/${projectId}/drawing/edit`, { method: "POST", ...jsonBody({ edit }) });

export type ExportSet = {
  id: string; filename: string; size_bytes: number; pages: number; passed: boolean; plan_hash: string;
  created_at: string; url: string; sha256: string;
  sheets: { number: string; title: string; scale: string; size: string }[];
};
export const listExports = (projectId: string) =>
  api<{ exports: ExportSet[] }>(`/api/projects/${projectId}/exports`).then((r) => r.exports);
export const makeExport = (projectId: string) =>
  api<ExportSet>(`/api/projects/${projectId}/exports`, { method: "POST" });
export const floorSvgUrl = (projectId: string, level: number, hash = "") =>
  `/api/projects/${projectId}/drawing/floors/${level}.svg${hash ? `?v=${hash}` : ""}`;

// --------------------------------------------------------------------------- feet and inches
export const inches = (ft: number) => Math.round(ft * 12);

export function fmtIn(totalIn: number): string {
  const t = Math.abs(Math.trunc(totalIn));
  return `${Math.floor(t / 12)}'-${t % 12}"`;
}
export const fmtFt = (ft: number) => fmtIn(inches(ft));

export function parseFtIn(s: string): number {
  const [f, rest] = s.trim().split("'");
  const i = rest.replace(/[-" ]/g, "");
  return Number(f) * 12 + (i ? Number(i) : 0);
}

/** Dimension chain through these positions. Labels come from positions rounded to the inch,
 * so they always add up to the overall length (same as the PDF). */
export function chain(positions: number[]): { a: number; b: number; label: string }[] {
  const ps = [...new Set(positions.map((p) => Math.round(p * 1e4) / 1e4))].sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < ps.length; i++) {
    if (ps[i + 1] - ps[i] < 1e-3) continue;
    out.push({ a: ps[i], b: ps[i + 1], label: fmtIn(inches(ps[i + 1]) - inches(ps[i])) });
  }
  return out;
}

export const snap = (v: number, step = 0.25) => Math.round(v / step) * step;

// --------------------------------------------------------------------------- geometry
export const rectOf = (r: PlanRoom) => [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft] as const;

export function sideLine(r: PlanRoom, side: Side): { axis: Axis; line: number; s: number; e: number } {
  const [x0, y0, x1, y1] = rectOf(r);
  if (side === "left") return { axis: "x", line: x0, s: y0, e: y1 };
  if (side === "right") return { axis: "x", line: x1, s: y0, e: y1 };
  if (side === "bottom") return { axis: "y", line: y0, s: x0, e: x1 };
  return { axis: "y", line: y1, s: x0, e: x1 };
}

export type WallPiece = { axis: Axis; line: number; s: number; e: number; outer: boolean };

const inside = (boxes: (readonly number[])[], x: number, y: number) =>
  boxes.some(([x0, y0, x1, y1]) => x0 < x && x < x1 && y0 < y && y < y1);

/** Every wall of a floor once, inner (room both sides) or outer; none on open porch sides. */
export function wallPieces(rooms: PlanRoom[]): WallPiece[] {
  const solid = rooms.filter((r) => r.type !== "porch").map(rectOf);
  const lines = new Map<string, { axis: Axis; line: number; ends: number[] }>();
  const add = (axis: Axis, line: number, a: number, b: number) => {
    const k = `${axis}:${Math.round(line * 1e4) / 1e4}`;
    const v = lines.get(k) ?? { axis, line: Math.round(line * 1e4) / 1e4, ends: [] };
    v.ends.push(a, b);
    lines.set(k, v);
  };
  for (const r of rooms) {
    const [x0, y0, x1, y1] = rectOf(r);
    add("x", x0, y0, y1); add("x", x1, y0, y1); add("y", y0, x0, x1); add("y", y1, x0, x1);
  }
  const out: WallPiece[] = [];
  for (const { axis, line, ends } of lines.values()) {
    const cuts = [...new Set(ends.map((v) => Math.round(v * 1e4) / 1e4))].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2, d = 0.05;
      const lo: [number, number] = axis === "x" ? [line - d, m] : [m, line - d];
      const hi: [number, number] = axis === "x" ? [line + d, m] : [m, line + d];
      const sLo = inside(solid, ...lo), sHi = inside(solid, ...hi);
      if (!sLo && !sHi) continue;
      const outer = !(sLo && sHi);
      const prev = out[out.length - 1];
      if (prev && prev.axis === axis && prev.line === line && prev.outer === outer && Math.abs(prev.e - a) < 1e-6) prev.e = b;
      else out.push({ axis, line, s: a, e: b, outer });
    }
  }
  return out;
}

/** The solid parts of [s, e] once the openings are cut out. */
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

/** Door leaf (open 90 degrees) and its swing arc, in plan feet. */
export function doorSwing(d: Door): { hinge: [number, number]; tip: [number, number]; jamb: [number, number] } | null {
  if (d.hinge === undefined || d.swing_dir === undefined || !d.points.length) return null;
  const at = d.hinge === 0 ? d.at_ft : d.at_ft + d.width_ft;
  const other = d.hinge === 0 ? 1 : -1;
  const w = d.width_ft;
  if (d.axis === "x") {
    return { hinge: [d.line, at], tip: [d.line + d.swing_dir * w, at], jamb: [d.line, at + other * w] };
  }
  return { hinge: [at, d.line], tip: [at, d.line + d.swing_dir * w], jamb: [at + other * w, d.line] };
}

/** SVG path for the swing arc. toSvg turns plan feet into SVG user units. */
export function arcPath(d: Door, toSvg: (x: number, y: number) => [number, number]): string {
  const g = doorSwing(d);
  if (!g) return "";
  const [tx, ty] = toSvg(...g.tip);
  const [jx, jy] = toSvg(...g.jamb);
  const [hx, hy] = toSvg(...g.hinge);
  const r = Math.hypot(tx - hx, ty - hy);
  // sweep: the short way round from tip to jamb (cross product sign in SVG space)
  const cross = (tx - hx) * (jy - hy) - (ty - hy) * (jx - hx);
  return `M ${tx} ${ty} A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${jx} ${jy}`;
}

// --------------------------------------------------------------------------- editing helpers
/** Every room side as a drag handle: where it is and which way it moves. */
export function wallHandles(rooms: PlanRoom[]): { room: PlanRoom; side: Side; x: number; y: number; axis: Axis; at: number }[] {
  const seen = new Set<string>();
  const out = [];
  for (const r of rooms) {
    for (const side of ["left", "right", "bottom", "top"] as Side[]) {
      const { axis, line, s, e } = sideLine(r, side);
      const mid = (s + e) / 2;
      const key = `${axis}:${line.toFixed(3)}:${mid.toFixed(3)}`;
      if (seen.has(key)) continue;            // the same wall seen from the other room
      seen.add(key);
      const [x, y] = axis === "x" ? [line, mid] : [mid, line];
      out.push({ room: r, side, x, y, axis, at: line });
    }
  }
  return out;
}

export function moveWallEdit(level: number, room: PlanRoom, side: Side, toFt: number): Edit {
  return { op: "move_wall", level, room_id: room.id, side, to_ft: snap(toFt) };
}

/** New room size while a wall is dragged (for the live label). */
export function draggedSize(room: PlanRoom, side: Side, toFt: number): { width: number; length: number } {
  const [x0, y0, x1, y1] = rectOf(room);
  const t = snap(toFt);
  if (side === "left") return { width: x1 - t, length: y1 - y0 };
  if (side === "right") return { width: t - x0, length: y1 - y0 };
  if (side === "bottom") return { width: x1 - x0, length: y1 - t };
  return { width: x1 - x0, length: t - y0 };
}

export function roomsOn(plan: Plan, level: number): PlanRoom[] {
  return plan.floors.find((f) => f.level === level)?.rooms ?? [];
}

export function bounds(plan: Plan): [number, number, number, number] {
  const xs: number[] = [], ys: number[] = [];
  for (const f of plan.floors) for (const r of f.rooms) {
    xs.push(r.x_ft, r.x_ft + r.width_ft); ys.push(r.y_ft, r.y_ft + r.length_ft);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function editError(e: unknown): string {
  const status = (e as { status?: number })?.status;
  const msg = (e as Error)?.message ?? "Something went wrong.";
  if (status === 409) return msg;
  if (status === 422) return `Not done: ${msg}`;
  if (status === 404) return "Project not found.";
  return msg;
}

export function kb(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export const WINDOW_LABEL: Record<Win["kind"], string> = { window: "Window", high: "High window", vent: "Ventilator" };
