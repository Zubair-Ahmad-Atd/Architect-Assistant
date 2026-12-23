// Phase 10c: what the 3D panel shows and from where (plain data, no three.js, so vitest can test it).
//   - six camera views: corner, front, back, left, right, top (left/right as you stand at the
//     road and face the house), plus turning the camera 45 degrees at a time
//   - "one floor only": just that floor, set down on the plot so it sits on the ground, with its
//     room names; or that floor with the floors below it
//   - "floors apart": every floor lifted apart so you see each one on its own
//   - a brighter, higher-contrast colour scheme
//   - a few trees round the plot
// Coordinates: plan feet, x right, y up the plan, z up from the ground outside.

import type { Scene } from "@/lib/phase10/scene3d";
import type { Label3, XPart } from "@/lib/phase10b/scene3dx";

export type Dir = "corner" | "front" | "back" | "left" | "right" | "top";
export const DIRS: { key: Dir; label: string; hint: string }[] = [
  { key: "corner", label: "Corner", hint: "From the front corner, a little above" },
  { key: "front", label: "Front", hint: "From the road side" },
  { key: "back", label: "Back", hint: "From behind the house" },
  { key: "left", label: "Left", hint: "From the left side (as you face the house from the road)" },
  { key: "right", label: "Right", hint: "From the right side (as you face the house from the road)" },
  { key: "top", label: "Top", hint: "From straight above" },
];

export type Cam = { position: [number, number, number]; target: [number, number, number] };
export type Show = { level: number | null; below: boolean; apart: boolean };

/** Unit vector (plan) from the house toward the camera for a view. */
export function dirVector(dir: Dir, front: [number, number]): [number, number] {
  const [fx, fy] = front;
  // facing the house from the road you look along -front, and your right hand points (-fy, fx)
  const right: [number, number] = [-fy, fx];
  switch (dir) {
    case "front": return [fx, fy];
    case "back": return [-fx, -fy];
    case "right": return right;
    case "left": return [-right[0], -right[1]];
    case "corner": { const x = fx - right[0], y = fy - right[1], n = Math.hypot(x, y) || 1; return [x / n, y / n]; }
    default: return [fx, fy];
  }
}

/** Every level that can be shown alone: the storeys, then the roof if it has anything on it. */
export function levelsOf(sc: Scene): { level: number; name: string; base: number }[] {
  const out = sc.storeys.map((s) => ({ level: s.level, name: s.name, base: s.base }));
  if (sc.parts.some((p) => p.level === sc.roofLevel)) out.push({ level: sc.roofLevel, name: "Roof", base: sc.roofZ });
  return out;
}

const GAP = 18;   // ft between floors in "floors apart"

/** How far each level is moved up or down for what is shown. */
export function zShift(sc: Scene, show: Show): (level: number) => number {
  const lv = levelsOf(sc);
  const base0 = lv[0]?.base ?? 1.5;
  if (show.level !== null) {
    const me = lv.find((l) => l.level === show.level);
    const d = me ? base0 - me.base : 0;
    // one floor alone: set it down on the ground; with the floors below, keep it where it is
    return show.below ? () => 0 : (level) => (level === -9 ? 0 : d);
  }
  if (show.apart) {
    const idx = new Map(lv.map((l, i) => [l.level, i]));
    return (level) => (level === -9 ? 0 : (idx.get(level) ?? 0) * GAP);
  }
  return () => 0;
}

/** Which parts to draw (and where) for what is shown. Site parts (level -9) always stay. */
export function showParts(sc: Scene, parts: XPart[], show: Show): XPart[] {
  const shift = zShift(sc, show);
  const keep = (p: XPart) => {
    if (p.level === -9 || show.level === null) return true;
    return show.below ? p.level <= show.level : p.level === show.level;
  };
  return parts.filter(keep).map((p) => {
    const d = shift(p.level);
    return d ? { ...p, c: [p.c[0], p.c[1], p.c[2] + d] as [number, number, number] } : p;
  });
}

/** Room names for what is shown: one floor (or all floors when they are apart). */
export function showLabels(sc: Scene, labels: Label3[], show: Show): Label3[] {
  const shift = zShift(sc, show);
  const pick = show.level !== null ? labels.filter((l) => l.level === show.level) : show.apart ? labels : [];
  return pick.map((l) => ({ ...l, pos: [l.pos[0], l.pos[1], l.pos[2] + shift(l.level)] as [number, number, number] }));
}

