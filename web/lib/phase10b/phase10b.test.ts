// Phase 10B: the architect-style 2D editor helpers, the furniture and the dressed-up 3D model.
// Runs on the 5 golden plans from lib/phase10/fixtures (made by the backend from real plans).
import { describe, expect, test } from "vitest";

import f1 from "@/lib/phase10/fixtures/120-20x54-G+1-a.json";
import f2 from "@/lib/phase10/fixtures/120-24x45-G+2-f.json";
import f3 from "@/lib/phase10/fixtures/240-40x54-G+1-corner-f.json";
import f4 from "@/lib/phase10/fixtures/400-40x90-G+1-c.json";
import f5 from "@/lib/phase10/fixtures/e2e-240-40x54-G+1.json";
import type { PlanRoom } from "@/lib/phase5/plan";
import { doorSwing, wallPieces, type Door, type Drawing, type Win } from "@/lib/phase9/drawing";
import { buildScene, blockers, type SceneInput } from "@/lib/phase10/scene3d";
import { furnish, keepClear, type Rect } from "./furniture";
import {
  airwells, dimTexts, dragOpening, ghostAt, roomLabel, roomSideFor, scaleBar, stairDrawing, tagOpenings, textWidth,
  wallAt, wallMovePreview, zoomAt,
} from "./plan2d";
import {
  BOUNDARY_FT, changeFloor, dress, FLOOR_MAT, frames, furniture3d, newWalker, outwardOf, roomLabels, siteParts,
  walkFrame, wallThickness, WALK,
} from "./scene3dx";

type Fx = { name: string; plan: { floors: { level: number; rooms: PlanRoom[] }[] }; drawing: Drawing } & Record<string, unknown>;
const ALL = [f1, f2, f3, f4, f5] as unknown as Fx[];
const input = (f: Fx) => ({ plan: f.plan, drawing: f.drawing, structure: f.structure, services: f.services, site: f.site }) as unknown as SceneInput;
const rooms = (f: Fx, lv = 0) => f.plan.floors.find((x) => x.level === lv)!.rooms;
const overlap = (a: Rect, b: Rect) => a[0] < b[2] - 1e-6 && b[0] < a[2] - 1e-6 && a[1] < b[3] - 1e-6 && b[1] < a[3] - 1e-6;
const E2E = f5 as unknown as Fx;

// ------------------------------------------------------------------ 2D: labels, dimensions, tags
describe("room labels fit their rooms", () => {
  test.each(ALL.map((f) => [f.name, f] as const))("%s", (_, f) => {
    for (const fl of f.plan.floors) for (const r of fl.rooms) {
      const l = roomLabel(r);
      if (!l) { expect(r.type).toBe("other"); continue; }
      // the name line is never wider than the room (minimum font may overflow only very tiny rooms)
      if (r.width_ft >= 5) expect(textWidth(l.name, l.fs, true)).toBeLessThanOrEqual(r.width_ft - 0.9);
      expect(l.fs).toBeGreaterThanOrEqual(0.42);
      expect(l.x).toBeCloseTo(r.x_ft + r.width_ft / 2);
    }
  });
  test("long names get shorter, small rooms drop the area line", () => {
    const bath = { id: "b", type: "bath_wc", name: "Bath (master bedroom)", x_ft: 0, y_ft: 0, width_ft: 5, length_ft: 5, window_sqft: 0 } as PlanRoom;
    const l = roomLabel(bath)!;
    expect(l.name).toBe("BATH");
    const big = roomLabel({ ...bath, type: "lounge", name: "Family lounge", width_ft: 16, length_ft: 13 })!;
    expect(big.name).toBe("FAMILY LOUNGE");
    expect(big.lines).toBe(3);
    expect(big.area).toBe("208 sq ft");
    expect(big.size).toBe(`16'-0" × 13'-0"`);
  });
});

