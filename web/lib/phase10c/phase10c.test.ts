// Phase 10c: 3D views, one floor at a time, floors apart, colours, trees and the guided tour.
// Runs on the 5 golden plans from lib/phase10/fixtures (made by the backend from real plans).
import { describe, expect, test } from "vitest";

import f1 from "@/lib/phase10/fixtures/120-20x54-G+1-a.json";
import f2 from "@/lib/phase10/fixtures/120-24x45-G+2-f.json";
import f3 from "@/lib/phase10/fixtures/240-40x54-G+1-corner-f.json";
import f4 from "@/lib/phase10/fixtures/400-40x90-G+1-c.json";
import f5 from "@/lib/phase10/fixtures/e2e-240-40x54-G+1.json";
import type { PlanRoom } from "@/lib/phase5/plan";
import type { Drawing } from "@/lib/phase9/drawing";
import { buildScene, type SceneInput } from "@/lib/phase10/scene3d";
import { dress, frames, outwardOf, roomLabels, siteParts, wallThickness } from "@/lib/phase10b/scene3dx";
import { buildTour, floorGrid, roomSpots, routes, sampleTour, snap, solid, TOUR } from "./tour";
import { dirVector, levelsOf, recolour, SCHEME, showLabels, showParts, trees, viewCamera } from "./views";

type Fx = { name: string; plan: { floors: { level: number; rooms: PlanRoom[] }[] }; drawing: Drawing } & Record<string, unknown>;
const ALL = [f1, f2, f3, f4, f5] as unknown as Fx[];
const input = (f: Fx) => ({ plan: f.plan, drawing: f.drawing, structure: f.structure, services: f.services, site: f.site }) as unknown as SceneInput;
const each = ALL.map((f) => [f.name, f] as const);

describe("views from every side", () => {
  test("front, back, left and right point four ways; right is on your right as you face the house", () => {
    const front: [number, number] = [0, -1];          // road below the plan
    expect(dirVector("front", front)[1]).toBeCloseTo(-1);
    expect(dirVector("back", front)[1]).toBeCloseTo(1);
    // standing on the road (y < 0) facing the house (+y), your right hand points +x
    expect(dirVector("right", front)[0]).toBeCloseTo(1);
    expect(dirVector("left", front)[0]).toBeCloseTo(-1);
    const c = dirVector("corner", front);
    expect(Math.hypot(c[0], c[1])).toBeCloseTo(1);
    expect(c[1]).toBeLessThan(0);
  });
  test.each(each)("%s: every camera is outside the house and looks at it", (_, f) => {
    const sc = buildScene(input(f));
    const { min, max } = sc.bounds;
    for (const d of ["corner", "front", "back", "left", "right", "top"] as const) {
      for (const show of [{ level: null, below: false, apart: false }, { level: 0, below: false, apart: false }, { level: null, below: false, apart: true }]) {
        const cam = viewCamera(d, sc, show);
        const [x, y, z] = cam.position;
        const outside = x < min[0] || x > max[0] || y < min[1] || y > max[1] || z > max[2];
        expect(outside).toBe(true);
        expect(cam.target[0]).toBeGreaterThanOrEqual(min[0]);
        expect(cam.target[0]).toBeLessThanOrEqual(max[0]);
      }
    }
    // turning 4 x 45 degrees from the front ends at the back
    const a = viewCamera("front", sc, { level: null, below: false, apart: false }, 4).position;
    const b = viewCamera("back", sc, { level: null, below: false, apart: false }).position;
    expect(a[0]).toBeCloseTo(b[0]);
    expect(a[1]).toBeCloseTo(b[1]);
  });
});

