// Phase 10d: what makes the inside feel like a real house when you walk in it:
//   - a white ceiling in every room (shown only while walking or on the guided tour, so the
//     views from above still look into the rooms)
//   - a round ceiling light in every room, and the places of those lights (the viewer lights
//     the three nearest ones, like lights switching on as you walk through the house)
//   - a name plate over every room door, on the side you come from ("Bedroom 2", "Kitchen" ...)
//   - the little person who walks in front of the camera, and a camera that follows them
//     without going through walls
// Plain data, no three.js, so vitest can test it.
// Coordinates: plan feet, x right, y up the plan, z up from the ground outside.

import type { Door } from "@/lib/phase9/drawing";
import { EYE_FT, type Plan3, type Rect, type Scene } from "@/lib/phase10/scene3d";
import { wallThickness, type XPart } from "@/lib/phase10b/scene3dx";
import { roomName } from "@/lib/phase10c/tour";
import type { Item3 } from "./furniture3d";

const NO_CEILING = new Set(["stair"]);        // the stair well stays open to the floor above
const NO_PLATE = new Set(["passage", "stair", "other", "porch", "garage"]);

/** Ceiling panels and ceiling lights for every room of every storey. */
export function ceilings(sc: Scene, plan: Plan3): { parts: XPart[]; lights: Light3[] } {
  const parts: XPart[] = [], lights: Light3[] = [];
  for (const f of plan.floors) {
    const st = sc.storeys.find((s) => s.level === f.level);
    if (!st) continue;
    const top = st.wallTop;
    for (const r of f.rooms) {
      const cx = r.x_ft + r.width_ft / 2, cy = r.y_ft + r.length_ft / 2;
      if (!NO_CEILING.has(r.type)) {
        parts.push({ id: `ceil-${f.level}-${r.id}`, kind: "ceiling", mat: "ceiling", level: f.level, ref: r.id, color: "#fbfaf6",
          c: [cx, cy, top - 0.04], s: [r.width_ft, r.length_ft, 0.04] });
      }
      if (r.width_ft * r.length_ft < 12) continue;
      // one light, two in long rooms
      const spots: [number, number][] = r.length_ft > 1.8 * r.width_ft && r.length_ft > 16
        ? [[cx, r.y_ft + r.length_ft * 0.28], [cx, r.y_ft + r.length_ft * 0.72]]
        : r.width_ft > 1.8 * r.length_ft && r.width_ft > 16
          ? [[r.x_ft + r.width_ft * 0.28, cy], [r.x_ft + r.width_ft * 0.72, cy]] : [[cx, cy]];
      spots.forEach(([x, y], k) => {
        const big = r.width_ft * r.length_ft > 100;
        const rad = big ? 0.75 : 0.55;
        parts.push({ id: `lamp-${f.level}-${r.id}-${k}`, kind: "ceiling", mat: "lamp", level: f.level, ref: r.id, color: "#fff6e2",
          shape: "cyl", c: [x, y, top - 0.12], s: [rad * 2, rad * 2, 0.12] });
        parts.push({ id: `lampr-${f.level}-${r.id}-${k}`, kind: "ceiling", mat: "steel", level: f.level, ref: r.id, color: "#d9d6cf",
          shape: "cyl", c: [x, y, top - 0.07], s: [rad * 2 + 0.15, rad * 2 + 0.15, 0.06] });
        lights.push({ level: f.level, room: r.id, x, y, z: top - 0.8, warm: ["bedroom", "drawing", "lounge", "living", "dining"].includes(r.type) });
      });
    }
  }
  return { parts, lights };
}

export type Light3 = { off?: boolean; level: number; room: string; x: number; y: number; z: number; warm: boolean };