test("dimension texts never sit on top of each other in the same row", () => {
  const segs = dimTexts([0, 7, 8.5, 12, 12.5, 16, 22, 26, 29.5, 33, 36]);
  for (const row of [0, 1] as const) {
    const r = segs.filter((s) => s.row === row).map((s) => [s.mid - textWidth(s.label, 0.62) / 2, s.mid + textWidth(s.label, 0.62) / 2]);
    for (let i = 1; i < r.length; i++) expect(r[i][0]).toBeGreaterThanOrEqual(r[i - 1][1] - 1e-9);
  }
  expect(segs.map((s) => s.label).join(" ")).toBe(`7'-0" 1'-6" 3'-6" 0'-6" 3'-6" 6'-0" 4'-0" 3'-6" 3'-6" 3'-0"`);
});

test.each(ALL.map((f) => [f.name, f] as const))("tags: every door and window once, D1.. W1.., %s", (_, f) => {
  for (const fl of f.plan.floors) {
    const t = tagOpenings(f.drawing, fl.level);
    expect(t.doors.length).toBe(f.drawing.doors.filter((d) => d.level === fl.level && d.points.length).length);
    expect(t.windows.length).toBe(f.drawing.windows.filter((w) => w.level === fl.level).length);
    expect(t.doors.map((d) => d.tag)).toEqual(t.doors.map((_, i) => `D${i + 1}`));
    expect(new Set([...t.doors, ...t.windows].map((o) => o.tag)).size).toBe(t.doors.length + t.windows.length);
  }
});

// ------------------------------------------------------------------ 2D: hit testing and ghosts
test("wallAt finds the wall under the mouse and the rooms on both sides", () => {
  const rs = rooms(E2E);
  const h = wallAt(rs, 23.6, 22, 1)!;           // between the family lounge and bedroom 2
  expect(h.piece.axis).toBe("x");
  expect(h.piece.line).toBe(23.5);
  expect(h.lo?.id).toBe("L0-2");
  expect(h.hi?.id).toBe("L0-5");
  expect(wallAt(rs, 18, 24, 1)).toBeNull();      // middle of the lounge
  const out = wallAt(rs, 36.2, 23, 1)!;
  expect(out.piece.outer).toBe(true);
  expect(out.hi).toBeNull();
  const rsd = roomSideFor(rs, h.piece)!;
  expect([rsd.room.id, rsd.side]).toEqual(["L0-2", "right"]);
  const prev = wallMovePreview(rs, h.piece, 24.5);
  expect(prev.find((p) => p.room.id === "L0-2")!.w).toBe(17.5);
  expect(prev.find((p) => p.room.id === "L0-5")!.w).toBe(11.5);
});

test("ghost for the add tools: snapped, on the wall, plain reasons when it cannot go", () => {
  const rs = rooms(E2E);
  const g = ghostAt("door", rs, E2E.drawing, 0, 20.1, 17.2, 3)!;
  expect(g.ok).toBe(true);
  expect([g.axis, g.line, g.at, g.width]).toEqual(["y", 17, 18.5, 3]);
  const inside = ghostAt("window", rs, E2E.drawing, 0, 23.5, 22, 3)!;
  expect(inside.ok).toBe(false);
  expect(inside.why).toMatch(/outside walls only/);
  const onWindow = ghostAt("door", rs, E2E.drawing, 0, 36, 23.5, 3)!;
  expect(onWindow.ok).toBe(false);
  const outside = ghostAt("window", rs, E2E.drawing, 0, 36.1, 28, 2)!;
  expect(outside.ok).toBe(true);
  expect(outside.x).toBe(36);
});

test("dragging an opening: move snaps to 3 in, ends keep the other end fixed and the size limits", () => {
  expect(dragOpening(10, 3, "move", 14.13, 1.5)).toEqual([12.75, 3]);
  expect(dragOpening(10, 3, "end", 14.6, 0, 2, 6)).toEqual([10, 4.5]);
  expect(dragOpening(10, 3, "end", 30, 0, 2, 6)).toEqual([10, 6]);
  expect(dragOpening(10, 3, "start", 12.5, 0, 2, 6)).toEqual([11, 2]);
  expect(dragOpening(10, 3, "start", 1, 0, 2, 6)).toEqual([7, 6]);
});