describe("one floor at a time", () => {
  test.each(each)("%s: only that floor, set down on the ground, with its room names", (_, f) => {
    const sc = buildScene(input(f));
    const parts = dress(sc.parts, f.plan as never);
    const site = siteParts(input(f), sc).parts;
    const lv = levelsOf(sc);
    expect(lv[lv.length - 1].name).toBe("Roof");
    const base0 = lv[0].base;
    for (const l of lv) {
      const shown = showParts(sc, [...parts, ...site], { level: l.level, below: false, apart: false });
      expect(shown.filter((p) => p.level !== -9).every((p) => p.level === l.level)).toBe(true);
      expect(shown.filter((p) => p.level === -9).length).toBe(site.length);
      if (l.name !== "Roof") {
        // its floor finish now sits where the ground floor's does
        const fl = shown.filter((p) => p.kind === "floor");
        expect(fl.length).toBeGreaterThan(0);
        for (const p of fl) expect(p.c[2] + p.s[2] / 2).toBeCloseTo(base0, 0);
        const labels = showLabels(sc, roomLabels(sc, f.plan as never), { level: l.level, below: false, apart: false });
        expect(labels.length).toBeGreaterThan(0);
        for (const x of labels) { expect(x.level).toBe(l.level); expect(x.pos[2]).toBeCloseTo(base0 + 0.15, 1); }
      }
      // with the floors below: nothing above it, nothing moved
      const below = showParts(sc, parts, { level: l.level, below: true, apart: false });
      expect(below.every((p) => p.level <= l.level)).toBe(true);
      expect(below.length).toBeGreaterThanOrEqual(shown.length - site.length);
    }
  });
  test.each(each)("%s: floors apart lifts each floor higher than the one below", (_, f) => {
    const sc = buildScene(input(f));
    const apart = showParts(sc, sc.parts as never, { level: null, below: false, apart: true });
    const lowest = (lv: number) => Math.min(...apart.filter((p) => p.level === lv && p.kind !== "slab").map((p) => p.c[2] - p.s[2] / 2));
    const highest = (lv: number) => Math.max(...apart.filter((p) => p.level === lv).map((p) => p.c[2] + p.s[2] / 2));
    const lv = sc.storeys.map((s) => s.level);
    for (let i = 1; i < lv.length; i++) expect(lowest(lv[i])).toBeGreaterThan(highest(lv[i - 1]) + 5);
    expect(showLabels(sc, roomLabels(sc, f.plan as never), { level: null, below: false, apart: true }).length).toBeGreaterThan(5);
  });
});

describe("colours", () => {
  test.each(each)("%s: outside walls warm, inside walls white, frames dark, boundary brick", (_, f) => {
    const sc = buildScene(input(f));
    const thick = wallThickness(sc);
    const all = recolour([...dress(sc.parts, f.plan as never), ...frames(sc, thick, outwardOf(f.drawing as never)), ...siteParts(input(f), sc).parts]);
    const walls = all.filter((p) => p.kind === "wall");
    const outer = walls.filter((p) => p.color === SCHEME.outerWall), inner = walls.filter((p) => p.color === SCHEME.innerWall);
    expect(outer.length).toBeGreaterThan(3);
    expect(inner.length).toBeGreaterThan(3);
    expect(outer.length + inner.length).toBe(walls.length);
    expect(all.filter((p) => p.mat === "frame").every((p) => p.color === SCHEME.frame)).toBe(true);
    expect(all.filter((p) => p.id.startsWith("bwall")).every((p) => p.color === SCHEME.boundary)).toBe(true);
  });
});

describe("trees", () => {
  test.each(each)("%s: a few trees, none on the plot or the road", (_, f) => {
    const sc = buildScene(input(f));
    const { road } = siteParts(input(f), sc);
    const ts = trees(sc.ground, road);
    expect(ts.length).toBeGreaterThan(1);
    const [x0, y0, x1, y1] = [Math.min(...sc.ground.map((p) => p[0])), Math.min(...sc.ground.map((p) => p[1])),
      Math.max(...sc.ground.map((p) => p[0])), Math.max(...sc.ground.map((p) => p[1]))];
    for (const t of ts) expect(t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1).toBe(true);
  });
});

