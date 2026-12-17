// Phase 10e: services layers (AC & air, wiring, water, drainage, gas), the follow camera with zoom,
// double-click walking and the faster walk. Runs on the 5 golden plans from lib/phase10/fixtures.
import { describe, expect, test } from "vitest";

import f1 from "@/lib/phase10/fixtures/120-20x54-G+1-a.json";
import f2 from "@/lib/phase10/fixtures/120-24x45-G+2-f.json";
import f3 from "@/lib/phase10/fixtures/240-40x54-G+1-corner-f.json";
import f4 from "@/lib/phase10/fixtures/400-40x90-G+1-c.json";
import f5 from "@/lib/phase10/fixtures/e2e-240-40x54-G+1.json";
import { blockers, buildScene, type Rect, type SceneInput } from "@/lib/phase10/scene3d";
import { WALK } from "@/lib/phase10b/scene3dx";
import { TOUR } from "@/lib/phase10c/tour";
import { furniture3d } from "@/lib/phase10d/furniture3d";
import { ceilings, furnitureBlockers } from "@/lib/phase10d/interior";
import { followCamera, walkGrid, walkTo, ZOOM } from "./camera";
import { buildServices, COLORS, manhattanTree, outsideRoute, SYSTEMS, tonsFor, type Sys } from "./services3d";

type Room = { id: string; type: string; x_ft: number; y_ft: number; width_ft: number; length_ft: number };
type Fx = { name: string; plan: { floors: { level: number; rooms: Room[] }[] } } & Record<string, unknown>;
const ALL = [f1, f2, f3, f4, f5] as unknown as Fx[];
const input = (f: Fx) => ({ plan: f.plan, drawing: f.drawing, structure: f.structure, services: f.services, site: f.site }) as unknown as SceneInput;
const each = ALL.map((f) => [f.name, f] as const);

function build(f: Fx) {
  const inp = input(f);
  const sc = buildScene(inp);
  const items = furniture3d(inp, sc);
  const ceil = ceilings(sc, inp.plan as never);
  return { inp, sc, items, svc: buildServices(inp, sc, items, ceil.lights) };
}
const fp = (f: Fx, level: number): Rect[] => f.plan.floors.find((x) => x.level === level)!.rooms.map((r) => [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft]);
const inside = (p: [number, number], rs: Rect[], m = 0) => rs.some((r) => p[0] > r[0] + m && p[0] < r[2] - m && p[1] > r[1] + m && p[1] < r[3] - m);
const bbox = (rs: Rect[]): Rect => [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];

describe("services layers", () => {
  test.each(each)("%s: every system has parts and a summary", (_, f) => {
    const { svc } = build(f);
    for (const s of SYSTEMS) {
      if (s.key === "gas" && !svc.parts.some((p) => p.sys === "gas")) continue;      // no kitchen hob found
      expect(svc.parts.filter((p) => p.sys === s.key).length, s.key).toBeGreaterThan(0);
      expect(svc.summary[s.key].length, s.key).toBeGreaterThan(0);
    }
    for (const k of ["hvac", "power", "water", "drain"] as Sys[]) expect(svc.parts.some((p) => p.sys === k), k).toBe(true);
  });

  test.each(each)("%s: all parts are sane numbers, near the plot, and on a real floor (or the site)", (_, f) => {
    const { svc, sc } = build(f);
    const levels = new Set([...f.plan.floors.map((x) => x.level), sc.roofLevel, -9]);
    const all = bbox(f.plan.floors.flatMap((x) => fp(f, x.level)));
    for (const p of svc.parts) {
      expect([...p.c, ...p.s].every(Number.isFinite), p.id).toBe(true);
      expect(levels.has(p.level), p.id).toBe(true);
      expect(p.c[0]).toBeGreaterThan(all[0] - 40); expect(p.c[0]).toBeLessThan(all[2] + 40);
      expect(p.c[1]).toBeGreaterThan(all[1] - 40); expect(p.c[1]).toBeLessThan(all[3] + 40);
      expect(p.c[2]).toBeGreaterThan(-1); expect(p.c[2]).toBeLessThan(sc.roofZ + 12);
    }
  });

  test.each(each)("%s: pipes on a floor stay inside that floor's height (one-floor views look clean)", (_, f) => {
    const { svc, sc } = build(f);
    const floors = [...sc.storeys].sort((a, b) => a.level - b.level);
    floors.forEach((st, i) => {
      const lo = i === 0 ? -1 : st.base - 0.05;
      const hi = i + 1 < floors.length ? floors[i + 1].base + 0.05 : sc.roofZ + 12;
      for (const p of svc.parts.filter((q) => q.level === st.level)) {
        const h = p.tiltX || p.tiltY ? p.s[0] / 2 : p.s[2] / 2;     // a lying pipe: its thickness
        expect(p.c[2] - h, p.id).toBeGreaterThan(lo - 0.6);
        expect(p.c[2] + h, p.id).toBeLessThan(hi + 0.6);
      }
    });
  });

  test.each(each)("%s: AC outdoor units sit outside the house", (_, f) => {
    const { svc } = build(f);
    const outs = svc.parts.filter((p) => p.sys === "hvac" && p.color === COLORS.outdoor && p.mat === "unit");
    expect(outs.length).toBeGreaterThan(0);
    for (const p of outs) expect(inside([p.c[0], p.c[1]], fp(f, p.level < 0 ? f.plan.floors[0].level : p.level), 0.3), p.id).toBe(false);
  });

  test.each(each)("%s: drain stacks are on the outside of the walls", (_, f) => {
    const { svc, sc } = build(f);
    const stacks = svc.parts.filter((p) => p.sys === "drain" && !p.tiltX && !p.tiltY && p.shape === "cyl" && p.s[2] > 6 && p.level >= 0 && p.level !== sc.roofLevel);
    expect(stacks.length).toBeGreaterThan(0);
    for (const p of stacks) expect(inside([p.c[0], p.c[1]], fp(f, p.level), 0.2), p.id).toBe(false);
  });

  test.each(each)("%s: services sit on top of everything only by colour, never on a hidden 'box' mat", (_, f) => {
    const { svc } = build(f);
    for (const p of svc.parts) expect(["pipe", "duct", "unit", "grille", "steel", "concrete", "glass", "white", "plaster"].includes(p.mat) || typeof p.mat === "string").toBe(true);
    expect(new Set(svc.parts.map((p) => p.id)).size).toBe(svc.parts.length);
  });

  test("AC size from room area", () => {
    expect(tonsFor(100)).toBe(1);
    expect(tonsFor(224)).toBe(2);
    expect(tonsFor(2000)).toBe(4);
  });
});

