// Phase 10d: where each piece of furniture stands in 3D and which way it faces.
// The pieces come from the SAME code that draws them in 2D (lib/phase10b/furniture.ts, furnish),
// so the 3D room always matches the 2D plan. Nothing in the 2D code is changed: the way a piece
// faces is read back from its 2D drawing (the headboard of a bed, the back of a sofa, the
// cistern of a WC, the chairs round a dining table ...) and from the wall it stands against.
// Plain data, no three.js, so vitest can test it.
// Coordinates: plan feet, x right, y up the plan, z up from the ground outside.

import type { Door } from "@/lib/phase9/drawing";
import type { Scene, SceneInput } from "@/lib/phase10/scene3d";
import { furnish, type Piece, type Rect, type Shape } from "@/lib/phase10b/furniture";

/** One piece of furniture in 3D. Its own frame: x along the wall it stands against (width w),
 * y out into the room (depth d, the back is at -d/2, the front at +d/2), z up from the floor.
 * yaw turns that frame into the plan (0: the back is on the bottom wall of the room). */
export type Item3 = {
  id: string;
  type: string;            // bed, side table, wardrobe, sofa, armchair, table, tv unit, dining table, dining chair,
                           // counter, wc, basin, shower, car, prayer mat, shelves
  level: number;
  room: string;
  x: number; y: number;    // centre on the plan
  z: number;               // floor level
  w: number; d: number; h: number;
  yaw: number;
  // extras some models need, in the item's own frame
  stove?: [number, number];        // kitchen counter: stove from .. to (along x)
  sink?: [number, number];         // kitchen counter: sink from .. to (along x)
  open?: ("left" | "right" | "front")[];   // shower: sides with no wall (glass there)
  seats?: number;                  // sofa
};

type Side = "bottom" | "top" | "left" | "right";
/** yaw that makes the item's back sit on this wall of the room. */
export const YAW: Record<Side, number> = { bottom: 0, top: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };

const cx = (r: Rect) => (r[0] + r[2]) / 2;
const cy = (r: Rect) => (r[1] + r[3]) / 2;

/** Which side of `box` the hint shape is pressed against (the back of the piece). */
function backFromHint(box: Rect, hint: Rect): Side {
  const hx = cx(hint), hy = cy(hint);
  const d: [Side, number][] = [["bottom", hy - box[1]], ["top", box[3] - hy], ["left", hx - box[0]], ["right", box[2] - hx]];
  d.sort((a, b) => a[1] - b[1]);
  return d[0][0];
}

/** The walls of the room this box touches (inner faces, walls are 0.2 ft into the room). */
function touching(box: Rect, room: Rect, tol = 0.45): Side[] {
  const i: Rect = [room[0] + 0.2, room[1] + 0.2, room[2] - 0.2, room[3] - 0.2];
  const gaps: [Side, number][] = [["bottom", box[1] - i[1]], ["top", i[3] - box[3]], ["left", box[0] - i[0]], ["right", i[2] - box[2]]];
  return gaps.filter(([, g]) => g <= tol).sort((a, b) => a[1] - b[1]).map(([s]) => s);
}

const along = (box: Rect, s: Side) => (s === "bottom" || s === "top" ? box[2] - box[0] : box[3] - box[1]);
const depth = (box: Rect, s: Side) => (s === "bottom" || s === "top" ? box[3] - box[1] : box[2] - box[0]);

const rectShapes = (p: Piece, fill?: string) =>
  p.shapes.filter((s): s is Extract<Shape, { k: "rect" }> => s.k === "rect" && (fill === undefined || s.fill === fill));

/** The back wall of a piece: from a shape that marks its back if it has one, else the wall it
 * touches along its long side. */
function backOf(p: Piece, room: Rect): Side {
  const rects = rectShapes(p);
  let hint: Rect | null = null;
  if (p.what === "bed") hint = rectShapes(p, "dark")[0]?.r ?? null;
  else if (p.what === "sofa") hint = rectShapes(p, "soft")[0]?.r ?? null;
  else if (p.what === "tv unit") hint = rectShapes(p, "dark")[0]?.r ?? null;
  else if (p.what === "wc") hint = rects[0]?.r ?? null;
  if (hint) return backFromHint(p.box, hint);
  const t = touching(p.box, room);
  if (!t.length) return "bottom";
  // pieces stand with their long side on the wall
  return [...t].sort((a, b) => along(p.box, b) - along(p.box, a))[0];
}

/** Turn a plan point into the item's own frame. */
export function toLocal(it: { x: number; y: number; yaw: number }, px: number, py: number): [number, number] {
  const dx = px - it.x, dy = py - it.y, c = Math.cos(it.yaw), s = Math.sin(it.yaw);
  return [dx * c + dy * s, -dx * s + dy * c];
}
/** Turn a point in the item's own frame into the plan. */
export function toPlan(it: { x: number; y: number; yaw: number }, lx: number, ly: number): [number, number] {
  const c = Math.cos(it.yaw), s = Math.sin(it.yaw);
  return [it.x + lx * c - ly * s, it.y + lx * s + ly * c];
}

/** yaw that makes the item's front (+y) point along the plan direction (dx, dy), snapped to the axes. */
export function faceYaw(dx: number, dy: number): number {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? -Math.PI / 2 : Math.PI / 2;
  return dy >= 0 ? 0 : Math.PI;
}

