// Phase 10B: what the better-looking 3D model adds on top of the Phase 10 scene (plain data, no
// three.js, so vitest can test it):
//   - a material for every part (plaster walls, tiled / marble / wooden floors by room use,
//     stone plinth and stairs, wooden doors, glass, black tank, solar panels ...)
//   - window frames (aluminium, with a middle bar and an outside sill) and door frames
//   - furniture boxes from the 2D furniture (bed, sofa, table, WC, counter, car ...)
//   - a boundary wall round the plot with a gate in front of the main door, the road
//   - room labels for the cutaway and top views
//   - a smoother walk (speeds up and slows down, small head bob), going up and down stairs,
//     and the minimap position
// Coordinates: plan feet, x right, y up the plan, z up from the ground outside.

import type { Door } from "@/lib/phase9/drawing";
import {
  blockers, extent, walkMove, PLINTH_FT, type Part, type Plan3, type Rect, type Scene, type SceneInput,
} from "@/lib/phase10/scene3d";
import { furnish } from "./furniture";
import { signedArea } from "@/lib/plot/geometry";

export type MatKey =
  | "plaster" | "parapet" | "concrete" | "stone" | "marble" | "wood" | "tileS" | "tileL" | "floorPlain"
  | "doorWood" | "frame" | "glass" | "tank" | "solar" | "furn" | "fabric" | "ceramic" | "steel"
  // Phase 10d: furniture, ceilings and lights
  | "fWood" | "velvet" | "linen" | "lampShade" | "screen" | "fruit" | "stoneTop" | "mirror" | "paint" | "carGlass"
  | "rubber" | "lamp" | "tail" | "ceiling" | "skin" | "cloth" | "hair"
  // Phase 10e: building services
  | "pipe" | "duct" | "unit" | "grille";

/** Phase 10d: `shape` picks the solid (box when missing): rounded box, soft (more rounded), cylinder, ball. */
export type XPart = Omit<Part, "kind"> & { kind: string; mat: MatKey; shape?: "box" | "rbox" | "soft" | "cyl" | "sphere" };

/** Which material a room's floor gets. */
export const FLOOR_MAT: Record<string, MatKey> = {
  bedroom: "wood", servant: "wood", prayer: "wood",
  lounge: "marble", living: "marble", drawing: "marble", dining: "marble", passage: "marble",
  kitchen: "tileL", bath: "tileS", bath_wc: "tileS", wc: "tileS", laundry: "tileS",
  porch: "stone", garage: "stone", stair: "marble", store: "floorPlain", other: "floorPlain",
};

/** Instance colour on top of the material's texture (white = the texture as it is). */
export const FLOOR_TINT: Record<string, string> = {
  bedroom: "#e8cfa8", servant: "#e1caa6", prayer: "#e5d2ae",
  lounge: "#f4efe6", living: "#f4efe6", drawing: "#f7f2ea", dining: "#f1ebe1", passage: "#efe9df",
  kitchen: "#e9efe6", bath: "#dce9ef", bath_wc: "#dce9ef", wc: "#dce9ef", laundry: "#dce9ef",
  porch: "#cfc9bf", garage: "#cfc9bf", stair: "#efe9df", store: "#e6e2da", other: "#e6e2da",
};

const KIND_MAT: Record<string, MatKey> = {
  plinth: "stone", slab: "concrete", wall: "plaster", lintel: "plaster", sill: "plaster", column: "plaster",
  door: "doorWood", window: "glass", step: "marble", landing: "marble", parapet: "parapet", mumty: "plaster",
  tank: "tank", solar: "solar", ramp: "stone",
};
const KIND_TINT: Record<string, string> = {
  plinth: "#b8b0a3", slab: "#e9e6e1", wall: "#f6f1e8", lintel: "#f6f1e8", sill: "#f6f1e8", column: "#f6f1e8",
  door: "#ffffff", window: "#ffffff", step: "#f2ede5", landing: "#f2ede5", parapet: "#ece4d6", mumty: "#f1ebe1",
  tank: "#ffffff", solar: "#ffffff", ramp: "#c7c0b4",
};

/** Material and colour for every Phase 10 part. */
export function dress(parts: Part[], plan: Plan3): XPart[] {
  const types = new Map(plan.floors.flatMap((f) => f.rooms.map((r) => [r.id, r.type])));
  return parts.map((p) => {
    if (p.kind === "floor") {
      const t = types.get(p.ref ?? "") ?? "other";
      return { ...p, mat: FLOOR_MAT[t] ?? "floorPlain", color: FLOOR_TINT[t] ?? "#e6e2da" };
    }
    return { ...p, mat: KIND_MAT[p.kind] ?? "plaster", color: KIND_TINT[p.kind] ?? "#ffffff" };
  });
}