/** Camera for a view of what is shown. turn = extra turn round the house, in 45 degree steps. */
export function viewCamera(dir: Dir, sc: Scene, show: Show, turn = 0): Cam {
  const { min, max } = sc.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  const lv = levelsOf(sc);
  const shift = zShift(sc, show);
  let z0 = min[2], z1 = max[2];
  if (show.level !== null) {
    const me = lv.find((l) => l.level === show.level);
    const base = (me?.base ?? 1.5) + shift(show.level);
    z0 = show.below ? 0 : base - 1; z1 = base + 11;
  } else if (show.apart) {
    z1 = max[2] + (lv.length - 1) * GAP;
  }
  const cz = show.level !== null ? z0 + (z1 - z0) * 0.3 : z0 + (z1 - z0) * 0.38;
  const span = Math.max(max[0] - min[0], max[1] - min[1]);
  const size = Math.max(span, z1 - z0);
  const one = show.level !== null && !show.below;
  const dist = one ? span * 0.95 + 8 : size * 1.45 + 12;
  if (dir === "top") return { position: [cx, cy - 0.01, z1 + span * (one ? 1.25 : 1.55) + 10], target: [cx, cy, z0 + 1] };
  let [ux, uy] = dirVector(dir, sc.front);
  if (turn) { const a = (turn * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a); [ux, uy] = [ux * c - uy * s, ux * s + uy * c]; }
  // a single floor is looked at from higher up, so you can see into the rooms
  const up = one ? 0.95 : dir === "corner" ? 0.6 : 0.3;
  return { position: [cx + ux * dist, cy + uy * dist, cz + dist * up], target: [cx, cy, cz] };
}

// --------------------------------------------------------------------------- colours
/** Brighter, higher-contrast colours: warm sand outside walls, white inside walls, dark frames,
 * charcoal sunshades, a dark plinth, terracotta parapet and a brick boundary wall. */
export const SCHEME = {
  outerWall: "#f0d9b5", innerWall: "#fbf8f2", plinth: "#5f5850", slab: "#b5aca1", parapet: "#9a5236",
  mumty: "#f0d9b5", chajja: "#3e3a37", ledge: "#ece6da", frame: "#24272b", mainDoor: "#5a3418",
  boundary: "#b0573a", boundaryCap: "#f3ece0", gatePost: "#4b4540", gate: "#1f2226",
};

export function recolour(parts: XPart[]): XPart[] {
  return parts.map((p) => {
    let color: string | undefined;
    switch (p.kind) {
      case "column": color = SCHEME.innerWall; break;      // white pilasters on the outside
      case "wall": case "lintel": case "sill": {
        const axis = p.ref?.split(":")[1];
        const t = axis === "x" ? p.s[0] : axis === "y" ? p.s[1] : Math.min(p.s[0], p.s[1]);
        color = t >= 0.6 ? SCHEME.outerWall : SCHEME.innerWall;
        break;
      }
      case "plinth": color = SCHEME.plinth; break;
      case "slab": color = SCHEME.slab; break;
      case "parapet": color = SCHEME.parapet; break;
      case "mumty": color = SCHEME.mumty; break;
      case "chajja": color = SCHEME.chajja; break;
      case "ledge": color = SCHEME.ledge; break;
      case "frame": if (p.mat === "frame") color = SCHEME.frame; break;
      case "boundary":
        color = p.id.startsWith("bwall") ? SCHEME.boundary : p.id.startsWith("bcap") ? SCHEME.boundaryCap
          : p.id.startsWith("gpost") ? SCHEME.gatePost : p.id.startsWith("gate") ? SCHEME.gate : undefined;
        break;
    }
    if (p.kind === "door" && p.ref === "D-main") color = SCHEME.mainDoor;
    return color ? { ...p, color } : p;
  });
}

// --------------------------------------------------------------------------- trees
export type Tree = { x: number; y: number; h: number; r: number };

/** A few trees outside the plot (not on the road side), well clear of it, spaced along the other sides. */
export function trees(plot: number[][], road: number[][] | null): Tree[] {
  if (plot.length < 3) return [];
  const out: Tree[] = [];
  const cx = plot.reduce((s, p) => s + p[0], 0) / plot.length, cy = plot.reduce((s, p) => s + p[1], 0) / plot.length;
  const onRoad = (x: number, y: number) => !!road && inPoly(road, x, y);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < plot.length; i++) {
    const [ax, ay] = plot[i], [bx, by] = plot[(i + 1) % plot.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 8) continue;
    let nx = (by - ay) / len, ny = -(bx - ax) / len;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    if ((mx + nx - cx) * nx + (my + ny - cy) * ny < (mx - cx) * nx + (my - cy) * ny) { nx = -nx; ny = -ny; }
    const n = Math.max(1, Math.floor(len / 32));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n + (rnd() - 0.5) * 0.12;
      const off = 13 + rnd() * 6;
      const x = ax + (bx - ax) * t + nx * off, y = ay + (by - ay) * t + ny * off;
      if (onRoad(x, y) || inPoly(plot, x, y)) continue;
      out.push({ x, y, h: 15 + rnd() * 8, r: 4.5 + rnd() * 2 });
    }
  }
  return out;
}

export function inPoly(poly: number[][], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
