// Phase 10, steps 3-5: helpers for the 3D viewer that do not need three.js or a browser
// (so vitest can test them): box matrices for instanced drawing, the extra project data the
// 3D view reads, and the walkthrough step.

import { api } from "@/lib/api";
import { blockers, COLOUR, walkMove, type Part, type Rect, type Scene, type Services3, type Site3, type Structure3 } from "./scene3d";

/** Column-major 4x4 matrix (three.js Matrix4.fromArray order) that turns a 1x1x1 box at the
 * origin into this part: scale, then tilt (x then y), then turn about z, then move. */
export function partMatrix(p: Part): number[] {
  const [sx, sy, sz] = p.s;
  const cz = Math.cos(p.yaw ?? 0), szn = Math.sin(p.yaw ?? 0);
  const cx = Math.cos(p.tiltX ?? 0), sxn = Math.sin(p.tiltX ?? 0);
  const cy = Math.cos(p.tiltY ?? 0), syn = Math.sin(p.tiltY ?? 0);
  // R = Rz * Ry * Rx
  const r = [
    [cz * cy, cz * syn * sxn - szn * cx, cz * syn * cx + szn * sxn],
    [szn * cy, szn * syn * sxn + cz * cx, szn * syn * cx - cz * sxn],
    [-syn, cy * sxn, cy * cx],
  ];
  return [
    r[0][0] * sx, r[1][0] * sx, r[2][0] * sx, 0,
    r[0][1] * sy, r[1][1] * sy, r[2][1] * sy, 0,
    r[0][2] * sz, r[1][2] * sz, r[2][2] * sz, 0,
    p.c[0], p.c[1], p.c[2], 1,
  ];
}

/** Apply a column-major matrix to a point. */
export function apply(m: number[], [x, y, z]: [number, number, number]): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

export type DrawBatch = { key: "solid" | "glass"; parts: Part[]; colours: string[] };

/** Two batches: everything solid in one instanced mesh, the glass in another (see-through). */
export function batches(parts: Part[]): DrawBatch[] {
  const solid = parts.filter((p) => p.kind !== "window");
  const glass = parts.filter((p) => p.kind === "window");
  return [
    { key: "solid", parts: solid, colours: solid.map((p) => p.color ?? COLOUR[p.kind]) },
    { key: "glass", parts: glass, colours: glass.map(() => COLOUR.window) },
  ];
}

// --------------------------------------------------------------------------- extra data (no new API)
export type Extras = { structure: Structure3; services: Services3; site: Site3 };

/** Structure (Phase 7), services (Phase 4) and site (Phase 3) for the 3D view. Each is
 * optional: a missing one just means default slab, no tank/solar, a plain ground. */
export async function loadExtras(projectId: string): Promise<Extras> {
  const [st, sv, si] = await Promise.allSettled([
    api<{ structure: Structure3 }>(`/api/projects/${projectId}/structure`),
    api<{ services: Services3 }>(`/api/projects/${projectId}/services`),
    api<{ site: { north_deg?: number; edges?: { is_front?: boolean; tag?: string; road_width_ft?: number | null }[] } | null;
      shape: { corners: { x_ft: number; y_ft: number }[] } | null }>(`/api/projects/${projectId}/site`),
  ]);
  const site = si.status === "fulfilled" && si.value.shape ? {
    corners: si.value.shape.corners.map((c) => [c.x_ft, c.y_ft]),
    north_deg: si.value.site?.north_deg ?? 0,
    front: (si.value.site?.edges ?? []).flatMap((e, i) => (e.is_front ? [i] : [])),
    edges: (si.value.site?.edges ?? []).map((e) => ({ tag: e.tag, road_width_ft: e.road_width_ft ?? null, is_front: e.is_front })),
  } : null;
  return {
    structure: st.status === "fulfilled" ? st.value.structure ?? null : null,
    services: sv.status === "fulfilled" ? sv.value.services ?? null : null,
    site,
  };
}

// --------------------------------------------------------------------------- walkthrough
export const WALK_FT_S = 4.5;          // walking pace
export const RUN_FT_S = 11;            // with Shift
export const TURN_RAD_S = 1.6;         // arrow keys left/right
export type Keys = { fwd: boolean; back: boolean; left: boolean; right: boolean; turnL: boolean; turnR: boolean; run: boolean };
export const noKeys = (): Keys => ({ fwd: false, back: false, left: false, right: false, turnL: false, turnR: false, run: false });

/** Move the walker for dt seconds. yaw: radians, 0 = looking along +x, counter-clockwise.
 * W/S or Up/Down walk, A/D step sideways, Left/Right turn, Shift runs. Walls stop you. */
export function walkTick(x: number, y: number, yaw: number, keys: Keys, dt: number, walls: Rect[]): [number, number, number] {
  const t = Math.min(dt, 0.1);
  const ny = yaw + (Number(keys.turnL) - Number(keys.turnR)) * TURN_RAD_S * t;
  const f = Number(keys.fwd) - Number(keys.back);
  const s = Number(keys.left) - Number(keys.right);
  if (!f && !s) return [x, y, ny];
  const v = (keys.run ? RUN_FT_S : WALK_FT_S) * t;
  const n = Math.hypot(f, s);
  const dx = ((f * Math.cos(ny) - s * Math.sin(ny)) / n) * v;
  const dy = ((f * Math.sin(ny) + s * Math.cos(ny)) / n) * v;
  const [px, py] = walkMove(x, y, dx, dy, walls);
  return [px, py, ny];
}

export function wallsFor(sc: Scene, level: number): Rect[] {
  return blockers(sc, level);
}

export const keyOf = (code: string): keyof Keys | null =>
  code === "KeyW" || code === "ArrowUp" ? "fwd" :
  code === "KeyS" || code === "ArrowDown" ? "back" :
  code === "KeyA" ? "left" : code === "KeyD" ? "right" :
  code === "ArrowLeft" || code === "KeyQ" ? "turnL" : code === "ArrowRight" || code === "KeyE" ? "turnR" :
  code === "ShiftLeft" || code === "ShiftRight" ? "run" : null;