const bx = (id: string, kind: string, mat: MatKey, level: number, x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number, color = "#ffffff", ref?: string): XPart => ({
  id, kind, mat, level, ref, color,
  c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], s: [x1 - x0, y1 - y0, z1 - z0],
});

// --------------------------------------------------------------------------- frames
const FR = 0.17;          // frame face width (2 in)
const FD = 0.35;          // frame depth

/** Aluminium window frames (with a middle bar on wide windows and an outside sill ledge) and
 * wooden door frames, for every opening in the scene. */
export function frames(sc: Scene, outer: Map<string, number>, outward: Map<string, 1 | -1> = new Map()): XPart[] {
  const out: XPart[] = [];
  for (const o of sc.openings) {
    // chajja: a concrete sunshade over outside windows and the main door (typical in Karachi)
    const sgn = outward.get(o.id);
    if (sgn && o.kind !== "vent") {
      const t0 = outer.get(`${o.level}:${o.axis}:${Math.round(o.line * 1e4) / 1e4}`) ?? 0.75;
      const depth = o.kind === "main" ? 3 : 1.5, th = 0.3, ext = 0.5;
      const f0 = o.line + sgn * t0 / 2, f1 = f0 + sgn * depth;
      const [p0, p1] = [Math.min(f0, f1), Math.max(f0, f1)];
      out.push(o.axis === "x"
        ? bx(`chajja-${o.id}`, "chajja", "concrete", o.level, p0, o.a - ext, o.z1 + 0.25, p1, o.b + ext, o.z1 + 0.25 + th, "#ece6dc", o.id)
        : bx(`chajja-${o.id}`, "chajja", "concrete", o.level, o.a - ext, p0, o.z1 + 0.25, o.b + ext, p1, o.z1 + 0.25 + th, "#ece6dc", o.id));
    }
    if (o.kind === "arch") continue;
    const isWin = o.kind === "window" || o.kind === "high" || o.kind === "vent";
    const mat: MatKey = isWin ? "frame" : "doorWood";
    const col = isWin ? "#3d4248" : "#6b4428";
    const t = outer.get(`${o.level}:${o.axis}:${Math.round(o.line * 1e4) / 1e4}`) ?? 0.75;
    const d = Math.min(FD, t);
    const P = (a: number, b: number, z0: number, z1: number, id: string, dd = d, off = 0): XPart => (o.axis === "x"
      ? bx(id, "frame", mat, o.level, o.line - dd / 2 + off, a, z0, o.line + dd / 2 + off, b, z1, col, o.id)
      : bx(id, "frame", mat, o.level, a, o.line - dd / 2 + off, z0, b, o.line + dd / 2 + off, z1, col, o.id));
    out.push(P(o.a, o.a + FR, o.z0, o.z1, `fr-${o.id}-a`));
    out.push(P(o.b - FR, o.b, o.z0, o.z1, `fr-${o.id}-b`));
    out.push(P(o.a, o.b, o.z1 - FR, o.z1, `fr-${o.id}-h`));
    if (isWin) {
      out.push(P(o.a, o.b, o.z0, o.z0 + FR, `fr-${o.id}-s`));
      if (o.b - o.a > 3.2) { const m = (o.a + o.b) / 2; out.push(P(m - FR / 2, m + FR / 2, o.z0, o.z1, `fr-${o.id}-m`, d * 0.8)); }
      if (o.kind === "window" && o.z1 - o.z0 > 3) {
        out.push(P(o.a, o.b, o.z0 + (o.z1 - o.z0) * 0.72, o.z0 + (o.z1 - o.z0) * 0.72 + FR * 0.8, `fr-${o.id}-t`, d * 0.8));
      }
      // concrete sill ledge on both faces (sticks out 2 in)
      const ledge = 0.17;
      out.push(o.axis === "x"
        ? { ...bx(`ledge-${o.id}`, "ledge", "concrete", o.level, o.line - t / 2 - ledge, o.a - 0.15, o.z0 - 0.16, o.line + t / 2 + ledge, o.b + 0.15, o.z0, "#e4dfd6", o.id) }
        : { ...bx(`ledge-${o.id}`, "ledge", "concrete", o.level, o.a - 0.15, o.line - t / 2 - ledge, o.z0 - 0.16, o.b + 0.15, o.line + t / 2 + ledge, o.z0, "#e4dfd6", o.id) });
    }
  }
  return out;
}