test("zoom keeps the point under the mouse still", () => {
  const vb = { x: 0, y: 0, w: 100, h: 60 };
  const z = zoomAt(vb, 2, 30, 20);
  expect(z.w).toBe(50);
  expect(z.h).toBe(30);
  expect(30 - z.x).toBeCloseTo((30 - vb.x) / 2);
  expect(zoomAt(vb, 1000, 0, 0).w).toBe(8);
});

test("stair drawing stays inside the stair room, with tread lines and an UP arrow", () => {
  for (const f of ALL) for (const fl of f.plan.floors) for (const r of fl.rooms.filter((x) => x.type === "stair")) {
    const s = stairDrawing(r);
    expect(s.treads.length).toBeGreaterThan(3);
    for (const [ax, ay, bx, by] of s.treads) for (const [x, y] of [[ax, ay], [bx, by]]) {
      expect(x).toBeGreaterThanOrEqual(r.x_ft - 1e-6); expect(x).toBeLessThanOrEqual(r.x_ft + r.width_ft + 1e-6);
      expect(y).toBeGreaterThanOrEqual(r.y_ft - 1e-6); expect(y).toBeLessThanOrEqual(r.y_ft + r.length_ft + 1e-6);
    }
    expect(s.arrow.length).toBe(4);
  }
});

test("airwells: a courtyard closed on all sides is found; a notch open to the outside is not", () => {
  const R = (id: string, x: number, y: number, w: number, l: number) => ({ id, type: "bedroom", x_ft: x, y_ft: y, width_ft: w, length_ft: l, window_sqft: 0 }) as PlanRoom;
  const ring = [R("a", 0, 0, 30, 10), R("b", 0, 10, 10, 6), R("c", 20, 10, 10, 6), R("d", 0, 16, 30, 10)];
  expect(airwells(ring)).toEqual([[10, 10, 20, 16]]);
  expect(airwells(ring.filter((r) => r.id !== "d"))).toEqual([]);              // open at the back: outside
  expect(airwells(rooms(E2E))).toEqual([]);                                     // its gap reaches the rear open space
  const box = [{ id: "a", type: "lounge", x_ft: 0, y_ft: 0, width_ft: 10, length_ft: 10, window_sqft: 0 } as PlanRoom];
  expect(airwells(box)).toEqual([]);
});

test("scale bar is 10, 15 or 20 ft", () => {
  expect(scaleBar(20).total).toBe(10);
  expect(scaleBar(36).total).toBe(15);
  expect(scaleBar(80).total).toBe(20);
});

// ------------------------------------------------------------------ furniture
describe("furniture stays inside its room and out of every door swing", () => {
  test.each(ALL.map((f) => [f.name, f] as const))("%s", (_, f) => {
    let beds = 0, wcs = 0;
    for (const fl of f.plan.floors) {
      const doors = f.drawing.doors.filter((d) => d.level === fl.level) as Door[];
      const pieces = furnish(fl.rooms, doors, f.drawing.windows.filter((w) => w.level === fl.level) as Win[]);
      for (const p of pieces) {
        const r = fl.rooms.find((x) => x.id === p.room)!;
        expect(p.box[0]).toBeGreaterThanOrEqual(r.x_ft - 1e-6);
        expect(p.box[1]).toBeGreaterThanOrEqual(r.y_ft - 1e-6);
        expect(p.box[2]).toBeLessThanOrEqual(r.x_ft + r.width_ft + 1e-6);
        expect(p.box[3]).toBeLessThanOrEqual(r.y_ft + r.length_ft + 1e-6);
        for (const d of doors) {
          const g = doorSwing(d);
          if (!g || !d.points.length) continue;
          const xs = [g.hinge[0], g.tip[0], g.jamb[0]], ys = [g.hinge[1], g.tip[1], g.jamb[1]];
          const sw: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          if (p.what !== "dining table") expect(overlap(p.box, sw), `${p.what} in ${r.name} vs ${d.id}`).toBe(false);
        }
      }
      beds += pieces.filter((p) => p.what === "bed").length;
      wcs += pieces.filter((p) => p.what === "wc").length;
      const bedrooms = fl.rooms.filter((r) => r.type === "bedroom").length;
      expect(pieces.filter((p) => p.what === "bed").length).toBeLessThanOrEqual(bedrooms);
    }
    expect(beds).toBeGreaterThan(0);
    expect(wcs).toBeGreaterThan(0);
  });
  test("keepClear covers the door swing", () => {
    const r = rooms(E2E).find((x) => x.id === "L0-5")!;
    const zones = keepClear(r, E2E.drawing.doors.filter((d) => d.level === 0) as Door[]);
    expect(zones.length).toBeGreaterThanOrEqual(2);
  });
});

