import { expect, it } from "vitest";
import { examples, fits, move } from "./layout";
for (const { name, rooms, pool } of examples) {
  it(name + " starts valid and keeps dragged rooms on site without overlaps", () => {
    expect(fits(rooms, pool)).toBe(true);
    for (const room of rooms) {
      for (const [x, z] of [
        [5, 0],
        [-6, -10],
        [3, 8],
        [0, 30],
        [-60, 0],
      ]) {
        const result = move(rooms, pool, room.id, { x, z });
        expect(fits(result, pool)).toBe(true);
      }
    }
  });
}
it("moves a stack together and keeps the original layout for reset", () => {
  const { rooms, pool } = examples[0];
  const r = move(rooms, pool, "entry", { x: -1, z: 0.77 });
  expect(r[0].x).toBeCloseTo(-4.85);
  expect(r[2].x).toBeCloseTo(-4.85);
  expect(r[2].z).toBeCloseTo(0.23);
  expect(rooms[0].x).toBe(-3.85);
  expect(r[1]).toBe(rooms[1]);
  expect(r[3]).toBe(rooms[3]);
});
it("lets the upper room move alone and stops at the edge of its support", () => {
  const { rooms, pool } = examples[0];
  const r = move(rooms, pool, "suite", { x: 0, z: -50 });
  expect(r[0]).toBe(rooms[0]);
  expect(r[2].z).toBeLessThan(rooms[2].z - 1);
  expect(fits(r, pool)).toBe(true);
});