/** Which way is outside for every window (from its side) and the main door (against its swing). */
export function outwardOf(drawing: { windows: { id: string; side: string }[]; doors: { id: string; kind: string; swing_dir?: number; from: string }[] }): Map<string, 1 | -1> {
  const m = new Map<string, 1 | -1>();
  for (const w of drawing.windows) m.set(w.id, w.side === "left" || w.side === "bottom" ? -1 : 1);
  for (const d of drawing.doors) if ((d.kind === "main" || d.from === "outside") && d.swing_dir) m.set(d.id, (d.swing_dir > 0 ? -1 : 1));
  return m;
}

/** Thickness of every wall line in the scene (from the wall boxes): key "level:axis:line". */
export function wallThickness(sc: Scene): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of sc.parts) {
    if (p.kind !== "wall" || !p.ref) continue;
    const [lv, axis, line] = p.ref.split(":");
    if (axis !== "x" && axis !== "y") continue;
    const k = `${lv}:${axis}:${Math.round(Number(line) * 1e4) / 1e4}`;
    m.set(k, axis === "x" ? p.s[0] : p.s[1]);
  }
  return m;
}

// --------------------------------------------------------------------------- furniture in 3D
const FURN: Record<string, { mat: MatKey; color: string }> = {
  bed: { mat: "fabric", color: "#f3efe8" }, "side table": { mat: "furn", color: "#8b6a4a" },
  wardrobe: { mat: "furn", color: "#a5825e" }, sofa: { mat: "fabric", color: "#7c8a96" }, armchair: { mat: "fabric", color: "#8f9aa5" },
  table: { mat: "furn", color: "#7a5a3c" }, "tv unit": { mat: "furn", color: "#4a4d52" }, "dining table": { mat: "furn", color: "#8a6440" },
  counter: { mat: "furn", color: "#5b5e63" }, wc: { mat: "ceramic", color: "#ffffff" }, basin: { mat: "ceramic", color: "#ffffff" },
  shower: { mat: "ceramic", color: "#e9f1f4" }, car: { mat: "steel", color: "#9aa7b4" }, "prayer mat": { mat: "fabric", color: "#2f6b4f" },
  shelves: { mat: "furn", color: "#b39a7c" },
};

/** The 2D furniture of every floor as simple 3D blocks standing on that floor. */
export function furniture3d(input: SceneInput, sc: Scene): XPart[] {
  const out: XPart[] = [];
  for (const f of input.plan.floors) {
    const base = sc.storeys.find((s) => s.level === f.level)?.base;
    if (base === undefined) continue;
    const doors = input.drawing.doors.filter((d) => d.level === f.level) as Door[];
    const wins = input.drawing.windows.filter((w) => w.level === f.level);
    // furnish() takes Phase 5 rooms; Room3 has the same fields it reads
    const pieces = furnish(f.rooms as never, doors, wins);
    pieces.forEach((p, i) => {
      const st = FURN[p.what] ?? { mat: "furn" as MatKey, color: "#a89d90" };
      const [x0, y0, x1, y1] = p.box;
      const z = base + 0.03;
      const id = `furn-${f.level}-${i}`;
      if (p.what === "bed") {
        out.push(bx(`${id}-b`, "furniture", "furn", f.level, x0, y0, z, x1, y1, z + 1.0, "#8b6a4a", p.room));
        out.push(bx(`${id}-m`, "furniture", "fabric", f.level, x0 + 0.1, y0 + 0.1, z + 1.0, x1 - 0.1, y1 - 0.1, z + 1.75, "#f5f2ec", p.room));
      } else if (p.what === "car") {
        out.push(bx(`${id}-b`, "furniture", "steel", f.level, x0, y0, z + 0.6, x1, y1, z + 3.0, st.color, p.room));
        const long = y1 - y0 > x1 - x0;
        const [cx0, cy0, cx1, cy1] = long ? [x0 + 0.4, y0 + 3.5, x1 - 0.4, y1 - 4.5] : [x0 + 4.5, y0 + 0.4, x1 - 3.5, y1 - 0.4];
        out.push(bx(`${id}-c`, "furniture", "glass", f.level, cx0, cy0, z + 3.0, cx1, cy1, z + 4.7, "#ffffff", p.room));
      } else if (p.what === "counter") {
        out.push(bx(`${id}-b`, "furniture", "furn", f.level, x0, y0, z, x1, y1, z + 2.75, "#e9e3d8", p.room));
        out.push(bx(`${id}-t`, "furniture", "stone", f.level, x0 - 0.04, y0 - 0.04, z + 2.75, x1 + 0.04, y1 + 0.04, z + 2.9, "#3f4246", p.room));
      } else if (p.what === "dining table" || p.what === "table") {
        out.push(bx(`${id}-t`, "furniture", st.mat, f.level, x0 + (p.what === "dining table" ? 1.7 : 0), y0 + (p.what === "dining table" ? 1.7 : 0),
          z + p.height - 0.15, x1 - (p.what === "dining table" ? 1.7 : 0), y1 - (p.what === "dining table" ? 1.7 : 0), z + p.height, st.color, p.room));
        if (p.what === "table") out.push(bx(`${id}-l`, "furniture", st.mat, f.level, x0 + 0.3, y0 + 0.3, z, x1 - 0.3, y1 - 0.3, z + p.height - 0.15, st.color, p.room));
        else out.push(bx(`${id}-l`, "furniture", st.mat, f.level, x0 + 2.2, y0 + 2.2, z, x1 - 2.2, y1 - 2.2, z + p.height - 0.15, st.color, p.room));
      } else {
        out.push(bx(id, "furniture", st.mat, f.level, x0, y0, z, x1, y1, z + p.height, st.color, p.room));
      }
    });
  }
  return out;
}