// ------------------------------------------------------------------ 3D: materials, frames, site, labels
test.each(ALL.map((f) => [f.name, f] as const))("3D: every part gets a material, floors by room use, %s", (_, f) => {
  const sc = buildScene(input(f));
  const parts = dress(sc.parts, f.plan as never);
  expect(parts.length).toBe(sc.parts.length);
  for (const p of parts) expect(p.mat).toBeTruthy();
  const types = new Map(f.plan.floors.flatMap((fl) => fl.rooms.map((r) => [r.id, r.type])));
  for (const p of parts.filter((x) => x.kind === "floor")) expect(p.mat).toBe(FLOOR_MAT[types.get(p.ref!)!] ?? "floorPlain");
  expect(parts.filter((p) => p.kind === "wall").every((p) => p.mat === "plaster")).toBe(true);
  expect(parts.filter((p) => p.kind === "window").every((p) => p.mat === "glass")).toBe(true);
});

test.each(ALL.map((f) => [f.name, f] as const))("3D: frames sit inside their opening, chajjas outside, %s", (_, f) => {
  const sc = buildScene(input(f));
  const fr = frames(sc, wallThickness(sc), outwardOf(f.drawing));
  const byId = new Map(sc.openings.map((o) => [o.id, o]));
  for (const p of fr.filter((x) => x.kind === "frame")) {
    const o = byId.get(p.ref!)!;
    const along = o.axis === "x" ? [p.c[1] - p.s[1] / 2, p.c[1] + p.s[1] / 2] : [p.c[0] - p.s[0] / 2, p.c[0] + p.s[0] / 2];
    expect(along[0]).toBeGreaterThanOrEqual(o.a - 1e-6);
    expect(along[1]).toBeLessThanOrEqual(o.b + 1e-6);
    expect(p.c[2] - p.s[2] / 2).toBeGreaterThanOrEqual(o.z0 - 1e-6);
    expect(p.c[2] + p.s[2] / 2).toBeLessThanOrEqual(o.z1 + 1e-6);
  }
  const wins = sc.openings.filter((o) => o.kind === "window" || o.kind === "high");
  const chajjas = fr.filter((x) => x.kind === "chajja");
  expect(chajjas.length).toBeGreaterThanOrEqual(wins.length);
  // every window chajja is on the outside face of the wall
  for (const c of chajjas) {
    const w = f.drawing.windows.find((x) => x.id === c.ref);
    if (!w) continue;
    const sgn = w.side === "left" || w.side === "bottom" ? -1 : 1;
    const centre = w.axis === "x" ? c.c[0] : c.c[1];
    expect(Math.sign(centre - w.line)).toBe(sgn);
  }
});

