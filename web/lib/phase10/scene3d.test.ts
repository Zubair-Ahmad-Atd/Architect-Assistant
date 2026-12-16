// Phase 10 tests: the 3D scene is built from the same data as 2D, checked on every golden plan.
import { describe, expect, it } from "vitest";

import {
  area, blockers, buildScene, cut, DOOR_HEAD_FT, extent, itemsIn2D, outline, PARAPET_FT, PLINTH_FT,
  presetCamera, rectOf, rectUnion, solarLayout, stairParts, storeys, visibleParts, walkMove, wallKey,
  wallPieces, EYE_FT, CU_FT_PER_GAL, type Part, type Rect, type Room3, type SceneInput,
} from "./scene3d";

import f1 from "./fixtures/120-20x54-G+1-a.json";
import f2 from "./fixtures/120-24x45-G+2-f.json";
import f3 from "./fixtures/240-40x54-G+1-corner-f.json";
import f4 from "./fixtures/400-40x90-G+1-c.json";
import f5 from "./fixtures/e2e-240-40x54-G+1.json";

type Fixture = SceneInput & {
  name: string;
  expect2d: { floors: { level: number; walls: { axis: string; line: number; s: number; e: number; outer: boolean; solid: number[][] }[];
    doors: string[]; windows: string[] }[] };
};
const FIXTURES = [f1, f2, f3, f4, f5] as unknown as Fixture[];
const scenes = FIXTURES.map((f) => ({ f, sc: buildScene(f) }));
const near = (a: number, b: number, tol = 1e-3) => Math.abs(a - b) <= tol;
const overlap = (a: number[], b: number[], tol = 1e-3) =>
  a[0] < b[3] - tol && b[0] < a[3] - tol && a[1] < b[4] - tol && b[1] < a[4] - tol && a[2] < b[5] - tol && b[2] < a[5] - tol;

/** Is (x, y) covered by the slab rectangles (sampling point inside, not on an edge). */
const inRects = (rs: Rect[], x: number, y: number) => rs.some((r) => r[0] < x && x < r[2] && r[1] < y && y < r[3]);