// --------------------------------------------------------------------------- site: boundary wall, gate, road
export const BOUNDARY_FT = 5;          // ASSUMED: 5 ft boundary wall (Karachi houses usually have one)
export const GATE_FT = 10;

/** A boundary wall on every plot side, with a gate gap on the road side in front of the main
 * door (or the middle of the road side), and the road strip outside the front. */
export function siteParts(input: SceneInput, sc: Scene): { parts: XPart[]; road: number[][] | null } {
  const corners = input.site?.corners ?? [];
  if (corners.length < 3) return { parts: [], road: null };
  // The plot editor accepts both drawing directions. Keep side indices intact
  // so each gate, road and width still belongs to the side the user selected.
  const winding = Math.sign(signedArea(corners.map(([x, y]) => ({ x, y }))));
  const out: XPart[] = [];
  const t = 0.375;
  const front = new Set(input.site?.front ?? []);
  (input.site?.edges ?? []).forEach((e, i) => { if (e.tag === "road") front.add(i); });
  const main = input.drawing.doors.find((d) => d.kind === "main" && d.points?.length);
  const mainPt = main ? (main.axis === "x" ? [main.line, main.at_ft + main.width_ft / 2] : [main.at_ft + main.width_ft / 2, main.line]) : null;
  if (!front.size && mainPt) {
    // no road side known: the plot side nearest the main door
    let best = -1, bd = Infinity;
    for (let i = 0; i < corners.length; i++) {
      const [ax, ay] = corners[i], [bx2, by2] = corners[(i + 1) % corners.length];
      const L2 = (bx2 - ax) ** 2 + (by2 - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((mainPt[0] - ax) * (bx2 - ax) + (mainPt[1] - ay) * (by2 - ay)) / L2));
      const d = Math.hypot(ax + t * (bx2 - ax) - mainPt[0], ay + t * (by2 - ay) - mainPt[1]);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) front.add(best);
  }
  let road: number[][] | null = null;
  // only straight walls along axis-parallel edges are drawn as boxes; others as turned boxes
  for (let i = 0; i < corners.length; i++) {
    const [ax, ay] = corners[i], [bx2, by2] = corners[(i + 1) % corners.length];
    const len = Math.hypot(bx2 - ax, by2 - ay);
    if (len < 0.5) continue;
    const ux = (bx2 - ax) / len, uy = (by2 - ay) / len;
    const yaw = Math.atan2(uy, ux);
    let gaps: [number, number][] = [];
    if (front.has(i) && winding) {
      const along = mainPt ? (mainPt[0] - ax) * ux + (mainPt[1] - ay) * uy : len / 2;
      const g0 = Math.max(0.5, Math.min(len - GATE_FT - 0.5, along - GATE_FT / 2));
      gaps = [[g0, g0 + GATE_FT]];
      const nx = winding * uy, ny = -winding * ux;
      const width = input.site?.edges?.[i]?.road_width_ft;
      const w = width && Number.isFinite(width) && width > 0 ? width : 30;
      road = [[ax, ay], [bx2, by2], [bx2 + nx * w, by2 + ny * w], [ax + nx * w, ay + ny * w]];
    }
    let s = 0;
    const pieces: [number, number][] = [];
    for (const [g0, g1] of gaps) { if (g0 > s) pieces.push([s, g0]); s = g1; }
    if (s < len) pieces.push([s, len]);
    pieces.forEach(([p, q], j) => {
      const mid = (p + q) / 2;
      const cx = ax + ux * mid, cy = ay + uy * mid;
      out.push({ id: `bwall-${i}-${j}`, kind: "boundary", mat: "parapet", level: -9, color: "#e6dccb",
        c: [cx, cy, BOUNDARY_FT / 2], s: [q - p, t, BOUNDARY_FT], yaw });
      out.push({ id: `bcap-${i}-${j}`, kind: "boundary", mat: "concrete", level: -9, color: "#d3ccbf",
        c: [cx, cy, BOUNDARY_FT + 0.1], s: [q - p + 0.1, t + 0.2, 0.2], yaw });
    });
    for (const [g0, g1] of gaps) {
      for (const g of [g0, g1]) {
        const cx = ax + ux * g, cy = ay + uy * g;
        out.push({ id: `gpost-${i}-${g}`, kind: "boundary", mat: "stone", level: -9, color: "#a89f90",
          c: [cx, cy, (BOUNDARY_FT + 1) / 2], s: [1.1, 1.1, BOUNDARY_FT + 1], yaw });
      }
      // a dark steel gate, half open
      const gl = (g1 - g0) / 2 - 0.3;
      const hx = ax + ux * (g0 + 0.6), hy = ay + uy * (g0 + 0.6);
      const gyaw = yaw - winding * Math.PI / 3;
      out.push({ id: `gate-${i}`, kind: "boundary", mat: "steel", level: -9, color: "#59606a",
        c: [hx + Math.cos(gyaw) * gl / 2, hy + Math.sin(gyaw) * gl / 2, 2.6], s: [gl, 0.12, 4.6], yaw: gyaw });
    }
  }
  void sc;
  return { parts: out, road };
}

