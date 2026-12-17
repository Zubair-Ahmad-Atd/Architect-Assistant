// Phase 10e: easy camera for presenting.
//   - followCamera: one zoom slider from your own eyes, to behind the person, to high above them
//     (looking down into the rooms, the floors above hidden). It never looks through a wall.
//   - walkTo: double-click a spot and the person walks there by themselves, round the walls and
//     the furniture, along the shortest way.
// Plain data, no three.js, so vitest can test it.

import { EYE_FT, type Plan3, type Rect, type Scene } from "@/lib/phase10/scene3d";
import { floorGrid, routes, routeTo, snap, type Grid } from "@/lib/phase10c/tour";

export const ZOOM = { eye: 0.0, behind: 0.34, above: 0.78, firstBelow: 0.08, aboveFrom: 0.6, step: 0.12 };
export const FOLLOW = { height: 5.6, nearBack: 3, farBack: 12, near: 2.4, pad: 0.45, maxCam: 6.6, aboveLow: 4, aboveHigh: 44, aboveBackLow: 5, aboveBackHigh: 20 };

export type Follow = { pos: [number, number, number]; look: [number, number, number]; first: boolean; above: boolean; dist: number };

/** Where the camera stands for a zoom between 0 (your own eyes) and 1 (high above the person). */
export function followCamera(px: number, py: number, floorZ: number, yaw: number, pitch: number, walls: Rect[], wallTop: number, zoom: number): Follow {
  const z = Math.max(0, Math.min(1, zoom));
  const dx = Math.cos(yaw), dy = Math.sin(yaw);
  const eye = floorZ + EYE_FT;
  const firstPerson = (): Follow => ({ pos: [px, py, eye], look: [px + dx * Math.cos(pitch), py + dy * Math.cos(pitch), eye + Math.sin(pitch)], first: true, above: false, dist: 0 });
  if (z < ZOOM.firstBelow) return firstPerson();
  const head = floorZ + FOLLOW.height - 0.2;
  if (z >= ZOOM.aboveFrom) {
    // above: walls do not matter, the floors above are hidden by the viewer
    const t = (z - ZOOM.aboveFrom) / (1 - ZOOM.aboveFrom);
    const h = (wallTop - floorZ) + FOLLOW.aboveLow + t * (FOLLOW.aboveHigh - FOLLOW.aboveLow);
    const back = FOLLOW.aboveBackLow + t * (FOLLOW.aboveBackHigh - FOLLOW.aboveBackLow);
    return { pos: [px - dx * back, py - dy * back, floorZ + h], look: [px + dx * 1.5, py + dy * 1.5, floorZ + 2.5], first: false, above: true, dist: back };
  }
  const t = (z - ZOOM.firstBelow) / (ZOOM.aboveFrom - ZOOM.firstBelow);
  const want = FOLLOW.nearBack + t * (FOLLOW.farBack - FOLLOW.nearBack);
  const pad = FOLLOW.pad;
  const blocked = (x: number, y: number) => walls.some(([x0, y0, x1, y1]) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad);
  let dist = 0;
  for (let s = 0.1; s <= want + 1e-6; s += 0.1) { if (blocked(px - dx * s, py - dy * s)) break; dist = s; }
  if (dist < FOLLOW.near) return firstPerson();
  const camZ = Math.min(head + 0.35 + t * 1.0, floorZ + FOLLOW.maxCam, wallTop - 0.6);
  const ahead = 6;
  return { pos: [px - dx * dist, py - dy * dist, camZ], look: [px + dx * ahead, py + dy * ahead, head - 0.5 + Math.sin(pitch) * ahead], first: false, above: false, dist };
}

/** Grid you can walk on, with the furniture taken out (cached per floor by the caller). */
export function walkGrid(sc: Scene, plan: Plan3, level: number, furniture: Rect[]): Grid | null {
  const g = floorGrid(sc, plan, level);
  if (!g) return null;
  const m = 0.55;
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const k = j * g.nx + i;
    if (!g.free[k]) continue;
    const x = g.x0 + (i + 0.5) * g.cell, y = g.y0 + (j + 0.5) * g.cell;
    if (furniture.some((r) => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m)) g.free[k] = 0;
  }
  return g;
}

/** The way from where you stand to a clicked spot (corners only), or null if it cannot be reached. */
export function walkTo(g: Grid, from: [number, number], to: [number, number]): [number, number][] | null {
  const a = snap(g, from[0], from[1]);
  const b = snap(g, to[0], to[1]);
  if (a < 0 || b < 0) return null;
  const bx = g.x0 + ((b % g.nx) + 0.5) * g.cell, by = g.y0 + (Math.floor(b / g.nx) + 0.5) * g.cell;
  if (Math.hypot(bx - to[0], by - to[1]) > 3) return null;          // clicked on a wall or outside
  const { dist, prev } = routes(g, a);
  if (!Number.isFinite(dist[b])) return null;
  const path = routeTo(g, prev, b);
  return path.length ? path : null;
}