describe.each(scenes.map((s) => [s.f.name, s] as const))("golden plan %s", (_name, { f, sc }) => {
  const levels = f.plan.floors.map((fl) => fl.level).sort((a, b) => a - b);
  const t = sc.slabFt;

  it("floor heights stack from the plinth with the structure's slab thickness", () => {
    expect(t).toBeCloseTo(((f.structure as { slab: { thick_in: number } }).slab.thick_in) / 12, 6);
    let base = PLINTH_FT;
    for (const lv of levels) {
      const s = sc.storeys.find((x) => x.level === lv)!;
      const fl = f.plan.floors.find((x) => x.level === lv)!;
      expect(s.base).toBeCloseTo(base, 4);
      expect(s.wallTop).toBeCloseTo(base + fl.floor_height_ft! - t, 4);
      expect(s.wallTop - s.base).toBeGreaterThanOrEqual(fl.clear_height_ft! - 1e-6);
      base += fl.floor_height_ft!;
    }
    expect(sc.roofZ).toBeCloseTo(base, 4);
  });

  it("slabs: each floor slab covers the rooms below and above, with a hole over every stair", () => {
    for (const lv of [...levels.slice(1), sc.roofLevel]) {
      const slabs = sc.parts.filter((p) => p.kind === "slab" && p.level === lv && p.id.startsWith("slab-"));
      expect(slabs.length).toBeGreaterThan(0);
      const top = lv === sc.roofLevel ? sc.roofZ : sc.storeys.find((s) => s.level === lv)!.base;
      for (const p of slabs) {
        const e = extent(p);
        expect(e[5]).toBeCloseTo(top, 4);
        expect(e[5] - e[2]).toBeCloseTo(t, 4);
      }
      const rs = slabs.map((p) => { const e = extent(p); return [e[0], e[1], e[3], e[4]] as Rect; });
      // no two slab pieces overlap
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const [a, b] = [rs[i], rs[j]];
        expect(a[0] < b[2] - 1e-6 && b[0] < a[2] - 1e-6 && a[1] < b[3] - 1e-6 && b[1] < a[3] - 1e-6).toBe(false);
      }
      // sample every 0.5 ft: slab exactly where a room is below or above, and not over a stair
      const below = f.plan.floors.find((x) => x.level === lv - 1)!.rooms;
      const above = f.plan.floors.find((x) => x.level === lv)?.rooms ?? [];
      const all = [...below, ...above].map(rectOf);
      const holes = below.filter((r) => r.type === "stair").map(rectOf);
      expect(holes.length).toBeGreaterThan(0);
      const [x0, y0, x1, y1] = [Math.min(...all.map((r) => r[0])), Math.min(...all.map((r) => r[1])),
        Math.max(...all.map((r) => r[2])), Math.max(...all.map((r) => r[3]))];
      for (let x = x0 + 0.13; x < x1; x += 0.5) for (let y = y0 + 0.13; y < y1; y += 0.5) {
        expect(inRects(rs, x, y)).toBe(inRects(all, x, y) && !inRects(holes, x, y));
      }
    }
  });

  it("walls: every 2D wall piece is in 3D once, with exactly the solid parts the PDF draws", () => {
    for (const fl of f.expect2d.floors) {
      const walls3d = sc.parts.filter((p) => p.kind === "wall" && p.level === fl.level);
      const keys3d = new Set(walls3d.map((p) => p.ref));
      const keys2d = fl.walls.map((w) => wallKey(fl.level, w));
      expect(new Set(keys2d).size).toBe(keys2d.length);
      expect([...keys3d].sort()).toEqual(keys2d.filter((k) => fl.walls.find((w) => wallKey(fl.level, w) === k)!.solid.length).sort());
      for (const w of fl.walls) {
        const mine = walls3d.filter((p) => p.ref === wallKey(fl.level, w)).map((p) => {
          const e = extent(p);
          return w.axis === "x" ? [e[1], e[4]] : [e[0], e[3]];
        }).sort((a, b) => a[0] - b[0]);
        expect(mine.length).toBe(w.solid.length);
        mine.forEach(([a, b], i) => { expect(a).toBeCloseTo(w.solid[i][0], 3); expect(b).toBeCloseTo(w.solid[i][1], 3); });
        // thickness: 9 in outside, 4.5 in inside
        for (const p of walls3d.filter((q) => q.ref === wallKey(fl.level, w))) {
          expect(w.axis === "x" ? p.s[0] : p.s[1]).toBeCloseTo(w.outer ? 0.75 : 0.375, 6);
        }
      }
    }
  });

  it("every 2D door and window appears exactly once in 3D, in a wall, with its gap open", () => {
    for (const fl of f.expect2d.floors) {
      const ops = sc.openings.filter((o) => o.level === fl.level);
      const doors = ops.filter((o) => ["door", "main", "arch"].includes(o.kind)).map((o) => o.id).sort();
      const wins = ops.filter((o) => ["window", "high", "vent"].includes(o.kind)).map((o) => o.id).sort();
      expect(doors).toEqual([...fl.doors].sort());
      expect(wins).toEqual([...fl.windows].sort());
      for (const id of fl.windows) expect(sc.parts.filter((p) => p.kind === "window" && p.ref === id)).toHaveLength(1);
      for (const id of fl.doors) expect(sc.parts.filter((p) => p.kind === "door" && p.ref === id).length).toBeLessThanOrEqual(1);
      const solids = sc.parts.filter((p) => p.level === fl.level && ["wall", "lintel", "sill"].includes(p.kind));
      for (const o of ops) {
        expect(o.wall, `${o.id} sits in a wall`).not.toBeNull();
        // the opening as a box through the wall
        const box = o.axis === "x" ? [o.line - 0.5, o.a, o.z0, o.line + 0.5, o.b, o.z1] : [o.a, o.line - 0.5, o.z0, o.b, o.line + 0.5, o.z1];
        // nothing of its own wall line is left in the gap (a crossing wall may touch the jamb, as in 2D)
        for (const p of solids.filter((q) => q.ref === o.wall)) expect(overlap(extent(p), box), `${p.id} blocks ${o.id}`).toBe(false);
        for (const p of solids.filter((q) => q.ref !== o.wall)) {
          const e = extent(p);
          const into = o.axis === "x" ? Math.min(e[4], o.b) - Math.max(e[1], o.a) : Math.min(e[3], o.b) - Math.max(e[0], o.a);
          if (overlap(e, box)) expect(into, `${p.id} in ${o.id}`).toBeLessThanOrEqual(0.375 / 2 + 1e-6);
        }
        // above a door, a lintel; under a window, a sill wall
        const s = sc.storeys.find((x) => x.level === fl.level)!;
        if (["door", "main", "arch"].includes(o.kind)) {
          expect(o.z0).toBeCloseTo(s.base, 6);
          expect(o.z1).toBeCloseTo(s.base + DOOR_HEAD_FT, 6);
          expect(solids.filter((p) => p.id === `lintel-${o.id}`)).toHaveLength(1);
        } else {
          expect(solids.filter((p) => p.id === `sill-${o.id}`)).toHaveLength(1);
        }
      }
    }
  });

  it("door leaves stand open in the room they serve", () => {
    const rooms = Object.fromEntries(f.plan.floors.flatMap((fl) => fl.rooms.map((r) => [r.id, r])));
    for (const d of f.drawing.doors.filter((x) => (x.kind === "door" || x.kind === "main") && x.hinge !== undefined)) {
      const p = sc.parts.find((q) => q.kind === "door" && q.ref === d.id)!;
      expect(p).toBeTruthy();
      const e = extent(p), r = rooms[d.swing_into!];
      expect(e[0]).toBeGreaterThanOrEqual(r.x_ft - 1e-6);
      expect(e[3]).toBeLessThanOrEqual(r.x_ft + r.width_ft + 1e-6);
      expect(e[1]).toBeGreaterThanOrEqual(r.y_ft - 1e-6);
      expect(e[4]).toBeLessThanOrEqual(r.y_ft + r.length_ft + 1e-6);
    }
  });

  it("stairs: equal risers no higher than the plan allows, all inside the stair room, reaching the next floor", () => {
    const maxR = (f.plan.stair?.riser_in ?? 6.5) / 12;
    for (const fl of f.plan.floors) for (const r of fl.rooms.filter((x) => x.type === "stair")) {
      const s = sc.storeys.find((x) => x.level === fl.level)!;
      const steps = sc.parts.filter((p) => p.ref === r.id && (p.kind === "step" || p.kind === "landing"));
      const fl3 = stairParts(r, fl.level, s.base, s.height, f.plan.stair, f.drawing.doors.filter((d) => d.level === fl.level));
      expect(fl3.riser).toBeLessThanOrEqual(maxR + 1e-9);
      expect(fl3.riser * fl3.risers).toBeCloseTo(s.height, 6);
      // treads + landing = risers - 1 levels (the last riser steps onto the floor above)
      const tops = [...new Set(steps.map((p) => Math.round(extent(p)[5] * 1e4) / 1e4))].sort((a, b) => a - b);
      expect(tops.length).toBe(fl3.risers - 1);
      tops.forEach((z, i) => expect(z - s.base).toBeCloseTo((i + 1) * fl3.riser, 4));
      expect(s.base + s.height - tops[tops.length - 1]).toBeCloseTo(fl3.riser, 4);
      for (const p of steps) {
        const e = extent(p);
        expect(e[0]).toBeGreaterThanOrEqual(r.x_ft - 1e-6);
        expect(e[3]).toBeLessThanOrEqual(r.x_ft + r.width_ft + 1e-6);
        expect(e[1]).toBeGreaterThanOrEqual(r.y_ft - 1e-6);
        expect(e[4]).toBeLessThanOrEqual(r.y_ft + r.length_ft + 1e-6);
        expect(e[2]).toBeCloseTo(s.base, 6);
      }
      expect(fl3.going).toBeGreaterThan(0.6);   // at least about 7 in even in a short room
    }
  });

  it("columns stand on every floor the structure gives them, and stop under the slab", () => {
    for (const c of f.drawing.columns) {
      const ps = sc.parts.filter((p) => p.kind === "column" && p.ref === c.id);
      expect(ps.length).toBeGreaterThan(0);
      for (const p of ps) {
        const s = sc.storeys.find((x) => x.level === p.level)!;
        expect(extent(p)[5]).toBeCloseTo(s.wallTop, 6);
        expect(p.c[0]).toBeCloseTo(c.x_ft, 6);
        expect(p.c[1]).toBeCloseTo(c.y_ft, 6);
      }
    }
  });

  it("roof: parapet on the open edges, stair cover, tank and solar from the services", () => {
    const par = sc.parts.filter((p) => p.kind === "parapet" && p.level === sc.roofLevel);
    expect(par.length).toBeGreaterThanOrEqual(3);
    for (const p of par) expect(extent(p)[5]).toBeCloseTo(sc.roofZ + PARAPET_FT, 6);
    // parapet length = the roof outline except along the stair hole
    const roof = sc.parts.filter((p) => p.kind === "slab" && p.level === sc.roofLevel && p.id.startsWith("slab-"))
      .map((p) => { const e = extent(p); return [e[0], e[1], e[3], e[4]] as Rect; });
    const edges = outline(roof, f.plan.floors[f.plan.floors.length - 1].rooms.filter((r) => r.type === "stair").map(rectOf));
    const len = edges.reduce((s, e) => s + e.e - e.s, 0);
    const parLen = par.reduce((s, p) => s + Math.max(p.s[0], p.s[1]), 0);
    expect(parLen).toBeCloseTo(len, 3);
    expect(sc.parts.filter((p) => p.kind === "mumty").length).toBeGreaterThan(0);
    const gal = Number(f.services?.overhead_tank_gal ?? 0);
    const tank = sc.parts.find((p) => p.kind === "tank");
    if (gal) {
      expect(tank).toBeTruthy();
      expect(tank!.s[0] * tank!.s[1] * tank!.s[2]).toBeCloseTo(gal * CU_FT_PER_GAL, 3);
    }
    const kw = Number(f.services?.solar_kw ?? 0);
    const panels = sc.parts.filter((p) => p.kind === "solar");
    if (kw) expect(panels.length + (sc.notes.some((n) => n.includes("solar")) ? 1 : 0)).toBeGreaterThan(0);
    else expect(panels).toHaveLength(0);
    for (const p of panels) expect(p.tiltX).toBeGreaterThan(0);
  });

  it("preset views look at the house; walkthrough eye is 5.5 ft above the floor", () => {
    for (const v of ["top", "front", "corner"] as const) {
      const cam = presetCamera(v, sc);
      const d = Math.hypot(cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]);
      expect(d).toBeGreaterThan(20);
    }
    const w = presetCamera("walk", sc);
    expect(w.position[2]).toBeCloseTo(PLINTH_FT + EYE_FT, 6);
    expect(w.target[2]).toBeCloseTo(w.position[2], 6);
    // the walk starts inside the house, not inside a wall
    const walls = blockers(sc, sc.start.level);
    const [x, y] = walkMove(sc.start.x, sc.start.y, 0, 0, walls);
    expect(walls.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1)).toBe(false);
    expect([x, y]).toEqual([sc.start.x, sc.start.y]);
  });

  it("cutaway hides every floor above the chosen one", () => {
    for (const lv of levels) {
      const vis = visibleParts(sc, lv, true);
      expect(vis.every((p) => p.level <= lv)).toBe(true);
      expect(vis.some((p) => p.level === lv && p.kind === "wall")).toBe(true);
      expect(vis.some((p) => p.kind === "slab" && p.level === lv + 1)).toBe(false);
    }
    expect(visibleParts(sc, 0, false)).toHaveLength(sc.parts.length);
  });

  it("2D items helper agrees with the server's 2D list", () => {
    const mine = itemsIn2D(f);
    for (const fl of f.expect2d.floors) {
      const m = mine.find((x) => x.level === fl.level)!;
      expect(m.walls.sort()).toEqual(fl.walls.map((w) => wallKey(fl.level, w)).sort());
      expect(m.doors.sort()).toEqual([...fl.doors].sort());
      expect(m.windows.sort()).toEqual([...fl.windows].sort());
    }
  });

  it("builds fast enough to follow every 2D edit", () => {
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) buildScene(f);
    expect((performance.now() - t0) / 10).toBeLessThan(100);
  });
});