/** The n lights nearest to a point on that storey (the viewer turns these on). */
export function nearestLights(lights: Light3[], level: number | null, x: number, y: number, z: number, n = 3): Light3[] {
  // Called for each camera frame. Keep only the closest n instead of sorting the building.
  const selected: Light3[] = [], distances: number[] = [];
  if (n <= 0) return selected;
  for (const l of lights) {
    if (l.off || (level !== null && l.level !== level)) continue;
    const d = (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2 * 4;
    if (distances.length >= n && d >= distances[n-1]) continue;
    let i = Math.min(selected.length, n-1);
    while (i > 0 && distances[i-1] > d) {
      distances[i] = distances[i-1];
      selected[i] = selected[i-1];
      i--;
    }
    distances[i] = d;
    selected[i] = l;
  }
  return selected;
}

// --------------------------------------------------------------------------- door name plates
export type Plate3 = { id: string; level: number; text: string; pos: [number, number, number]; yaw: number; w: number };

/** A name plate over each room door, on the outside of the room (the side you walk up from).
 * yaw: the plate faces along (cos yaw, sin yaw). */
export function doorPlates(sc: Scene, plan: Plan3, doors: Door[]): Plate3[] {
  const out: Plate3[] = [];
  const thick = wallThickness(sc);
  for (const d of doors) {
    if (d.kind === "open" || !d.points?.length) continue;
    const f = plan.floors.find((x) => x.level === d.level);
    const st = sc.storeys.find((s) => s.level === d.level);
    if (!f || !st) continue;
    const served = d.swing_into ?? (d.from === "outside" ? d.to : d.to);
    const room = f.rooms.find((r) => r.id === served);
    if (!room || NO_PLATE.has(room.type)) continue;
    const other = d.from === served ? d.to : d.from;
    if (other === "outside") continue;
    const t = thick.get(`${d.level}:${d.axis}:${Math.round(d.line * 1e4) / 1e4}`) ?? 0.375;
    // which side of the wall line the room is on: the plate goes on the other side
    const rc = d.axis === "x" ? room.x_ft + room.width_ft / 2 : room.y_ft + room.length_ft / 2;
    const sgn = rc > d.line ? -1 : 1;
    const mid = d.at_ft + d.width_ft / 2;
    const off = d.line + sgn * (t / 2 + 0.03);
    const z = st.base + 7 + 0.55;
    const text = roomName(room as never);
    const w = Math.min(Math.max(1.6, text.length * 0.2 + 0.6), 3.4);
    out.push(d.axis === "x"
      ? { id: `plate-${d.id}`, level: d.level, text, pos: [off, mid, z], yaw: sgn > 0 ? 0 : Math.PI, w }
      : { id: `plate-${d.id}`, level: d.level, text, pos: [mid, off, z], yaw: sgn > 0 ? Math.PI / 2 : -Math.PI / 2, w });
  }
  return out;
}

// --------------------------------------------------------------------------- furniture you bump into
const WALK_THROUGH = new Set(["prayer mat", "shower"]);

/** Footprints of the furniture on a storey, so the walk stops at the bed instead of going through it. */
export function furnitureBlockers(items: Item3[], level: number): Rect[] {
  return items.filter((i) => i.level === level && !WALK_THROUGH.has(i.type)).map((i) => {
    const turned = Math.abs(Math.sin(i.yaw)) > 0.5;
    const hx = (turned ? i.d : i.w) / 2, hy = (turned ? i.w : i.d) / 2;
    // a little smaller than the piece, so you can still squeeze between a bed and a wardrobe
    return [i.x - hx + 0.3, i.y - hy + 0.3, i.x + hx - 0.3, i.y + hy - 0.3] as Rect;
  }).filter((r) => r[2] > r[0] && r[3] > r[1]);
}

// --------------------------------------------------------------------------- the person and the camera behind them
// the camera stays under the door head (7 ft) so it can follow the person through doorways
export const PERSON = { height: 5.6, back: 7.5, up: 1.0, near: 2.4, pad: 0.45, maxCam: 6.6 };

/** Where the camera stands to follow the person: behind them and a little above, pulled in when a
 * wall is in the way (so it never looks through a wall). If it has to come too close it becomes
 * your own eyes again (first = true, the person is hidden). */
export function chaseCamera(px: number, py: number, floorZ: number, yaw: number, pitch: number, walls: Rect[], ceilingZ: number):
  { pos: [number, number, number]; look: [number, number, number]; dist: number; first: boolean } {
  const head = floorZ + PERSON.height - 0.2;
  const bx = -Math.cos(yaw), by = -Math.sin(yaw);
  const pad = PERSON.pad;
  const blocked = (x: number, y: number) => walls.some(([x0, y0, x1, y1]) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad);
  let dist = 0;
  for (let t = 0.1; t <= PERSON.back + 1e-6; t += 0.1) {
    if (blocked(px + bx * t, py + by * t)) break;
    dist = t;
  }
  const first = dist < PERSON.near;
  const lookAhead = 6;
  if (first) {
    const eye = floorZ + EYE_FT;
    return { pos: [px, py, eye], look: [px + Math.cos(yaw) * Math.cos(pitch), py + Math.sin(yaw) * Math.cos(pitch), eye + Math.sin(pitch)], dist, first };
  }
  const camZ = Math.min(head + PERSON.up * (dist / PERSON.back) + 0.35, floorZ + PERSON.maxCam, ceilingZ - 0.6);
  const pos: [number, number, number] = [px + bx * dist, py + by * dist, camZ];
  const look: [number, number, number] = [px + Math.cos(yaw) * lookAhead, py + Math.sin(yaw) * lookAhead, head - 0.5 + Math.sin(pitch) * lookAhead];
  return { pos, look, dist, first };
}

/** Arm and leg swing for a walk cycle (radians), 0 when standing. */
export function stride(phase: number, speed: number): { leg: number; arm: number } {
  const k = Math.min(1, speed / 3);
  return { leg: Math.sin(phase) * 0.55 * k, arm: -Math.sin(phase) * 0.45 * k };
}
