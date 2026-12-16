import { describe, expect, it } from "vitest";

import { push, redo, start, undo } from "./history";

describe("undo and redo", () => {
  it("goes back and forward", () => {
    let h = start(0);
    h = push(h, 1);
    h = push(h, 2);
    h = undo(h);
    expect(h.present).toBe(1);
    h = redo(h);
    expect(h.present).toBe(2);
  });
  it("a new step clears redo", () => {
    let h = push(push(start(0), 1), 2);
    h = push(undo(h), 9);
    expect(h.future).toEqual([]);
    expect(redo(h).present).toBe(9);
  });
  it("keeps only 50 steps", () => {
    let h = start(0);
    for (let i = 1; i <= 80; i++) h = push(h, i);
    expect(h.past.length).toBe(50);
    for (let i = 0; i < 100; i++) h = undo(h);
    expect(h.present).toBe(30);             // 80 - 50
  });
});