// --------------------------------------------------------------------------- labels
export type Label3 = { id: string; text: string; sub: string; level: number; pos: [number, number, number] };

export function roomLabels(sc: Scene, plan: Plan3): Label3[] {
  const out: Label3[] = [];
  for (const f of plan.floors) {
    const st = sc.storeys.find((s) => s.level === f.level);
    if (!st) continue;
    for (const r of f.rooms) {
      if (r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup")) continue;
      const nm = (r.name ?? r.type).replace(/\s*\(.*\)\s*/g, "");
      out.push({ id: r.id, text: nm.toUpperCase(), sub: `${Math.round(r.width_ft * r.length_ft)} sq ft`, level: f.level,
        pos: [r.x_ft + r.width_ft / 2, r.y_ft + r.length_ft / 2, st.base + 0.15] });
    }
  }
  return out;
}

// --------------------------------------------------------------------------- smooth walking
export type Walker = { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vy: number;
  bob: number; level: number; tYaw: number; tPitch: number };
export type WalkKeys = { fwd: boolean; back: boolean; left: boolean; right: boolean; turnL: boolean; turnR: boolean; run: boolean };

// Phase 10e: faster (was 4.6 / 10 ft a second), quicker to start and stop, quicker to turn
export const WALK = { speed: 7.5, run: 15, accel: 12, turn: 2.4, lookEase: 14, bobFt: 0.07, bobHz: 2.2, eye: 5.5 };

/** One frame of walking: speeds up and slows down smoothly, turns, eases the view toward
 * where the mouse points, slides along walls and bobs the head a little while moving. */
export function walkFrame(w: Walker, keys: WalkKeys, dt: number, walls: Rect[], baseZ: number): Walker {
  const t = Math.min(dt, 0.05);
  const tYaw = w.tYaw + (Number(keys.turnL) - Number(keys.turnR)) * WALK.turn * t;
  const ease = 1 - Math.exp(-WALK.lookEase * t);
  const yaw = w.yaw + (tYaw - w.yaw) * ease;
  const pitch = w.pitch + (w.tPitch - w.pitch) * ease;
  const f = Number(keys.fwd) - Number(keys.back), s = Number(keys.left) - Number(keys.right);
  const n = Math.hypot(f, s) || 1;
  const sp = keys.run ? WALK.run : WALK.speed;
  const wx = ((f * Math.cos(yaw) - s * Math.sin(yaw)) / n) * sp * (f || s ? 1 : 0);
  const wy = ((f * Math.sin(yaw) + s * Math.cos(yaw)) / n) * sp * (f || s ? 1 : 0);
  const a = 1 - Math.exp(-WALK.accel * t);
  const vx = w.vx + (wx - w.vx) * a, vy = w.vy + (wy - w.vy) * a;
  const [x, y] = walkMove(w.x, w.y, vx * t, vy * t, walls);
  const moved = Math.hypot(x - w.x, y - w.y);
  const bob = moved > 1e-4 ? w.bob + t * WALK.bobHz * Math.PI * 2 * Math.min(1.6, Math.hypot(vx, vy) / WALK.speed) : w.bob * (1 - a);
  const z = baseZ + WALK.eye + Math.sin(bob) * WALK.bobFt * Math.min(1, Math.hypot(vx, vy) / WALK.speed);
  return { ...w, x, y, z, yaw, pitch, vx: moved > 1e-4 ? vx : vx * 0.5, vy: moved > 1e-4 ? vy : vy * 0.5, bob, tYaw };
}

/** Where to stand after taking the stairs to another floor: the same spot if it is inside a
 * room there and clear of walls, else the middle of that floor's stair room (or its first room). */
export function changeFloor(sc: Scene, plan: Plan3, w: Walker, level: number): Walker | null {
  const st = sc.storeys.find((s) => s.level === level);
  const f = plan.floors.find((x) => x.level === level);
  if (!st || !f || !f.rooms.length) return null;
  const walls = blockers(sc, level);
  const inside = f.rooms.some((r) => r.x_ft + 0.8 < w.x && w.x < r.x_ft + r.width_ft - 0.8 && r.y_ft + 0.8 < w.y && w.y < r.y_ft + r.length_ft - 0.8);
  const clear = !walls.some(([x0, y0, x1, y1]) => w.x > x0 - 0.8 && w.x < x1 + 0.8 && w.y > y0 - 0.8 && w.y < y1 + 0.8);
  if (inside && clear) return { ...w, level, z: st.base + WALK.eye, vx: 0, vy: 0 };
  const r = f.rooms.find((x) => x.type === "stair") ?? f.rooms.find((x) => x.type === "passage" || x.type === "lounge") ?? f.rooms[0];
  // stand in the landing half of the stair (the far end), facing back down the room
  const longY = r.length_ft >= r.width_ft;
  const x = longY ? r.x_ft + r.width_ft * 0.5 : r.x_ft + r.width_ft * 0.82;
  const y = longY ? r.y_ft + r.length_ft * 0.82 : r.y_ft + r.length_ft * 0.5;
  // face the middle of the floor (where the rooms are), not the stair wall
  const xs = f.rooms.flatMap((q) => [q.x_ft, q.x_ft + q.width_ft]), ys = f.rooms.flatMap((q) => [q.y_ft, q.y_ft + q.length_ft]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const yaw = Math.abs(cx - x) + Math.abs(cy - y) > 1 ? Math.atan2(cy - y, cx - x) : w.yaw;
  return { ...w, level, x, y, z: st.base + WALK.eye, vx: 0, vy: 0, yaw, tYaw: yaw, pitch: 0, tPitch: 0 };
}

export function newWalker(sc: Scene, level?: number): Walker {
  const lv = level ?? sc.start.level;
  const base = sc.storeys.find((s) => s.level === lv)?.base ?? PLINTH_FT;
  const yaw = Math.atan2(sc.start.look[1], sc.start.look[0]);
  return { x: sc.start.x, y: sc.start.y, z: base + WALK.eye, yaw, tYaw: yaw, pitch: -0.05, tPitch: -0.05, vx: 0, vy: 0, bob: 0, level: lv };
}

/** Room the walker is in (for the walk overlay). */
export function roomAt(plan: Plan3, level: number, x: number, y: number): string | null {
  const f = plan.floors.find((p) => p.level === level);
  const r = f?.rooms.find((q) => q.x_ft <= x && x <= q.x_ft + q.width_ft && q.y_ft <= y && y <= q.y_ft + q.length_ft);
  return r ? (r.name ?? r.type) : null;
}

export { extent };
