import { describe, expect, it } from "vitest";

import { byCategory, clauseShort, flaggedRooms, flagKey, fmtValue, redWalls, type Report, type Result } from "./check";
import {
  addFloor, addRoom, defaultWindow, emptyPlan, fromServer, newRoom, planBody, removeTopFloor, updateRoom,
} from "./plan";

const wallFlag: Result = {
  rule_id: "setback.front.120_199", title: "Front setback", category: "setbacks", status: "fail",
  measured: 2, limit: 3, unit: "ft", compare: "min", clause: "25-2.1", page: 274,
  element: { kind: "wall", label: "Bedroom (ground floor), bottom wall", floor: 0, room: "a", wall: "bottom", side: 0,
    points: [[0, 2], [10, 2]] },
  message: "…", needs_check: false, assumed: false, pack_version: "karachi_sbca v1 (abc)",
};
const roomFlag: Result = { ...wallFlag, rule_id: "room.kitchen.min_width", title: "Room width", category: "rooms",
  element: { kind: "room", label: "Kitchen (first floor)", floor: 1, room: "k" } };
const pass: Result = { ...wallFlag, status: "pass", rule_id: "far.max.120_199", category: "coverage",
  element: { kind: "building", label: "Whole building" } };
const report = { results: [wallFlag, roomFlag, pass] } as unknown as Report;

describe("plan editing", () => {
  it("new rooms land on the 0.5 ft grid with a window that passes", () => {
    const r = newRoom("bedroom", { x: 3.26, y: 5.1 });
    expect([r.x_ft, r.y_ft]).toEqual([3.5, 5]);
    expect(r.window_sqft).toBeGreaterThanOrEqual(0.1 * r.width_ft * r.length_ft);
    expect(defaultWindow("kitchen", 8, 10)).toBeGreaterThanOrEqual(12);
    expect(defaultWindow("wc", 4, 5)).toBeGreaterThanOrEqual(2);
  });
  it("resizing keeps an automatic window in step, a typed one stays", () => {
    let p = addRoom(emptyPlan(), 0, { ...newRoom("bedroom", { x: 0, y: 0 }), id: "a" });
    p = updateRoom(p, 0, "a", { width_ft: 20 });
    const auto = p.floors[0].rooms[0];
    expect(auto.window_sqft).toBeGreaterThanOrEqual(0.1 * 20 * auto.length_ft);
    p = updateRoom(p, 0, "a", { window_sqft: 5 });
    p = updateRoom(p, 0, "a", { width_ft: 25 });
    expect(p.floors[0].rooms[0].window_sqft).toBe(5);
  });
  it("sizes never go below 1 ft and snap to 0.5", () => {
    let p = addRoom(emptyPlan(), 0, { ...newRoom("wc", { x: 0, y: 0 }), id: "a" });
    p = updateRoom(p, 0, "a", { width_ft: 0.2, length_ft: 4.74 });
    expect(p.floors[0].rooms[0].width_ft).toBe(1);
    expect(p.floors[0].rooms[0].length_ft).toBe(4.5);
  });
  it("floors are added on top and only the top one can go", () => {
    let p = addFloor(addFloor(emptyPlan()));
    expect(p.floors.map((f) => f.level)).toEqual([0, 1, 2]);
    p = removeTopFloor(p);
    expect(p.floors.map((f) => f.level)).toEqual([0, 1]);
    expect(removeTopFloor(emptyPlan()).floors).toHaveLength(1);
  });
  it("the API body has no browser-only fields and floors in order", () => {
    let p = addFloor(emptyPlan());
    p = { ...p, floors: [...p.floors].reverse() };
    p = addRoom(p, 0, { ...newRoom("kitchen", { x: 1, y: 1 }), id: "k", name: "" });
    const body = planBody(p);
    expect(body.floors.map((f) => f.level)).toEqual([0, 1]);
    expect(body.floors[0].rooms[0]).not.toHaveProperty("windowAuto");
    expect(body.floors[0].rooms[0]).not.toHaveProperty("name");
    expect(JSON.stringify(fromServer(body))).toContain('"id":"k"');
    expect(fromServer(null)).toBeNull();
  });
});

describe("flags on the board", () => {
  it("red walls only on their own floor, with the clause", () => {
    expect(redWalls(report, 0)).toEqual([{ key: flagKey(wallFlag), points: [[0, 2], [10, 2]], label: "Front setback · cl. 25-2.1" }]);
    expect(redWalls(report, 1)).toEqual([]);
  });
  it("flagged rooms per floor", () => {
    expect([...flaggedRooms(report, 0)]).toEqual(["a"]);
    expect([...flaggedRooms(report, 1)]).toEqual(["k"]);
  });
  it("assumed limits say so instead of a clause", () => {
    expect(clauseShort({ clause: "ASSUMED (not in KBTPR 2002 PDF)", assumed: true })).toBe("assumed");
  });
  it("numbers read well", () => {
    expect(fmtValue(1404, "sq_ft")).toBe("1,404 sq ft");
    expect(fmtValue(2.5, "ft")).toBe("2.5 ft");
    expect(fmtValue(null, "ft")).toBe("–");
  });
  it("report groups put setbacks before rooms", () => {
    expect(byCategory(report).map(([c]) => c)).toEqual(["setbacks", "coverage", "rooms"]);
  });
});
