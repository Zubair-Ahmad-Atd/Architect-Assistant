import { describe, expect, it } from "vitest";

import { fitView, gridSteps, isTrackpadPan, resizeView, scaleOf, zoomAround } from "./camera";
import { afterEdit, afterRedo, afterUndo, emptyRedo, nextRedo } from "./redo";

const size = { w: 1200, h: 700 };
const ins = { l: 12, t: 64, r: 336, b: 80 };

describe("fitView", () => {
  it("puts the box in the middle of the safe area", () => {
    const vb = fitView({ x0: 0, y0: 0, x1: 40, y1: 60 }, size, ins, 0);
    const s = scaleOf(vb, size);
    // box centre (20, 30) lands at the safe-area centre in pixels
    expect((20 - vb.x) * s).toBeCloseTo(12 + (1200 - 12 - 336) / 2);
    expect((30 - vb.y) * s).toBeCloseTo(64 + (700 - 64 - 80) / 2);
    // height limits it: 60 ft fill the 556 px safe height
    expect(60 * s).toBeCloseTo(556);
    expect(vb.w / vb.h).toBeCloseTo(1200 / 700);
  });
});

describe("resizeView", () => {
  it("keeps zoom and the centre when the canvas gets narrower", () => {
    const vb = fitView({ x0: 0, y0: 0, x1: 40, y1: 60 }, size, ins, 0);
    const to = { w: 840, h: 700 };
    const v2 = resizeView(vb, size, to, ins);
    expect(scaleOf(v2, to)).toBeCloseTo(scaleOf(vb, size));
    const s = scaleOf(v2, to);
    expect((20 - v2.x) * s).toBeCloseTo(12 + (840 - 12 - 336) / 2);
  });
});

describe("zoomAround", () => {
  it("keeps the point under the mouse still", () => {
    const vb = { x: 0, y: 0, w: 100, h: 50 };
    const z = zoomAround(vb, 2, 30, 20);
    expect(z.w).toBe(50);
    expect((30 - z.x) / z.w).toBeCloseTo((30 - vb.x) / vb.w);
    expect((20 - z.y) / z.h).toBeCloseTo((20 - vb.y) / vb.h);
  });
  it("stops at the limits", () => {
    expect(zoomAround({ x: 0, y: 0, w: 10, h: 5 }, 100, 0, 0, 6).w).toBe(6);
  });
});

describe("gridSteps", () => {
  it("uses 1 ft lines close up and coarser ones far out", () => {
    expect(gridSteps(20)).toEqual({ minor: 1, major: 5 });
    expect(gridSteps(4)).toEqual({ minor: 5, major: 25 });
    expect(gridSteps(1)).toEqual({ minor: 10, major: 50 });
  });
});

describe("isTrackpadPan", () => {
  const ev = (o: Partial<{ ctrlKey: boolean; metaKey: boolean; deltaX: number; deltaY: number; deltaMode: number }>) =>
    ({ ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 0, deltaMode: 0, ...o });
  it("mouse wheel steps zoom", () => {
    expect(isTrackpadPan(ev({ deltaY: 100 }))).toBe(false);
    expect(isTrackpadPan(ev({ deltaY: -120 }))).toBe(false);
    expect(isTrackpadPan(ev({ deltaY: 3, deltaMode: 1 }))).toBe(false);
  });
  it("pinch zooms, two-finger scroll pans", () => {
    expect(isTrackpadPan(ev({ deltaY: 4.5, ctrlKey: true }))).toBe(false);
    expect(isTrackpadPan(ev({ deltaY: 7 }))).toBe(true);
    expect(isTrackpadPan(ev({ deltaX: 12, deltaY: 40 }))).toBe(true);
  });
});

describe("redo list", () => {
  it("undo then redo gives the same edits back, and a new edit clears redo", () => {
    let s = emptyRedo<string>();
    for (const e of ["a", "b", "c"]) s = afterEdit(s, e);
    s = afterUndo(s); s = afterUndo(s);
    expect(nextRedo(s)).toBe("b");
    s = afterRedo(s);
    expect(nextRedo(s)).toBe("c");
    expect(s.done).toEqual(["a", "b"]);
    s = afterEdit(s, "d");
    expect(nextRedo(s)).toBeNull();
  });
  it("undo of an edit from before the page opened leaves redo empty", () => {
    expect(nextRedo(afterUndo(emptyRedo<string>()))).toBeNull();
  });
});
