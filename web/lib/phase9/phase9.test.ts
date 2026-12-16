// Phase 9 web helpers: feet and inches, dimension chains that add up, wall pieces, door swings,
// drag handles and the edits they send. sample-drawing.json is a real answer of
// GET /api/projects/{id}/drawing for the 240 sq yd corner sample plan.
import { describe, expect, it } from "vitest";

import sample from "./sample-drawing.json";
import {
  arcPath, chain, cut, doorSwing, draggedSize, fmtFt, fmtIn, inches, kb, moveWallEdit, parseFtIn, roomsOn, snap,
  wallHandles, wallPieces, type Door, type DrawingResponse,
} from "./drawing";

const data = sample as unknown as DrawingResponse;

describe("feet and inches", () => {
  it("formats like the drawings", () => {
    expect(fmtIn(121)).toBe("10'-1\"");
    expect(fmtFt(12.5)).toBe("12'-6\"");
    expect(fmtFt(0.5)).toBe("0'-6\"");
    expect(parseFtIn("10'-1\"")).toBe(121);
  });
  it("snaps to 3 inches", () => {
    expect(snap(10.1)).toBe(10);
    expect(snap(10.2)).toBe(10.25);
  });
});

describe("dimension strings add up", () => {
  it("rounds positions, not lengths", () => {
    const segs = chain([0, 3.04, 6.08, 9.12]);         // 36.48 in each: rounded lengths would be 3 x 36 = 108
    const total = inches(9.12) - inches(0);
    expect(segs.reduce((s, x) => s + parseFtIn(x.label), 0)).toBe(total);
  });
  it("holds for 500 random chains", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 500; k++) {
      const ps = Array.from({ length: 2 + Math.floor(rnd() * 10) }, () => rnd() * 120);
      const segs = chain(ps);
      if (!segs.length) continue;
      const total = inches(segs[segs.length - 1].b) - inches(segs[0].a);
      expect(segs.reduce((s, x) => s + parseFtIn(x.label), 0)).toBe(total);
    }
  });
  it("adds up on the sample plan, both floors", () => {
    for (const lv of data.levels) {
      const rooms = roomsOn(data.plan, lv);
      const xs = rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]);
      const segs = chain(xs);
      expect(segs.reduce((s, x) => s + parseFtIn(x.label), 0)).toBe(inches(Math.max(...xs)) - inches(Math.min(...xs)));
    }
  });
});

describe("walls", () => {
  it("finds inner and outer walls like the server", () => {
    const rooms = roomsOn(data.plan, 0);
    const ps = wallPieces(rooms);
    expect(ps.some((p) => p.outer)).toBe(true);
    expect(ps.some((p) => !p.outer)).toBe(true);
    // every room side is covered by some wall piece (no porch on this plan)
    for (const r of rooms) {
      const left = ps.filter((p) => p.axis === "x" && Math.abs(p.line - r.x_ft) < 1e-6);
      const covered = left.reduce((s, p) => s + Math.max(0, Math.min(p.e, r.y_ft + r.length_ft) - Math.max(p.s, r.y_ft)), 0);
      expect(covered).toBeCloseTo(r.length_ft, 6);
    }
  });
  it("cuts openings out of a wall", () => {
    expect(cut(0, 10, [[2, 5], [7, 8]])).toEqual([[0, 2], [5, 7], [8, 10]]);
    expect(cut(0, 10, [[-1, 11]])).toEqual([]);
  });
});

describe("doors", () => {
  const doors = data.drawing.doors.filter((d) => d.kind === "door" || d.kind === "main");
  it("every door leaf opens 90 degrees into the room it serves", () => {
    const rooms = Object.fromEntries(data.plan.floors.flatMap((f) => f.rooms.map((r) => [r.id, r])));
    for (const d of doors) {
      const g = doorSwing(d)!;
      const r = rooms[d.swing_into!];
      const [tx, ty] = g.tip;
      expect(tx).toBeGreaterThanOrEqual(r.x_ft - 1e-6);
      expect(tx).toBeLessThanOrEqual(r.x_ft + r.width_ft + 1e-6);
      expect(ty).toBeGreaterThanOrEqual(r.y_ft - 1e-6);
      expect(ty).toBeLessThanOrEqual(r.y_ft + r.length_ft + 1e-6);
      expect(Math.hypot(tx - g.hinge[0], ty - g.hinge[1])).toBeCloseTo(d.width_ft, 6);
      expect(Math.hypot(g.jamb[0] - g.hinge[0], g.jamb[1] - g.hinge[1])).toBeCloseTo(d.width_ft, 6);
    }
  });
  it("draws the swing arc from the leaf to the other jamb", () => {
    const d: Door = { id: "d", level: 0, from: "a", to: "b", kind: "door", axis: "x", line: 10, at_ft: 2, width_ft: 3,
      points: [[10, 2], [10, 5]], pinned: false, swing_into: "b", swing_dir: 1, hinge: 0 };
    const p = arcPath(d, (x, y) => [x, -y]);
    expect(p).toBe("M 13 -2 A 3 3 0 0 0 10 -5");
    expect(doorSwing({ ...d, hinge: undefined })).toBeNull();
  });
  it("there is exactly one main door", () => {
    expect(data.drawing.doors.filter((d) => d.kind === "main")).toHaveLength(1);
  });
});

describe("drag handles", () => {
  const rooms = roomsOn(data.plan, 0);
  it("one handle per wall, not two for a shared wall", () => {
    const hs = wallHandles(rooms);
    const keys = hs.map((h) => `${h.axis}:${h.at}:${h.axis === "x" ? h.y : h.x}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(hs.length).toBeLessThan(rooms.length * 4);
  });
  it("dragging a wall sends a snapped move_wall and shows the new size", () => {
    const r = rooms[0];
    expect(moveWallEdit(0, r, "right", r.x_ft + r.width_ft + 1.1)).toEqual({
      op: "move_wall", level: 0, room_id: r.id, side: "right", to_ft: r.x_ft + r.width_ft + 1,
    });
    expect(draggedSize(r, "right", r.x_ft + r.width_ft + 1).width).toBeCloseTo(r.width_ft + 1, 6);
    expect(draggedSize(r, "bottom", r.y_ft - 2).length).toBeCloseTo(r.length_ft + 2, 6);
  });
});

describe("download panel", () => {
  it("shows sizes in KB and MB", () => {
    expect(kb(51593)).toBe("50 KB");
    expect(kb(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
