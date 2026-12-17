// Phase 10d: furniture models placed from the 2D furniture, ceilings and lights, door plates,
// the person and the camera behind them, the Soft look and the street.
// Runs on the 5 golden plans from lib/phase10/fixtures (made by the backend from real plans).
import { describe, expect, test } from "vitest";

import f1 from "@/lib/phase10/fixtures/120-20x54-G+1-a.json";
import f2 from "@/lib/phase10/fixtures/120-24x45-G+2-f.json";
import f3 from "@/lib/phase10/fixtures/240-40x54-G+1-corner-f.json";
import f4 from "@/lib/phase10/fixtures/400-40x90-G+1-c.json";
import f5 from "@/lib/phase10/fixtures/e2e-240-40x54-G+1.json";
import type { Drawing } from "@/lib/phase9/drawing";
import { blockers, buildScene, type Rect, type SceneInput } from "@/lib/phase10/scene3d";
import { furnish } from "@/lib/phase10b/furniture";
import { dress, newWalker, siteParts } from "@/lib/phase10b/scene3dx";
import { buildTour, roomSpots, sampleTour } from "@/lib/phase10c/tour";
import { apply, partMatrix } from "@/lib/phase10/view3d";
import { faceYaw, furniture3d, toLocal, toPlan, YAW, type Item3 } from "./furniture3d";
import { ceilings, chaseCamera, doorPlates, furnitureBlockers, nearestLights, PERSON, stride } from "./interior";
import { AIR, SOFT, softColours, street } from "./look";
import { furnitureParts, MODEL_TYPES, PALETTE_BRIGHT, PALETTE_SOFT } from "./models";

type Fx = { name: string; plan: { floors: { level: number; rooms: { id: string; type: string; x_ft: number; y_ft: number; width_ft: number; length_ft: number }[] }[] }; drawing: Drawing } & Record<string, unknown>;
const ALL = [f1, f2, f3, f4, f5] as unknown as Fx[];
const input = (f: Fx) => ({ plan: f.plan, drawing: f.drawing, structure: f.structure, services: f.services, site: f.site }) as unknown as SceneInput;
const each = ALL.map((f) => [f.name, f] as const);
const roomRect = (f: Fx, level: number, id: string): Rect => {
  const r = f.plan.floors.find((x) => x.level === level)!.rooms.find((q) => q.id === id)!;
  return [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft];
};
/** Plan footprint of an item (axis-aligned, it is always turned by a quarter). */
const foot = (i: Item3): Rect => {
  const t = Math.abs(Math.sin(i.yaw)) > 0.5;
  const hx = (t ? i.d : i.w) / 2, hy = (t ? i.w : i.d) / 2;
  return [i.x - hx, i.y - hy, i.x + hx, i.y + hy];
};
const within = (a: Rect, b: Rect, tol: number) => a[0] >= b[0] - tol && a[1] >= b[1] - tol && a[2] <= b[2] + tol && a[3] <= b[3] + tol;