describe("guided tour", () => {
  test.each(each)("%s: every room can be walked to from the main door or the stair", (_, f) => {
    const sc = buildScene(input(f));
    for (const fl of f.plan.floors) {
      const g = floorGrid(sc, f.plan as never, fl.level)!;
      const from = fl.level === 0 ? snap(g, sc.start.x, sc.start.y) : (() => {
        const st = fl.rooms.find((r) => r.type === "stair")!;
        return snap(g, st.x_ft + st.width_ft / 2, st.y_ft + st.length_ft / 2, [st.x_ft, st.y_ft, st.x_ft + st.width_ft, st.y_ft + st.length_ft]);
      })();
      const { dist } = routes(g, from);
      for (const r of fl.rooms) {
        if (r.width_ft * r.length_ft < 12 || (r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup"))) continue;
        const b = snap(g, r.x_ft + r.width_ft / 2, r.y_ft + r.length_ft / 2, [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft]);
        expect(b, `${fl.level} ${r.id}`).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(dist[b]), `${fl.level} ${r.id} reachable`).toBe(true);
      }
    }
  });

  test.each(each)("%s: the tour goes floor by floor, visits every room and never jumps", (_, f) => {
    const sc = buildScene(input(f));
    const tour = buildTour(sc, f.plan as never);
    // every room (bar tiny ones and the stair) has a stop, in floor order
    for (const fl of f.plan.floors) for (const r of fl.rooms) {
      if (r.type === "stair" || r.width_ft * r.length_ft < 12 || (r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup"))) continue;
      expect(tour.stops.some((s) => s.room === r.id), r.id).toBe(true);
    }
    const lv = tour.stops.map((s) => s.level).filter((l): l is number => l !== null && l !== sc.roofLevel);
    for (let i = 1; i < lv.length; i++) expect(lv[i]).toBeGreaterThanOrEqual(lv[i - 1]);
    expect(tour.stops[0].label).toMatch(/Outside/);
    expect(tour.stops.some((s) => s.label === "The roof")).toBe(true);
    // smooth: at 30 frames a second the camera never moves more than a few feet
    let prev = sampleTour(tour, 0);
    for (let t = 1 / 30; t <= tour.total; t += 1 / 30) {
      const p = sampleTour(tour, t);
      expect(Math.hypot(p.pos[0] - prev.pos[0], p.pos[1] - prev.pos[1], p.pos[2] - prev.pos[2])).toBeLessThan(4.5);
      // when walking inside, never inside a wall
      if (p.show.mode === "inside" && p.level !== null) {
        const walls = solid(sc, p.level);
        const inWall = walls.some(([a, b, c, d]) => p.pos[0] > a + 0.05 && p.pos[0] < c - 0.05 && p.pos[1] > b + 0.05 && p.pos[1] < d - 0.05);
        expect(inWall, `${p.label} at ${t.toFixed(1)} s`).toBe(false);
      }
      prev = p;
    }
    expect(sampleTour(tour, tour.total + 1).done).toBe(true);
    // a reasonable length: at most about 4 minutes and 15 seconds per room
    expect(tour.total).toBeLessThan(TOUR.orbit + 40 + tour.stops.length * 15);
  });
});

describe("where to stand in a room", () => {
  test.each(each)("%s: every room with a door has a spot just inside it, facing in, clear of walls", (_, f) => {
    const sc = buildScene(input(f));
    for (const fl of f.plan.floors) {
      const walls = solid(sc, fl.level);
      for (const r of fl.rooms) {
        const spots = roomSpots(sc, fl.level, r);
        expect(spots.length).toBeGreaterThan(0);
        for (const s of spots) {
          expect(s.x).toBeGreaterThanOrEqual(r.x_ft);
          expect(s.x).toBeLessThanOrEqual(r.x_ft + r.width_ft);
          expect(s.y).toBeGreaterThanOrEqual(r.y_ft);
          expect(s.y).toBeLessThanOrEqual(r.y_ft + r.length_ft);
          if (!s.door) continue;
          // looking in: a step ahead is still inside the room
          const ax = s.x + Math.cos(s.yaw) * 0.5, ay = s.y + Math.sin(s.yaw) * 0.5;
          expect(ax > r.x_ft && ax < r.x_ft + r.width_ft && ay > r.y_ft && ay < r.y_ft + r.length_ft).toBe(true);
          expect(walls.some(([a, b, c, d]) => s.x > a && s.x < c && s.y > b && s.y < d)).toBe(false);
        }
      }
      const doored = fl.rooms.filter((r) => r.type !== "other" && roomSpots(sc, fl.level, r)[0].door);
      expect(doored.length).toBeGreaterThanOrEqual(fl.rooms.filter((r) => r.type !== "other").length - 1);
    }
  });
});
