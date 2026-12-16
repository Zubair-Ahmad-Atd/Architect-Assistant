// Phase 10 tests for the viewer helpers (no browser, no three.js).
import { describe, expect, it } from "vitest";

import { buildScene, extent, type Part } from "./scene3d";
import { apply, batches, keyOf, noKeys, partMatrix, walkTick, wallsFor, WALK_FT_S } from "./view3d";
import f1 from "./fixtures/240-40x54-G+1-corner-f.json";

const sc = buildScene(f1 as never);

describe("box matrices", () => {
  it("an untilted part's unit box lands exactly on its extent", () => {
    for (const p of sc.parts.filter((q) => !q.yaw && !q.tiltX && !q.tiltY).slice(0, 200)) {
      const m = partMatrix(p);
      const e = extent(p);
      const lo = apply(m, [-0.5, -0.5, -0.5]), hi = apply(m, [0.5, 0.5, 0.5]);
      for (let i = 0; i < 3; i++) { expect(lo[i]).toBeCloseTo(e[i], 9); expect(hi[i]).toBeCloseTo(e[i + 3], 9); }
    }
  });
  it("a solar panel tilted about x lifts its far (+y) edge", () => {
    const p: Part = { id: "t", kind: "solar", level: 2, c: [0, 0, 0], s: [1, 2, 0.1], tiltX: Math.PI / 6 };
    const far = apply(partMatrix(p), [0, 0.5, 0]);
    expect(far[2]).toBeCloseTo(Math.sin(Math.PI / 6), 9);
    const turned = apply(partMatrix({ ...p, tiltX: 0, yaw: Math.PI / 2 }), [0, 0.5, 0]);
    expect(turned[0]).toBeCloseTo(-1, 9);
  });
});

describe("draw batches", () => {
  it("two batches: solid and glass, every part once, glass only windows", () => {
    const [solid, glass] = batches(sc.parts);
    expect(solid.parts.length + glass.parts.length).toBe(sc.parts.length);
    expect(glass.parts.every((p) => p.kind === "window")).toBe(true);
    expect(solid.colours).toHaveLength(solid.parts.length);
  });
});

describe("walkthrough", () => {
  const walls = wallsFor(sc, sc.start.level);
  it("walks forward at walking pace when nothing is in the way", () => {
    const keys = { ...noKeys(), fwd: true };
    const yaw = Math.atan2(sc.start.look[1], sc.start.look[0]);
    const [x, y] = walkTick(sc.start.x, sc.start.y, yaw, keys, 0.1, walls);
    expect(Math.hypot(x - sc.start.x, y - sc.start.y)).toBeCloseTo(WALK_FT_S * 0.1, 6);
  });
  it("never ends up inside a wall, however long you walk", () => {
    let [x, y, yaw] = [sc.start.x, sc.start.y, Math.atan2(sc.start.look[1], sc.start.look[0])];
    const keys = { ...noKeys(), fwd: true, run: true };
    for (let i = 0; i < 600; i++) {
      if (i % 50 === 0) yaw += 1.1;
      [x, y, yaw] = walkTick(x, y, yaw, keys, 1 / 30, walls);
      expect(walls.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1)).toBe(false);
    }
  });
  it("arrow keys turn, W/S walk, A/D step aside", () => {
    expect(keyOf("ArrowLeft")).toBe("turnL");
    expect(keyOf("KeyW")).toBe("fwd");
    expect(keyOf("KeyD")).toBe("right");
    const [, , yaw] = walkTick(0, 0, 0, { ...noKeys(), turnL: true }, 0.1, []);
    expect(yaw).toBeGreaterThan(0);
  });
});