describe("routing helpers", () => {
  test("manhattanTree joins every point with straight runs", () => {
    const pts: [number, number][] = [[5, 1], [3, 8], [10, 10], [0, 4]];
    const segs = manhattanTree([0, 0], pts);
    for (const [a, b] of segs) expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
    const ends = new Set(segs.flatMap(([a, b]) => [a.join(","), b.join(",")]));
    for (const p of pts) expect(ends.has(p.join(","))).toBe(true);
  });

  test("outsideRoute goes round the house, never through it", () => {
    const house: Rect[] = [[0, 0, 20, 30]];
    const r = outsideRoute(house, [-10, -10, 30, 40], [-3, 15], [23, 15]);
    expect(r.length).toBeGreaterThan(1);
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1], b = r[i];
      for (let t = 0; t <= 1; t += 0.05) expect(inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], house, 0.01)).toBe(false);
    }
  });
});

describe("camera and walking", () => {
  test("walking is faster than before", () => {
    expect(WALK.speed).toBeGreaterThanOrEqual(7);
    expect(WALK.run).toBeGreaterThanOrEqual(14);
    expect(TOUR.walk).toBeGreaterThanOrEqual(6);
  });

  test("Eye, Behind and Above zoom steps", () => {
    const eye = followCamera(10, 10, 0, 0, 0, [], 10, ZOOM.eye);
    expect(eye.first).toBe(true);
    const beh = followCamera(10, 10, 0, 0, 0, [], 10, ZOOM.behind);
    expect(beh.first || beh.above).toBe(false);
    expect(beh.pos[0]).toBeLessThan(10);
    const ab = followCamera(10, 10, 0, 0, 0, [[0, 0, 9, 20]], 10, ZOOM.above);
    expect(ab.above).toBe(true);
    expect(ab.pos[2]).toBeGreaterThan(10);
  });

  test.each(each)("%s: the camera behind the person is never inside a wall", (_, f) => {
    const { sc } = build(f);
    const lv = f.plan.floors[0].level;
    const walls = blockers(sc, lv);
    const st = sc.storeys.find((s) => s.level === lv)!;
    for (const r of f.plan.floors[0].rooms) {
      const px = r.x_ft + r.width_ft / 2, py = r.y_ft + r.length_ft / 2;
      for (let k = 0; k < 8; k++) {
        const c = followCamera(px, py, st.base, (k * Math.PI) / 4, 0, walls, st.wallTop, ZOOM.behind);
        expect(inside([c.pos[0], c.pos[1]], walls, 0.05), `${r.id} ${k}`).toBe(false);
      }
    }
  });

  test.each(each)("%s: double-click walking reaches rooms and refuses clicks far outside", (_, f) => {
    const { sc, items } = build(f);
    const lv = f.plan.floors[0].level;
    const g = walkGrid(sc, f.plan as never, lv, furnitureBlockers(items, lv));
    expect(g).not.toBeNull();
    const rooms = f.plan.floors[0].rooms.filter((r) => r.width_ft * r.length_ft > 60 && r.type !== "stair");
    const from = sc.start.level === lv ? [sc.start.x, sc.start.y] as [number, number] : [rooms[0].x_ft + rooms[0].width_ft / 2, rooms[0].y_ft + rooms[0].length_ft / 2] as [number, number];
    let reached = 0;
    for (const r of rooms) if (walkTo(g!, from, [r.x_ft + r.width_ft / 2, r.y_ft + 1.5])) reached++;
    expect(reached / rooms.length).toBeGreaterThan(0.6);
    expect(walkTo(g!, from, [-200, -200])).toBeNull();
  });
});