describe("ramp", () => {
  const { f, sc } = scenes.find((s) => s.f.drawing.ramp?.fits)!;
  it("rises from the ground to the plinth along the drawn run", () => {
    const ramp = sc.parts.find((p) => p.id === "ramp")!;
    const land = sc.parts.find((p) => p.id === "ramp-landing")!;
    expect(extent(land)[5]).toBeCloseTo(PLINTH_FT, 6);
    const r = f.drawing.ramp!;
    const tilt = Math.abs(ramp.tiltX ?? ramp.tiltY ?? 0);
    expect(Math.tan(tilt)).toBeCloseTo(r.rise_ft / r.run_ft, 6);
    expect(r.rise_ft / r.run_ft).toBeLessThanOrEqual(1 / 12 + 1e-9);
  });
});

describe("pieces", () => {
  const room = (id: string, type: string, x: number, y: number, w: number, l: number): Room3 =>
    ({ id, type, x_ft: x, y_ft: y, width_ft: w, length_ft: l });

  it("rectUnion merges rooms and cuts holes without overlaps", () => {
    const u = rectUnion([[0, 0, 10, 10], [5, 5, 15, 15]], [[0, 0, 2, 2]]);
    expect(area(u)).toBeCloseTo(100 + 100 - 25 - 4, 6);
    expect(rectUnion([[0, 0, 10, 10], [10, 0, 20, 10]])).toEqual([[0, 0, 20, 10]]);
  });

  it("outline skips edges next to a hole", () => {
    const rs = rectUnion([[0, 0, 10, 10]], [[0, 0, 3, 3]]);
    const all = outline(rs);
    expect(all.reduce((s, e) => s + e.e - e.s, 0)).toBeCloseTo(40, 6);
    expect(outline(rs, [[0, 0, 3, 3]]).reduce((s, e) => s + e.e - e.s, 0)).toBeCloseTo(34, 6);
  });

  it("no wall on the open sides of a car porch; the porch-room wall is outer", () => {
    const ps = wallPieces([room("p", "porch", 0, 0, 10, 18), room("d", "drawing", 0, 18, 10, 12)]);
    expect(ps.some((w) => w.axis === "y" && w.line === 0)).toBe(false);        // porch front: open
    expect(ps.some((w) => w.axis === "x" && w.line === 0 && w.s === 0)).toBe(false);
    const between = ps.find((w) => w.axis === "y" && w.line === 18)!;
    expect(between.outer).toBe(true);
  });

  it("cut leaves the wall around openings", () => {
    expect(cut(0, 10, [[2, 5], [7, 8]])).toEqual([[0, 2], [5, 7], [8, 10]]);
  });

  it("storeys stack basement below the plinth", () => {
    const st = storeys({ floors: [{ level: -1, floor_height_ft: 10, rooms: [] }, { level: 0, floor_height_ft: 10.5, rooms: [] }] }, 5 / 12);
    expect(st[0].base).toBeCloseTo(PLINTH_FT - 10, 6);
    expect(st[1].base).toBeCloseTo(PLINTH_FT, 6);
  });

  it("a short stair room squeezes the treads and says so", () => {
    const r = room("s", "stair", 0, 0, 8, 8);
    const s = stairParts(r, 0, 0, 10.5, { riser_in: 6.5, tread_in: 10 }, []);
    expect(s.note).toMatch(/short/);
    expect(s.riser * s.risers).toBeCloseTo(10.5, 6);
  });

  it("solar panels face south and stay clear of the stair cover", () => {
    const roof: Rect[] = [[0, 0, 40, 50]];
    const mum: Rect = [28, 20, 36, 32];
    const ps = solarLayout(roof, [mum], 9, 0);
    expect(ps).toHaveLength(9);
    for (const p of ps) {
      expect(p.yaw).toBeCloseTo(0, 6);                  // north up: faces -y (south)
      expect(p.x1 <= mum[0] - 1 || p.x0 >= mum[2] + 1 || p.y1 <= mum[1] - 1 || p.y0 >= mum[3] + 1).toBe(true);
    }
    expect(solarLayout(roof, [], 2, 90)[0].yaw).toBeCloseTo(-Math.PI / 2, 6);   // north to the right: south is -x
    expect(solarLayout([[0, 0, 6, 6]], [], 5, 0)).toHaveLength(0);
  });

  it("walking slides along a wall instead of going through it", () => {
    const walls: Rect[] = [[5, -10, 5.75, 10]];
    const [x, y] = walkMove(3, 0, 2, 1, walls);
    expect(x).toBe(3);
    expect(y).toBe(1);
    expect(walkMove(3, 0, 1, 0, walls)[0]).toBe(4);
  });

  it("a scene without structure or services still builds (defaults)", () => {
    const f = FIXTURES[0];
    const sc = buildScene({ plan: f.plan, drawing: f.drawing });
    expect(sc.slabFt).toBeCloseTo(5 / 12, 6);
    expect(sc.parts.some((p) => p.kind === "tank")).toBe(false);
    expect(sc.parts.filter((p: Part) => p.kind === "column").length).toBeGreaterThan(0);
  });
});