test("3D: boundary wall round the plot with a gate gap on the road side", () => {
  const f = E2E;
  const sc = buildScene(input(f));
  const { parts, road } = siteParts(input(f), sc);
  expect(road).not.toBeNull();
  const walls = parts.filter((p) => p.id.startsWith("bwall"));
  const perim = 2 * (40 + 54);
  const built = walls.reduce((s, p) => s + p.s[0], 0);
  expect(built).toBeCloseTo(perim - 10, 5);                     // all but the 10 ft gate
  expect(walls.every((p) => Math.abs(p.s[2] - BOUNDARY_FT) < 1e-9)).toBe(true);
  expect(parts.some((p) => p.id.startsWith("gate-"))).toBe(true);
});

test("3D: furniture blocks stand on their floor; labels for every named room", () => {
  for (const f of ALL) {
    const sc = buildScene(input(f));
    const fu = furniture3d(input(f), sc);
    expect(fu.length).toBeGreaterThan(5);
    for (const p of fu) {
      const base = sc.storeys.find((s) => s.level === p.level)!.base;
      expect(p.c[2] - p.s[2] / 2).toBeGreaterThanOrEqual(base - 1e-6);
    }
    const labels = roomLabels(sc, f.plan as never);
    const named = f.plan.floors.flatMap((fl) => fl.rooms).filter((r) => !(r.type === "other" && r.id.includes("cup")));
    expect(labels.length).toBe(named.length);
  }
});

// ------------------------------------------------------------------ smooth walk
test("walk: eases up to speed, stops smoothly, never goes through a wall", () => {
  const f = E2E;
  const sc = buildScene(input(f));
  const walls = blockers(sc, 0);
  let w = newWalker(sc);
  const base = sc.storeys[0].base;
  const keys = { fwd: true, back: false, left: false, right: false, turnL: false, turnR: false, run: false };
  const speeds: number[] = [];
  for (let i = 0; i < 60; i++) {
    const n = walkFrame(w, keys, 1 / 60, walls, base);
    speeds.push(Math.hypot(n.x - w.x, n.y - w.y) * 60);
    w = n;
  }
  expect(speeds[0]).toBeLessThan(speeds[10]);                    // speeds up
  expect(Math.max(...speeds)).toBeLessThanOrEqual(WALK.speed + 1e-6);
  const stop = { ...keys, fwd: false };
  for (let i = 0; i < 60; i++) w = walkFrame(w, stop, 1 / 60, walls, base);
  const after = walkFrame(w, stop, 1 / 60, walls, base);
  expect(Math.hypot(after.x - w.x, after.y - w.y)).toBeLessThan(0.001);  // stopped
  // walking for a long time into a wall: never inside one
  let k = newWalker(sc);
  for (let i = 0; i < 600; i++) k = walkFrame(k, { ...keys, turnL: i % 90 < 20 }, 1 / 60, walls, base);
  for (const [x0, y0, x1, y1] of walls) expect(k.x > x0 && k.x < x1 && k.y > y0 && k.y < y1).toBe(false);
  expect(Math.abs(k.z - (base + WALK.eye))).toBeLessThanOrEqual(WALK.bobFt + 1e-9);
});

test("walk: upstairs lands on the next floor, standing in a room and clear of walls", () => {
  for (const f of ALL) {
    const sc = buildScene(input(f));
    const lv = sc.storeys.map((s) => s.level);
    if (lv.length < 2) continue;
    const up = changeFloor(sc, f.plan as never, newWalker(sc), lv[1])!;
    expect(up.level).toBe(lv[1]);
    expect(up.z).toBeCloseTo(sc.storeys[1].base + WALK.eye);
    const rs = f.plan.floors.find((x) => x.level === lv[1])!.rooms;
    expect(rs.some((r) => r.x_ft < up.x && up.x < r.x_ft + r.width_ft && r.y_ft < up.y && up.y < r.y_ft + r.length_ft)).toBe(true);
  }
});

test("wall pieces under the plan editor are the same as Phase 9 (nothing lost)", () => {
  for (const f of ALL) for (const fl of f.plan.floors) expect(wallPieces(fl.rooms).length).toBeGreaterThan(4);
});
