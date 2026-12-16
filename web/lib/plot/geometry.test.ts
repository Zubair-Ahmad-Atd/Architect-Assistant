// npm test  (Vitest). Pure functions only, no browser needed.
import { describe, expect, it } from "vitest";

import {
  areaSqft, bearing, compass, insideAngles, lShape, nearestSide, outwardNormal, problem, rect, snap, walkSides,
} from "./geometry";

describe("area", () => {
  it("matches hand calculations, including L-shapes", () => {
    expect(areaSqft(rect(40, 54))).toBeCloseTo(2160, 6);          // 240 sq yd
    expect(areaSqft(lShape(45, 54, 15, 18))).toBeCloseTo(2160, 6); // 2430 - 270
    expect(areaSqft([...lShape(45, 54, 15, 18)].reverse())).toBeCloseTo(2160, 6);
  });
});

describe("walk round the sides", () => {
  it("closes an L typed as sides and angles", () => {
    const w = walkSides([45, 36, 15, 18, 30, 54], [90, 90, 90, 270, 90, 90]);
    expect(w.gap).toBeLessThan(0.1);
    expect(w.angleSum).toBe(w.angleNeed);
    expect(areaSqft(w.pts)).toBeCloseTo(2160, 6);
  });
  it("reports the gap when the sides do not meet", () => {
    expect(walkSides([40, 54, 40, 50], [90, 90, 90, 90]).gap).toBeCloseTo(4, 6);
  });
});

describe("checks", () => {
  it("refuses crossing outlines, short and long sides, too many corners", () => {
    expect(problem([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])).toMatch(/cross/);
    expect(problem(rect(0.5, 30))).toMatch(/at least 1 ft/);
    expect(problem(rect(1001, 30))).toMatch(/at most 1000 ft/);
    const many = Array.from({ length: 51 }, (_, i) => ({ x: 100 * Math.cos(i / 8.12), y: 100 * Math.sin(i / 8.12) }));
    expect(problem(many)).toMatch(/at most 50 corners/);
    expect(problem(lShape(45, 54, 15, 18))).toBeNull();
  });
});

describe("directions", () => {
  it("bottom side faces south when north is up, east when north points right", () => {
    const r = rect(40, 60);
    expect(compass(bearing(outwardNormal(r, 0), 0))).toBe("S");
    expect(compass(bearing(outwardNormal(r, 0), 90))).toBe("E");
    expect(compass(bearing(outwardNormal(r, 2), 90))).toBe("W");
  });
  it("inside angles of an L", () => {
    expect(insideAngles(lShape(45, 54, 15, 18)).map(Math.round)).toEqual([90, 90, 90, 270, 90, 90]);
  });
  it("finds the nearest side and snaps to 0.5 ft", () => {
    expect(nearestSide(rect(40, 60), { x: 20, y: -3 })).toBe(0);
    expect(nearestSide(rect(40, 60), { x: 43, y: 30 })).toBe(1);
    expect(snap(12.26)).toBe(12.5);
    expect(snap(12.24)).toBe(12);
  });
});