/** All the furniture of the plan in 3D, from the 2D furniture. */
export function furniture3d(input: SceneInput, sc: Scene): Item3[] {
  const out: Item3[] = [];
  for (const f of input.plan.floors) {
    const base = sc.storeys.find((s) => s.level === f.level)?.base;
    if (base === undefined) continue;
    const doors = input.drawing.doors.filter((d) => d.level === f.level) as Door[];
    const wins = input.drawing.windows.filter((w) => w.level === f.level);
    const pieces = furnish(f.rooms as never, doors, wins);
    const rooms = new Map(f.rooms.map((r) => [r.id, [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft] as Rect]));
    pieces.forEach((p, i) => {
      const room = rooms.get(p.room);
      if (!room) return;
      const id = `f-${f.level}-${i}`;
      const z = base;
      const common = { level: f.level, room: p.room, z };
      if (p.what === "dining table") {
        // the 2D piece is the whole set: the first shape is the table, the soft ones the chairs
        const t = rectShapes(p)[0].r;
        const long = t[2] - t[0] >= t[3] - t[1];
        out.push({ ...common, id: `${id}-t`, type: "dining table", x: cx(t), y: cy(t), w: long ? t[2] - t[0] : t[3] - t[1],
          d: long ? t[3] - t[1] : t[2] - t[0], h: 2.5, yaw: long ? 0 : Math.PI / 2 });
        rectShapes(p, "soft").forEach((c, k) => {
          const r = c.r;
          out.push({ ...common, id: `${id}-c${k}`, type: "dining chair", x: cx(r), y: cy(r), w: 1.4, d: 1.4, h: 3.1,
            yaw: faceYaw(cx(t) - cx(r), cy(t) - cy(r)) });
        });
        return;
      }
      if (p.what === "car") {
        const lx = p.box[2] - p.box[0], ly = p.box[3] - p.box[1];
        // nose toward the front of the plot (the road)
        const yaw = ly >= lx ? (sc.front[1] >= 0 ? 0 : Math.PI) : (sc.front[0] >= 0 ? -Math.PI / 2 : Math.PI / 2);
        out.push({ ...common, id, type: "car", x: cx(p.box), y: cy(p.box), w: Math.min(lx, ly), d: Math.max(lx, ly), h: 4.8, yaw });
        return;
      }
      if (p.what === "armchair") {
        // the armchairs face across to each other, at the ends of the sofa
        const sofa = out.filter((o) => o.room === p.room && o.type === "sofa" && o.level === f.level).pop();
        let yaw = 0;
        if (sofa) {
          const [fx, fy] = toPlan(sofa, 0, sofa.d / 2 + 2);       // a point in front of the sofa
          yaw = faceYaw(fx - cx(p.box), fy - cy(p.box));
        } else {
          yaw = faceYaw(cx(room) - cx(p.box), cy(room) - cy(p.box));
        }
        const s = Math.min(p.box[2] - p.box[0], p.box[3] - p.box[1]);
        out.push({ ...common, id, type: "armchair", x: cx(p.box), y: cy(p.box), w: s, d: s, h: 2.8, yaw });
        return;
      }
      if (p.what === "table") {
        // coffee table: lies along the sofa
        const lx = p.box[2] - p.box[0], ly = p.box[3] - p.box[1];
        out.push({ ...common, id, type: "table", x: cx(p.box), y: cy(p.box), w: Math.max(lx, ly), d: Math.min(lx, ly), h: 1.5,
          yaw: lx >= ly ? 0 : Math.PI / 2 });
        return;
      }
      if (p.what === "shower") {
        const t = touching(p.box, room, 0.45);
        const back: Side = t[0] ?? "bottom";
        const it: Item3 = { ...common, id, type: "shower", x: cx(p.box), y: cy(p.box), w: along(p.box, back), d: depth(p.box, back), h: 6.8, yaw: YAW[back] };
        // which of its other sides have no wall
        const sideOf = (s: Side): "left" | "right" | "front" | "back" => {
          const rel: Record<Side, Record<Side, "left" | "right" | "front" | "back">> = {
            bottom: { bottom: "back", top: "front", left: "left", right: "right" },
            top: { top: "back", bottom: "front", right: "left", left: "right" },
            left: { left: "back", right: "front", top: "left", bottom: "right" },
            right: { right: "back", left: "front", bottom: "left", top: "right" },
          };
          return rel[back][s];
        };
        const walls = new Set(t.map(sideOf));
        it.open = (["left", "right", "front"] as const).filter((s) => !walls.has(s));
        out.push(it);
        return;
      }
      const back = backOf(p, room);
      const it: Item3 = { ...common, id, type: p.what, x: cx(p.box), y: cy(p.box), w: along(p.box, back), d: depth(p.box, back),
        h: p.height, yaw: YAW[back] };
      if (p.what === "sofa") it.seats = Math.max(2, Math.round((it.w - 1) / 2.1));
      if (p.what === "counter") {
        // stove and sink positions along the counter, from the 2D drawing
        const rs = rectShapes(p, "white").slice(1);
        const span = (r: Rect): [number, number] => {
          const a = toLocal(it, r[0], r[1])[0], b = toLocal(it, r[2], r[3])[0];
          return [Math.min(a, b), Math.max(a, b)];
        };
        if (rs[0]) it.stove = span(rs[0].r);
        const sink = rectShapes(p).find((s) => s.rx === 0.2);
        if (sink) it.sink = span(sink.r);
      }
      out.push(it);
    });
  }
  return out;
}
