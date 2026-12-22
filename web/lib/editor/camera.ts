// Canvas editor camera (21 Dec): pure helpers for the full-screen plan canvas.
// The SVG viewBox is the camera. Its aspect always matches the element, so 1 SVG unit (1 ft)
// is the same number of pixels across and down, and a "safe area" (the canvas minus the floating
// pills and the inspector card) is where Fit puts the drawing.

export type ViewBox = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };
export type Insets = { l: number; t: number; r: number; b: number };
export type Box = { x0: number; y0: number; x1: number; y1: number };

export const NO_INSETS: Insets = { l: 0, t: 0, r: 0, b: 0 };

/** Pixels per SVG unit for a view shown in an element of this size. */
export const scaleOf = (vb: ViewBox, size: Size) => (vb.w > 0 ? size.w / vb.w : 1);

/** The view that shows `box` as large as it fits inside the safe area (element minus insets). */
export function fitView(box: Box, size: Size, ins: Insets = NO_INSETS, pad = 0.04): ViewBox {
  const safeW = Math.max(40, size.w - ins.l - ins.r);
  const safeH = Math.max(40, size.h - ins.t - ins.b);
  const bw = Math.max(1, box.x1 - box.x0), bh = Math.max(1, box.y1 - box.y0);
  const s = Math.min(safeW / (bw * (1 + 2 * pad)), safeH / (bh * (1 + 2 * pad)));
  // centre of the box goes to the centre of the safe area
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const sx = ins.l + safeW / 2, sy = ins.t + safeH / 2;
  return { x: cx - sx / s, y: cy - sy / s, w: size.w / s, h: size.h / s };
}

/** Keep the zoom and the middle of the safe area fixed when the element changes size
 *  (window resize, chat panel opening). */
export function resizeView(vb: ViewBox, from: Size, to: Size, ins: Insets = NO_INSETS, insTo: Insets = ins): ViewBox {
  if (!from.w || !from.h) return vb;
  const s = scaleOf(vb, from);
  const cx = vb.x + (ins.l + (from.w - ins.l - ins.r) / 2) / s;
  const cy = vb.y + (ins.t + (from.h - ins.t - ins.b) / 2) / s;
  const sx = insTo.l + (to.w - insTo.l - insTo.r) / 2, sy = insTo.t + (to.h - insTo.t - insTo.b) / 2;
  return { x: cx - sx / s, y: cy - sy / s, w: to.w / s, h: to.h / s };
}

/** Zoom by k (k > 1 zooms in) keeping the SVG point (px, py) still on screen. The view width is
 *  kept between minW and maxW units. */
export function zoomAround(vb: ViewBox, k: number, px: number, py: number, minW = 6, maxW = 2000): ViewBox {
  const w = Math.min(maxW, Math.max(minW, vb.w / k));
  const f = w / vb.w;
  return { x: px - (px - vb.x) * f, y: py - (py - vb.y) * f, w, h: vb.h * f };
}

/** Grid spacing for the canvas background: minor and major lines in feet, chosen so minor lines
 *  are never closer than about 9 px. 1 ft / 5 ft close up, 5 / 25 further out, then 10 / 50. */
export function gridSteps(pxPerFt: number): { minor: number; major: number } {
  for (const [minor, major] of [[1, 5], [5, 25], [10, 50], [50, 250]] as const) {
    if (minor * pxPerFt >= 9) return { minor, major };
  }
  return { minor: 100, major: 500 };
}

/** A wheel event from a trackpad two-finger scroll (pan) rather than a mouse wheel (zoom).
 *  Pinch on a trackpad arrives as ctrl + wheel and is a zoom. Mouse wheels send whole steps
 *  (usually 100 or 120 px, or lines); trackpads send small, uneven pixel steps and sideways moves. */
export function isTrackpadPan(e: { ctrlKey: boolean; metaKey: boolean; deltaX: number; deltaY: number; deltaMode: number }): boolean {
  if (e.ctrlKey || e.metaKey) return false;
  if (e.deltaMode !== 0) return false;
  if (Math.abs(e.deltaX) > 0.5) return true;
  const dy = Math.abs(e.deltaY);
  return dy > 0 && (dy < 30 || !Number.isInteger(dy));
}

/** Zoom factor for one wheel event (mouse wheel step or pinch). */
export const wheelZoom = (e: { deltaY: number; deltaMode: number; ctrlKey: boolean }) => {
  const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  return Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
};