describe("furniture in 3D comes from the 2D furniture", () => {
  test.each(each)("%s: every 2D piece is in 3D (the dining set as a table and its chairs)", (_, f) => {
    const sc = buildScene(input(f));
    const items = furniture3d(input(f), sc);
    for (const fl of f.plan.floors) {
      const doors = f.drawing.doors.filter((d) => d.level === fl.level);
      const wins = f.drawing.windows.filter((w) => w.level === fl.level);
      const pieces = furnish(fl.rooms as never, doors, wins);
      const mine = items.filter((i) => i.level === fl.level);
      const dining = pieces.filter((p) => p.what === "dining table");
      const chairs = dining.reduce((s, p) => s + p.shapes.filter((x) => x.k === "rect" && x.fill === "soft").length, 0);
      expect(mine.length).toBe(pieces.length + chairs);
      for (const w of new Set(pieces.map((p) => p.what))) {
        if (w === "dining table") continue;
        expect(mine.filter((i) => i.type === w).length).toBe(pieces.filter((p) => p.what === w).length);
      }
    }
  });

  test.each(each)("%s: every piece stands inside its room, on its floor", (_, f) => {
    const sc = buildScene(input(f));
    for (const it of furniture3d(input(f), sc)) {
      expect(within(foot(it), roomRect(f, it.level, it.room), 0.05)).toBe(true);
      expect(it.z).toBe(sc.storeys.find((s) => s.level === it.level)!.base);
      expect(MODEL_TYPES).toContain(it.type);
    }
  });

  test.each(each)("%s: pieces that stand against a wall have their back on that wall", (_, f) => {
    const sc = buildScene(input(f));
    for (const it of furniture3d(input(f), sc)) {
      if (!["bed", "wardrobe", "sofa", "tv unit", "counter", "wc", "basin", "shelves"].includes(it.type)) continue;
      const room = roomRect(f, it.level, it.room);
      const [bx, by] = toPlan(it, 0, -it.d / 2);                   // middle of the back
      const gap = Math.min(bx - room[0], room[2] - bx, by - room[1], room[3] - by);
      expect(gap).toBeLessThan(0.45);
      // and its front looks into the room
      const [fx, fy] = toPlan(it, 0, it.d / 2 + 0.5);
      expect(fx > room[0] && fx < room[2] && fy > room[1] && fy < room[3]).toBe(true);
    }
  });

  test.each(each)("%s: a bed's headboard is where the 2D drawing puts it", (_, f) => {
    const sc = buildScene(input(f));
    const items = furniture3d(input(f), sc);
    for (const fl of f.plan.floors) {
      const pieces = furnish(fl.rooms as never, f.drawing.doors.filter((d) => d.level === fl.level), []);
      for (const p of pieces.filter((x) => x.what === "bed")) {
        const head = p.shapes.find((s) => s.k === "rect" && s.fill === "dark") as { r: Rect };
        const it = items.find((i) => i.type === "bed" && i.level === fl.level && Math.abs(i.x - (p.box[0] + p.box[2]) / 2) < 1e-6
          && Math.abs(i.y - (p.box[1] + p.box[3]) / 2) < 1e-6)!;
        const [, ly] = toLocal(it, (head.r[0] + head.r[2]) / 2, (head.r[1] + head.r[3]) / 2);
        expect(ly).toBeLessThan(-it.d / 2 + 0.5);                    // at the back
      }
    }
  });

  test.each(each)("%s: dining chairs face the table; armchairs face the sofa side", (_, f) => {
    const sc = buildScene(input(f));
    const items = furniture3d(input(f), sc);
    for (const c of items.filter((i) => i.type === "dining chair")) {
      const t = items.filter((i) => i.type === "dining table" && i.room === c.room && i.level === c.level)[0];
      const [fx, fy] = toPlan(c, 0, 1);
      expect((fx - c.x) * (t.x - c.x) + (fy - c.y) * (t.y - c.y)).toBeGreaterThan(0);
    }
    for (const a of items.filter((i) => i.type === "armchair")) {
      const s = items.find((i) => i.type === "sofa" && i.room === a.room && i.level === a.level)!;
      const [fx, fy] = toPlan(a, 0, 1);
      const [sx, sy] = toPlan(s, 0, s.d / 2 + 2);
      expect((fx - a.x) * (sx - a.x) + (fy - a.y) * (sy - a.y)).toBeGreaterThan(0);
    }
  });

  test.each(each)("%s: every solid stays on its piece (above the floor, inside its footprint, under the ceiling)", (_, f) => {
    const sc = buildScene(input(f));
    const items = furniture3d(input(f), sc);
    for (const pal of [PALETTE_SOFT, PALETTE_BRIGHT]) {
      const parts = furnitureParts(items, pal);
      expect(parts.length).toBeGreaterThan(items.length);
      const byItem = new Map(items.map((i) => [i.id, i]));
      for (const p of parts) {
        const it = byItem.get(p.id.slice(0, p.id.lastIndexOf("-")))!;
        const st = sc.storeys.find((s) => s.level === it.level)!;
        // the 8 corners of the solid, turned and moved as the viewer draws it
        const m = partMatrix(p as never);
        const pts = [-0.5, 0.5].flatMap((a) => [-0.5, 0.5].flatMap((b) => [-0.5, 0.5].map((c) => apply(m, [a, b, c]))));
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), zs = pts.map((q) => q[2]);
        // rounded and tilted cushions may dip a hair below their box
        expect(Math.min(...zs)).toBeGreaterThanOrEqual(it.z - 0.15);
        expect(Math.max(...zs)).toBeLessThanOrEqual(st.wallTop);
        // inside the 2D footprint (a little over for a mirror, a headboard or the bed's duvet edge)
        expect(within([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], foot(it), 0.3)).toBe(true);
        expect(p.color).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  test("turning: an item's frame matches the walls (back on the bottom wall at yaw 0)", () => {
    expect(faceYaw(0, 1)).toBe(0);
    expect(faceYaw(0, -1)).toBe(Math.PI);
    for (const [side, yaw] of Object.entries(YAW)) {
      const it = { x: 10, y: 10, yaw };
      const [x, y] = toPlan(it, 0, -1);           // a point behind the item
      const want = { bottom: [10, 9], top: [10, 11], left: [9, 10], right: [11, 10] }[side]!;
      expect(x).toBeCloseTo(want[0]); expect(y).toBeCloseTo(want[1]);
      const back = toLocal(it, x, y);
      expect(back[0]).toBeCloseTo(0); expect(back[1]).toBeCloseTo(-1);
    }
  });

  test.each(each)("%s: the car in the porch points to the road", (_, f) => {
    const sc = buildScene(input(f));
    for (const c of furniture3d(input(f), sc).filter((i) => i.type === "car")) {
      const [fx, fy] = toPlan(c, 0, 1);
      expect((fx - c.x) * sc.front[0] + (fy - c.y) * sc.front[1]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("ceilings, lights, door plates", () => {
  test.each(each)("%s: a ceiling in every room but the stair, just under the slab, and lights inside the rooms", (_, f) => {
    const sc = buildScene(input(f));
    const { parts, lights } = ceilings(sc, f.plan as never);
    for (const fl of f.plan.floors) {
      const st = sc.storeys.find((s) => s.level === fl.level)!;
      for (const r of fl.rooms) {
        const c = parts.find((p) => p.id === `ceil-${fl.level}-${r.id}`);
        if (r.type === "stair") { expect(c).toBeUndefined(); continue; }
        expect(c).toBeDefined();
        expect(c!.c[2] + c!.s[2] / 2).toBeCloseTo(st.wallTop - 0.02, 5);
      }
    }
    expect(lights.length).toBeGreaterThan(0);
    for (const l of lights) {
      const r = roomRect(f, l.level, l.room);
      expect(l.x > r[0] && l.x < r[2] && l.y > r[1] && l.y < r[3]).toBe(true);
      expect(l.z).toBeLessThan(sc.storeys.find((s) => s.level === l.level)!.wallTop);
    }
    const near = nearestLights(lights, 0, lights[0].x, lights[0].y, lights[0].z);
    expect(near.length).toBeLessThanOrEqual(3);
    expect(near.every((l) => l.level === 0)).toBe(true);
  });

  test.each(each)("%s: a name plate over each room door, on the side you walk up from, facing you", (_, f) => {
    const sc = buildScene(input(f));
    const plates = doorPlates(sc, f.plan as never, f.drawing.doors);
    expect(plates.length).toBeGreaterThan(0);
    for (const p of plates) {
      const d = f.drawing.doors.find((x) => `plate-${x.id}` === p.id)!;
      const room = f.plan.floors.find((x) => x.level === d.level)!.rooms.find((r) => r.id === (d.swing_into ?? d.to))!;
      const rc = [room.x_ft + room.width_ft / 2, room.y_ft + room.length_ft / 2];
      // the plate is on the other side of the wall from the room, and faces away from it
      const n = [Math.cos(p.yaw), Math.sin(p.yaw)];
      expect((rc[0] - p.pos[0]) * n[0] + (rc[1] - p.pos[1]) * n[1]).toBeLessThan(0);
      expect(p.pos[2]).toBeGreaterThan(sc.storeys.find((s) => s.level === d.level)!.base + 7);
      expect(p.text.length).toBeGreaterThan(0);
    }
  });
});

describe("the person and the camera behind them", () => {
  test.each(each)("%s: walking the guided tour, the camera never stands in a wall and stays under the door head", (_, f) => {
    const sc = buildScene(input(f));
    const tour = buildTour(sc, f.plan as never);
    let n = 0, firsts = 0;
    for (let t = 0; t < tour.total; t += 0.5) {
      const p = sampleTour(tour, t);
      if (p.level === null || p.show.mode !== "inside") continue;
      const st = sc.storeys.find((s) => s.level === p.level);
      if (!st || Math.abs(p.pos[2] - (st.base + 5.5)) > 1.2) continue;
      const walls = blockers(sc, st.level);
      const yaw = Math.atan2(p.look[1] - p.pos[1], p.look[0] - p.pos[0]);
      const c = chaseCamera(p.pos[0], p.pos[1], st.base, yaw, 0, walls, st.wallTop);
      n++;
      if (c.first) { firsts++; continue; }
      const inWall = walls.some(([x0, y0, x1, y1]) => c.pos[0] > x0 && c.pos[0] < x1 && c.pos[1] > y0 && c.pos[1] < y1);
      expect(inWall).toBe(false);
      expect(c.pos[2]).toBeLessThanOrEqual(st.base + PERSON.maxCam + 1e-9);
      expect(c.pos[2]).toBeLessThan(st.wallTop);
      expect(c.dist).toBeLessThanOrEqual(PERSON.back + 1e-9);
    }
    expect(n).toBeGreaterThan(20);
    expect(firsts / n).toBeLessThan(0.5);             // mostly you see the person
  });

  test("backed up against a wall, the camera becomes your own eyes", () => {
    const walls: Rect[] = [[-1, -5, 0, 5]];          // a wall just behind (person faces +x at x = 0.6)
    const c = chaseCamera(0.6, 0, 1.5, 0, 0, walls, 11);
    expect(c.first).toBe(true);
    expect(c.pos[0]).toBeCloseTo(0.6);
    const open = chaseCamera(20, 0, 1.5, 0, 0, walls, 11);
    expect(open.first).toBe(false);
    expect(open.pos[0]).toBeCloseTo(20 - PERSON.back);
  });

  test("arms and legs swing only when walking", () => {
    expect(stride(1, 0).leg).toBe(0);
    expect(Math.abs(stride(1, 4).leg)).toBeGreaterThan(0);
    expect(Math.sign(stride(1, 4).leg)).toBe(-Math.sign(stride(1, 4).arm));
  });

  test.each(each)("%s: furniture blocks the walk, but never where you start or where 'Go to a room' puts you", (_, f) => {
    const sc = buildScene(input(f));
    const items = furniture3d(input(f), sc);
    const w = newWalker(sc);
    const inAny = (rs: Rect[], x: number, y: number) => rs.some((r) => x > r[0] - 0.7 && x < r[2] + 0.7 && y > r[1] - 0.7 && y < r[3] + 0.7);
    expect(inAny(furnitureBlockers(items, w.level), w.x, w.y)).toBe(false);
    for (const fl of f.plan.floors) {
      const fb = furnitureBlockers(items, fl.level);
      for (const r of fl.rooms) {
        if (r.width_ft * r.length_ft < 12) continue;
        const sp = roomSpots(sc, fl.level, r)[0];
        if (sp) expect(inAny(fb, sp.x, sp.y)).toBe(false);
      }
    }
  });
});

describe("the Soft look and the street", () => {
  test.each(each)("%s: soft colours for walls, floors and boundary", (_, f) => {
    const sc = buildScene(input(f));
    const types = new Map(f.plan.floors.flatMap((x) => x.rooms.map((r) => [r.id, r.type] as [string, string])));
    const parts = softColours(dress(sc.parts, f.plan as never), types);
    const outer = parts.filter((p) => p.kind === "wall" && (p.ref?.split(":")[1] === "x" ? p.s[0] : p.s[1]) >= 0.6);
    expect(outer.length).toBeGreaterThan(0);
    expect(outer.every((p) => p.color === SOFT.outerWall)).toBe(true);
    expect(parts.filter((p) => p.kind === "parapet").every((p) => p.color === SOFT.parapet)).toBe(true);
    const site = softColours(siteParts(input(f), sc).parts, types);
    expect(site.filter((p) => p.id.startsWith("bwall")).every((p) => p.color === SOFT.boundary)).toBe(true);
    expect(AIR.soft.background).toBe("#e4ece9");
  });

  test.each(each)("%s: road lines and the parked car are on the road, not on the plot", (_, f) => {
    const sc = buildScene(input(f));
    const site = siteParts(input(f), sc);
    const { parts, cars } = street(site.road, null);
    if (!site.road) { expect(parts.length).toBe(0); return; }
    const inPoly = (poly: number[][], x: number, y: number) => {
      let ins = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
      }
      return ins;
    };
    for (const p of parts.filter((x) => x.id.startsWith("dash"))) expect(inPoly(site.road, p.c[0], p.c[1])).toBe(true);
    for (const c of cars) {
      expect(inPoly(site.road, c.x, c.y)).toBe(true);
      expect(inPoly(sc.ground, c.x, c.y)).toBe(false);
      expect(c.level).toBe(-9);
    }
  });
});
