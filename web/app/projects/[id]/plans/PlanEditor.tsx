"use client";
// Phase 10B: one floor of the 2D plan, drawn like an architect's working drawing, and editable.
// Plan feet are SVG units (1 unit = 1 ft), y flipped so the plan reads like the PDF.
//
// What is drawn (bottom to top): the plot line and open ground, floor finishes by room use,
// furniture, stairs with UP arrow, the column grid with bubbles, walls as solid poché (9 in
// outside, 4.5 in inside) with every opening cut out, windows as triple lines, doors with leaf
// and swing arc, columns, the ramp and entry arrow, room names with size and area, dimension
// strings, door/window tags, north arrow, scale bar and title.
//
// Editing (tool = "select"): click a wall, door or window to select it. Drag a wall to move it
// (the server moves it, re-solves the rooms and re-checks the rules). Drag a door or window
// along its wall, or drag its end handles to make it wider or narrower. Empty space: drag to
// pan, wheel to zoom. Tool "door" / "window": a ghost follows the mouse along the nearest wall;
// click to add it there. Keys are handled by PlansStep (Delete, Ctrl+Z, arrows, Esc, V/D/W).
//
// 21 Dec canvas editor: the SVG fills the whole canvas and its viewBox is the camera
// (lib/editor/camera.ts). A paper grid that changes spacing with zoom sits behind the drawing.
// Pan: drag empty space, the Pan tool (H), hold Space and drag, the middle button, or a two-finger
// trackpad scroll. Zoom: mouse wheel or pinch / Ctrl + wheel, towards the mouse. Fit puts the plan
// in the part of the canvas that the floating pills and the inspector card do not cover (insets).
// Click inside a room to select it: it gets a blue outline and its sizes as dimension lines.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { fitView, gridSteps, isTrackpadPan, NO_INSETS, resizeView, wheelZoom, zoomAround, type Insets, type Size } from "@/lib/editor/camera";

import type { PlanRoom } from "@/lib/phase5/plan";
import {
  arcPath, cut, doorSwing, fmtFt, moveWallEdit, snap, wallPieces,
  type Door, type Drawing, type Edit, type Plan, type Win, type WallPiece,
} from "@/lib/phase9/drawing";
import { furnish, type Shape } from "@/lib/phase10b/furniture";
import {
  airwells, dimTexts, dragOpening, ghostAt, gridLetter, INNER_T, isCupboard, northRotation, OUTER_T, offsets, pieceOf, roomLabel,
  roomSideFor, scaleBar, stairDrawing, tagOpenings, wallAt, wallMovePreview, type Ghost, type ViewBox,
} from "@/lib/phase10b/plan2d";
import styles from "./plans.module.css";

export type Tool = "select" | "door" | "window" | "pan";
export type Selection = { kind: "door" | "window" | "wall" | "room"; id: string } | null;
export type Layers = { dims: boolean; furniture: boolean; grid: boolean; tags: boolean; labels: boolean; paper: boolean };
export type SitePlan = {
  corners: number[][]; north_deg?: number;
  edges?: { tag?: string; road_width_ft?: number | null; is_front?: boolean }[];
} | null;

type Props = {
  plan: Plan;
  drawing: Drawing;
  level: number;
  busy: boolean;
  tool: Tool;
  layers: Layers;
  site: SitePlan;
  selection: Selection;
  newDoorW: number;
  newWindowW: number;
  onSelect: (s: Selection) => void;
  onEdit: (e: Edit) => void;
  onTool: (t: Tool) => void;
  onHint?: (s: string) => void;
  fitKey?: number;              // changes when the Fit button is pressed
  zoomKey?: { n: number; k: number };
  insets?: Insets;              // px of the canvas covered by floating pills and the inspector
};

type Drag =
  | { kind: "wall"; piece: WallPiece; key: string; now: number; moved: boolean }
  | { kind: "door" | "window"; id: string; grip: "start" | "end" | "move"; grab: number; at: number; width: number;
      now: [number, number]; moved: boolean }
  | { kind: "pan"; cx: number; cy: number; vb: ViewBox; moved: boolean; free?: boolean };

export const wallKey = (p: WallPiece) => `${p.axis}:${p.line}:${p.s}`;

const PAD = { l: 13, r: 11, t: 8, b: 18 };
const FLOOR_FILL: Record<string, string> = {
  bath: "url(#p-tile-s)", bath_wc: "url(#p-tile-s)", wc: "url(#p-tile-s)", laundry: "url(#p-tile-s)",
  kitchen: "url(#p-tile-k)", bedroom: "url(#p-wood)", servant: "url(#p-wood)",
  lounge: "url(#p-marble)", living: "url(#p-marble)", drawing: "url(#p-marble)", dining: "url(#p-marble)",
  passage: "url(#p-marble)", prayer: "#f4f1e8", stair: "#f1f1ef", porch: "url(#p-paving)", garage: "url(#p-paving)",
  store: "#f6f4ef", other: "#f6f4ef",
};

export default function PlanEditor(props: Props) {
  const { plan, drawing, level, busy, tool, layers, site, selection, onSelect, onEdit, onHint } = props;
  const svg = useRef<SVGSVGElement>(null);
  const floor = plan.floors.find((f) => f.level === level);
  const rooms = useMemo(() => floor?.rooms ?? [], [floor]);
  const pieces = useMemo(() => wallPieces(rooms), [rooms]);

  // ------------------------------------------------------------------ frame (all floors and the plot, so floors line up)
  const frame = useMemo(() => {
    const xs = plan.floors.flatMap((f) => f.rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]));
    const ys = plan.floors.flatMap((f) => f.rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]));
    for (const c of site?.corners ?? []) { xs.push(c[0]); ys.push(c[1]); }
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    return { minX, maxX, minY, maxY, W: maxX - minX + PAD.l + PAD.r, H: maxY - minY + PAD.t + PAD.b };
  }, [plan, site]);
  const { minX, maxY, W, H } = frame;
  const X = useCallback((x: number) => x - minX + PAD.l, [minX]);
  const Y = useCallback((y: number) => maxY - y + PAD.t, [maxY]);
  const toSvg = useCallback((x: number, y: number): [number, number] => [X(x), Y(y)], [X, Y]);

  // ------------------------------------------------------------------ camera
  const insets = props.insets ?? NO_INSETS;
  const insRef = useRef(insets);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  const [vb, setVb] = useState<ViewBox | null>(null);
  const view: ViewBox = vb ?? { x: 0, y: 0, w: W, h: H };
  const maxW = Math.max(W, H) * 4;
  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const next = { w: e.contentRect.width, h: e.contentRect.height };
      const prev = sizeRef.current;
      if (Math.abs(next.w - prev.w) < 0.5 && Math.abs(next.h - prev.h) < 0.5) return;
      sizeRef.current = next;
      setSize(next);
      setVb((v) => (v && prev.w ? resizeView(v, prev, next, insRef.current) : v));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the inspector or a panel moved: keep the plan in the middle of what is still free
  useEffect(() => {
    const old = insRef.current;
    insRef.current = insets;
    if (old.l === insets.l && old.t === insets.t && old.r === insets.r && old.b === insets.b) return;
    setVb((v) => (v && sizeRef.current.w ? resizeView(v, sizeRef.current, sizeRef.current, old, insets) : v));
  }, [insets]);
  const ready = size.w > 0;
  // Fit shows the plot and every floor with room for the dimension strings round them (the
  // scale bar and title under the drawing stay just outside, a scroll away)
  const fitBox = useMemo(() => ({ x0: PAD.l - 6, y0: PAD.t - 5.5, x1: W - PAD.r + 7, y1: H - PAD.b + 6 }), [W, H]);
  useEffect(() => {
    if (ready) setVb(fitView(fitBox, sizeRef.current, insRef.current, 0.02));
  }, [fitBox, props.fitKey, ready]);
  useEffect(() => {
    if (!props.zoomKey) return;
    setVb((v) => {
      if (!v || !sizeRef.current.w) return v;
      const sz = sizeRef.current, ins = insRef.current, s = sz.w / v.w;
      return zoomAround(v, props.zoomKey!.k, v.x + (ins.l + (sz.w - ins.l - ins.r) / 2) / s, v.y + (ins.t + (sz.h - ins.t - ins.b) / 2) / s, 6, maxW);
    });
  }, [props.zoomKey, maxW]);
  const pxPerFt = size.w && view.w ? size.w / view.w : 10;

  // hold Space to pan with the left button
  const [space, setSpace] = useState(false);
  useEffect(() => {
    const typing = (t: EventTarget | null) => !!(t as HTMLElement)?.closest?.("input, select, textarea, button, [contenteditable]");
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && !typing(e.target)) { e.preventDefault(); setSpace(true); } };
    const upK = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    const blur = () => setSpace(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", upK);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", upK); window.removeEventListener("blur", blur); };
  }, []);

  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  useEffect(() => { setGhost(null); }, [tool, level]);

  const doors = useMemo(() => drawing.doors.filter((d) => d.level === level), [drawing.doors, level]);
  const windows = useMemo(() => drawing.windows.filter((w) => w.level === level), [drawing.windows, level]);
  const tags = useMemo(() => tagOpenings(drawing, level), [drawing, level]);
  const furniture = useMemo(() => (layers.furniture ? furnish(rooms, doors, windows) : []), [layers.furniture, rooms, doors, windows]);
  const isGround = level === Math.min(...plan.floors.map((f) => f.level));

  // ------------------------------------------------------------------ pointer helpers
  const feetAt = useCallback((clientX: number, clientY: number): [number, number] => {
    const el = svg.current;
    if (!el) return [0, 0];
    const pt = el.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const m = el.getScreenCTM();
    const p = m ? pt.matrixTransform(m.inverse()) : pt;
    return [p.x + minX - PAD.l, maxY + PAD.t - p.y];
  }, [minX, maxY]);
  const ftPerPx = useCallback(() => {
    const m = svg.current?.getScreenCTM();
    return m ? 1 / m.a : 0.1;
  }, []);

  // wheel: mouse wheel and pinch zoom towards the mouse, two-finger trackpad scroll pans
  // (needs a non-passive listener to stop the page from scrolling)
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const m = el.getScreenCTM();
      if (!m) return;
      if (isTrackpadPan(ev)) {
        const k = 1 / m.a;
        setVb((v) => (v ? { ...v, x: v.x + ev.deltaX * k, y: v.y + ev.deltaY * k } : v));
        return;
      }
      const pt = el.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(m.inverse());
      setVb((v) => (v ? zoomAround(v, wheelZoom(ev), p.x, p.y, 6, maxW) : v));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [maxW]);

  // ------------------------------------------------------------------ openings with holes in walls
  const holes = useMemo(() => {
    const m = new Map<string, [number, number][]>();
    for (const o of [...doors.filter((d) => d.points.length), ...windows]) {
      const k = `${o.axis}:${Math.round(o.line * 1e4) / 1e4}`;
      m.set(k, [...(m.get(k) ?? []), [o.at_ft, o.at_ft + o.width_ft]]);
    }
    return m;
  }, [doors, windows]);
  const outerAt = useMemo(() => new Map(pieces.map((p) => [`${p.axis}:${p.line}`, p.outer])), [pieces]);
  const thick = (axis: string, line: number) => (outerAt.get(`${axis}:${Math.round(line * 1e4) / 1e4}`) === false ? INNER_T : OUTER_T);

  // shown positions (while dragging)
  const shownDoor = (d: Door): Door => (drag && drag.kind === "door" && drag.id === d.id
    ? { ...d, at_ft: drag.now[0], width_ft: drag.now[1] } : d);
  const shownWin = (w: Win): Win => (drag && drag.kind === "window" && drag.id === w.id
    ? { ...w, at_ft: drag.now[0], width_ft: drag.now[1] } : w);

  // ------------------------------------------------------------------ events
  function down(ev: React.PointerEvent, what: Drag | null) {
    if (ev.button !== 0 && ev.button !== 1) return;
    ev.stopPropagation();
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    setHover(null);
    if (what) setDrag(what);
  }

  // Pan tool, Space held or the middle button: every press pans, even on a wall or a door
  function panCapture(ev: React.PointerEvent) {
    if (!(ev.button === 1 || (ev.button === 0 && (tool === "pan" || space)))) return;
    ev.preventDefault();
    ev.stopPropagation();
    svg.current?.setPointerCapture?.(ev.pointerId);
    setHover(null);
    setDrag({ kind: "pan", cx: ev.clientX, cy: ev.clientY, vb: view, moved: false, free: true });
  }

  function bgDown(ev: React.PointerEvent) {
    if (tool === "pan") return;
    if (tool !== "select") {
      if (ghost?.ok && !busy) {
        onEdit(tool === "door"
          ? { op: "add_door", level, x_ft: ghost.x, y_ft: ghost.y, width_ft: ghost.width }
          : { op: "add_window", level, x_ft: ghost.x, y_ft: ghost.y, width_ft: ghost.width });
      } else if (ghost && !ghost.ok) onHint?.(ghost.why);
      else onHint?.(tool === "door" ? "Move the mouse onto a wall to place the door." : "Move the mouse onto an outside wall to place the window.");
      return;
    }
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    setDrag({ kind: "pan", cx: ev.clientX, cy: ev.clientY, vb: view, moved: false });
  }

  function move(ev: React.PointerEvent) {
    const [x, y] = feetAt(ev.clientX, ev.clientY);
    if (!drag) {
      const overOpening = (ev.target as Element).closest?.("[data-door], [data-window], [data-grip]");
      if (tool === "select" && overOpening) setHover(null);
      else if (tool === "select") {
        const hit = wallAt(rooms, x, y, Math.max(0.5, 7 * ftPerPx()), pieces);
        setHover(hit ? wallKey(hit.piece) : null);
      } else if (tool === "door" || tool === "window") {
        setGhost(ghostAt(tool, rooms, drawing, level, x, y, tool === "door" ? props.newDoorW : props.newWindowW, Math.max(1, 14 * ftPerPx())));
      }
      return;
    }
    if (drag.kind === "pan") {
      const k = ftPerPx();
      const dx = (ev.clientX - drag.cx) * k, dy = (ev.clientY - drag.cy) * k;
      setVb({ ...drag.vb, x: drag.vb.x - dx, y: drag.vb.y - dy });
      if (!drag.moved && Math.hypot(dx, dy) > 3 * k) setDrag({ ...drag, moved: true });
      return;
    }
    if (busy) return;
    if (drag.kind === "wall") {
      const now = snap(drag.piece.axis === "x" ? x : y);
      setDrag({ ...drag, now, moved: drag.moved || Math.abs(now - drag.piece.line) >= 0.25 });
      return;
    }
    const o = drag.kind === "door" ? doors.find((d) => d.id === drag.id) : windows.find((w) => w.id === drag.id);
    if (!o) return;
    const along = o.axis === "x" ? y : x;
    const max = drag.kind === "door" ? 6 : 10, min = drag.kind === "door" ? 2 : 1;
    const now = dragOpening(drag.at, drag.width, drag.grip, along, drag.grab, min, max);
    setDrag({ ...drag, now, moved: drag.moved || Math.abs(now[0] - drag.at) >= 0.25 || Math.abs(now[1] - drag.width) >= 0.25 });
  }

  function up(ev: React.PointerEvent) {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === "pan") {
      if (d.moved || d.free) return;
      // a click (no drag) on empty space: select the room under the mouse, or nothing
      const [x, y] = feetAt(ev.clientX, ev.clientY);
      const hit = rooms.filter((r) => x >= r.x_ft && x <= r.x_ft + r.width_ft && y >= r.y_ft && y <= r.y_ft + r.length_ft)
        .sort((a, b) => a.width_ft * a.length_ft - b.width_ft * b.length_ft)[0];
      onSelect(hit ? { kind: "room", id: hit.id } : null);
      return;
    }
    if (d.kind === "wall") {
      if (!d.moved) return;
      const rs = roomSideFor(rooms, d.piece);
      if (rs) onEdit(moveWallEdit(level, rs.room, rs.side, d.now));
      return;
    }
    if (!d.moved) return;
    const [at, width] = d.now;
    const resized = Math.abs(width - d.width) > 1e-6;
    if (d.kind === "door") onEdit(resized ? { op: "edit_door", door_id: d.id, at_ft: at, width_ft: width } : { op: "move_door", door_id: d.id, at_ft: at });
    else onEdit(resized ? { op: "edit_window", window_id: d.id, at_ft: at, width_ft: width } : { op: "edit_window", window_id: d.id, at_ft: at });
  }

  function startOpening(ev: React.PointerEvent, kind: "door" | "window", o: Door | Win, grip: "start" | "end" | "move") {
    if (tool !== "select") return;
    onSelect({ kind, id: o.id });
    if (busy) { ev.stopPropagation(); return; }
    const [x, y] = feetAt(ev.clientX, ev.clientY);
    const along = o.axis === "x" ? y : x;
    down(ev, { kind, id: o.id, grip, grab: along - o.at_ft, at: o.at_ft, width: o.width_ft, now: [o.at_ft, o.width_ft], moved: false });
  }

  if (!floor) return <div className={styles.empty}>This floor has no rooms.</div>;

  // ------------------------------------------------------------------ pieces of the drawing
  const xs = [...new Set(rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]))];
  const ys = [...new Set(rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]))];
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const plotYmin = Math.min(by0, ...(site?.corners ?? []).map((c) => c[1]));
  const plotXmin = Math.min(bx0, ...(site?.corners ?? []).map((c) => c[0]));
  const dimY1 = Y(plotYmin) + 2.6, dimY2 = Y(plotYmin) + 4.6;
  const dimX1 = X(plotXmin) - 2.6, dimX2 = X(plotXmin) - 4.6;
  const selWall = selection?.kind === "wall" ? pieces.find((p) => wallKey(p) === selection.id) ?? null : null;
  const cursor = drag?.kind === "pan" ? "grabbing" : space || tool === "pan" ? "grab"
    : tool !== "select" ? (ghost?.ok ? "copy" : "crosshair") : hover ? "pointer" : "default";
  const selRoom = selection?.kind === "room" ? rooms.find((r) => r.id === selection.id) ?? null : null;
  const g = gridSteps(pxPerFt);
  const px = 1 / pxPerFt;    // one screen pixel in feet
  const sb = scaleBar(bx1 - bx0);
  const floorName = level === 0 ? "GROUND FLOOR PLAN" : level === -1 ? "BASEMENT PLAN" :
    `${["", "FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH"][level] ?? `FLOOR ${level}`} FLOOR PLAN`;
  const totalArea = rooms.filter((r) => r.type !== "porch").reduce((s, r) => s + r.width_ft * r.length_ft, 0);

  return (
    <svg ref={svg} className={styles.canvas} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="img" style={{ cursor }}
      aria-label={`Plan of floor ${level}`} data-tool={tool} data-fx={minX - PAD.l} data-fy={maxY + PAD.t} data-zoom={pxPerFt.toFixed(2)}
      onPointerDownCapture={panCapture} onPointerDown={bgDown} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => { setHover(null); setGhost(null); }} onAuxClick={(e) => e.preventDefault()}>
      <Defs />
      <defs>
        <pattern id="p-canvas-minor" x={X(0)} y={Y(0)} width={g.minor} height={g.minor} patternUnits="userSpaceOnUse">
          <path d={`M0 0H${g.minor}M0 0V${g.minor}`} className={styles.gridMinor} />
        </pattern>
        <pattern id="p-canvas-major" x={X(0)} y={Y(0)} width={g.major} height={g.major} patternUnits="userSpaceOnUse">
          <path d={`M0 0H${g.major}M0 0V${g.major}`} className={styles.gridMajor} />
        </pattern>
      </defs>
      <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} className={styles.canvasBg} />
      {layers.paper !== false && (
        <>
          <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="url(#p-canvas-minor)" />
          <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="url(#p-canvas-major)" />
        </>
      )}

      {/* plot: open ground inside the plot line, road label on the road side */}
      {site?.corners?.length ? (
        <g>
          <polygon points={site.corners.map((c) => toSvg(c[0], c[1]).join(",")).join(" ")} fill="url(#p-ground)" className={styles.plot} />
          {site.corners.map((c, i) => {
            const n = site.corners[(i + 1) % site.corners.length];
            const e = site.edges?.[i];
            if (!e || (e.tag !== "road" && !e.is_front)) return null;
            const [ax, ay] = toSvg(c[0], c[1]), [bxx, byy] = toSvg(n[0], n[1]);
            const len = Math.hypot(bxx - ax, byy - ay);
            // outward normal: the plot is counter-clockwise in plan feet, so clockwise on screen (y down)
            const nx = -(byy - ay) / len, ny = (bxx - ax) / len;
            const mx = (ax + bxx) / 2 + nx * 6.6, my = (ay + byy) / 2 + ny * 6.6;
            let ang = (Math.atan2(byy - ay, bxx - ax) * 180) / Math.PI;
            if (ang > 90 || ang < -90) ang += 180;
            return (
              <g key={`road${i}`} className={styles.road}>
                <line x1={ax + nx * 1.1} y1={ay + ny * 1.1} x2={bxx + nx * 1.1} y2={byy + ny * 1.1} />
                <text x={mx} y={my} transform={`rotate(${ang} ${mx} ${my})`} textAnchor="middle" dominantBaseline="middle">
                  {e.road_width_ft ? `${fmtFt(e.road_width_ft)} WIDE ROAD` : "ROAD"}
                </text>
              </g>
            );
          })}
        </g>
      ) : null}

      {/* floor finishes */}
      {rooms.map((r) => (
        <rect key={r.id} x={X(r.x_ft)} y={Y(r.y_ft + r.length_ft)} width={r.width_ft} height={r.length_ft}
          fill={isCupboard(r) ? "url(#p-hatch)" : FLOOR_FILL[r.type] ?? "#f6f4ef"} />
      ))}

      {/* airwells: open to the sky (cross and label, as on a drawing) */}
      {airwells(rooms).map(([x0, y0, x1, y1], i) => {
        const [cx, cy] = toSvg((x0 + x1) / 2, (y0 + y1) / 2);
        const big = x1 - x0 >= 3 && y1 - y0 >= 2;
        return (
          <g key={`aw${i}`} className={styles.airwell}>
            <rect x={X(x0)} y={Y(y1)} width={x1 - x0} height={y1 - y0} />
            <line x1={X(x0)} y1={Y(y1)} x2={X(x1)} y2={Y(y0)} /><line x1={X(x0)} y1={Y(y0)} x2={X(x1)} y2={Y(y1)} />
            {big && <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central">OPEN TO SKY</text>}
          </g>
        );
      })}

      {/* column grid */}
      {layers.grid && drawing.grid ? (
        <g className={styles.grid}>
          {drawing.grid.x_ft.map((gx, i) => (
            <g key={`gx${i}`}>
              <line x1={X(gx)} x2={X(gx)} y1={Y(by1) - 3.2} y2={Y(by0) + 0.6} />
              <circle cx={X(gx)} cy={Y(by1) - 4.1} r={0.9} />
              <text x={X(gx)} y={Y(by1) - 4.1} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
            </g>
          ))}
          {drawing.grid.y_ft.map((gy, i) => (
            <g key={`gy${i}`}>
              <line y1={Y(gy)} y2={Y(gy)} x1={X(bx0) - 0.6} x2={X(bx1) + 3.2} />
              <circle cx={X(bx1) + 4.1} cy={Y(gy)} r={0.9} />
              <text x={X(bx1) + 4.1} y={Y(gy)} textAnchor="middle" dominantBaseline="central">{gridLetter(i)}</text>
            </g>
          ))}
        </g>
      ) : null}

      {/* furniture */}
      {furniture.length ? (
        <g className={styles.furn}>
          {furniture.map((p, i) => <g key={`f${i}`}>{p.shapes.map((s, j) => <FurnShape key={j} s={s} X={X} Y={Y} />)}</g>)}
        </g>
      ) : null}

      {/* stairs */}
      {rooms.filter((r) => r.type === "stair").map((r) => {
        const sd = stairDrawing(r);
        const arrow = sd.arrow.map(([x, y]) => toSvg(x, y).join(",")).join(" ");
        const [ux, uy] = toSvg(...sd.upAt);
        const last = sd.arrow[sd.arrow.length - 1], prev = sd.arrow[sd.arrow.length - 2];
        const [lx, ly] = toSvg(...last), [px, py] = toSvg(...prev);
        const ang = Math.atan2(ly - py, lx - px);
        const head = [[lx, ly], [lx - 0.7 * Math.cos(ang - 0.4), ly - 0.7 * Math.sin(ang - 0.4)], [lx - 0.7 * Math.cos(ang + 0.4), ly - 0.7 * Math.sin(ang + 0.4)]];
        return (
          <g key={`st${r.id}`} className={styles.stair}>
            {sd.treads.map(([ax, ay, bx2, by2], i) => <line key={i} x1={X(ax)} y1={Y(ay)} x2={X(bx2)} y2={Y(by2)} />)}
            {sd.split && <line x1={X(sd.split[0])} y1={Y(sd.split[1])} x2={X(sd.split[2])} y2={Y(sd.split[3])} className={styles.stairSplit} />}
            <polyline points={arrow} className={styles.stairArrow} />
            <polygon points={head.map((p) => p.join(",")).join(" ")} className={styles.stairHead} />
            <text x={ux} y={uy} textAnchor="middle" dominantBaseline="central" className={styles.stairUp}>UP</text>
          </g>
        );
      })}

      {/* ramp */}
      {isGround && drawing.ramp?.fits && drawing.ramp.run && drawing.ramp.landing ? (
        <g className={styles.ramp}>
          {[drawing.ramp.landing, drawing.ramp.run].map((b, i) => (
            <rect key={`ramp${i}`} x={X(b[0])} y={Y(b[3])} width={b[2] - b[0]} height={b[3] - b[1]} />))}
          {(() => {
            const [x0, y0, x1, y1] = drawing.ramp!.run!;
            const [cx, cy] = toSvg((x0 + x1) / 2, (y0 + y1) / 2);
            const vert = y1 - y0 > x1 - x0;
            return <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" transform={vert ? `rotate(-90 ${cx} ${cy})` : undefined}>RAMP 1:12 UP</text>;
          })()}
        </g>
      ) : null}

      {/* walls (poché) with the openings cut out */}
      <g>
        {pieces.flatMap((p, i) => {
          const t = p.outer ? OUTER_T : INNER_T;
          const key = wallKey(p);
          const on = selWall && wallKey(selWall) === key;
          const hv = hover === key && tool === "select";
          return cut(p.s - t / 2, p.e + t / 2, holes.get(`${p.axis}:${p.line}`) ?? []).map(([a, b], j) => {
            const [x, y, w, h] = p.axis === "x" ? [X(p.line - t / 2), Y(b), t, b - a] : [X(a), Y(p.line + t / 2), b - a, t];
            return (
              <rect key={`w${i}-${j}`} x={x} y={y} width={w} height={h}
                className={`${p.outer ? styles.wallOuter : styles.wallInner} ${on ? styles.wallSel : hv ? styles.wallHover : ""}`}
                data-wall={key} data-axis={p.axis}
                onPointerDown={(ev) => {
                  if (tool !== "select") return;
                  onSelect({ kind: "wall", id: key });
                  if (busy) { ev.stopPropagation(); return; }
                  down(ev, { kind: "wall", piece: p, key, now: p.line, moved: false });
                }} />
            );
          });
        })}
      </g>

      {/* windows: frame lines on both wall faces + double glass line in the middle */}
      {windows.map((w0) => {
        const w = shownWin(w0);
        const t = thick(w.axis, w.line);
        const sel = selection?.kind === "window" && selection.id === w.id;
        const dash = w.kind === "window" ? undefined : "0.35 0.25";
        const [x, y, ww, hh] = w.axis === "x" ? [X(w.line - t / 2), Y(w.at_ft + w.width_ft), t, w.width_ft]
          : [X(w.at_ft), Y(w.line + t / 2), w.width_ft, t];
        const g = 0.09;
        return (
          <g key={w.id} className={`${styles.win} ${sel ? styles.sel : ""}`} data-window={w.id}
            onPointerDown={(ev) => startOpening(ev, "window", w0, "move")}>
            <title>{`${w.kind === "window" ? "Window" : w.kind === "high" ? "High window" : "Ventilator"} ${fmtFt(w.width_ft)}, sill ${fmtFt(w.sill_ft)}, head ${fmtFt(w.head_ft)}`}</title>
            <rect x={x} y={y} width={ww} height={hh} className={styles.winBody} />
            {w.axis === "x" ? (
              <>
                <line x1={x} x2={x} y1={y} y2={y + hh} className={styles.winFrame} />
                <line x1={x + ww} x2={x + ww} y1={y} y2={y + hh} className={styles.winFrame} />
                <line x1={X(w.line) - g} x2={X(w.line) - g} y1={y} y2={y + hh} className={styles.glass} strokeDasharray={dash} />
                <line x1={X(w.line) + g} x2={X(w.line) + g} y1={y} y2={y + hh} className={styles.glass} strokeDasharray={dash} />
              </>
            ) : (
              <>
                <line x1={x} x2={x + ww} y1={y} y2={y} className={styles.winFrame} />
                <line x1={x} x2={x + ww} y1={y + hh} y2={y + hh} className={styles.winFrame} />
                <line x1={x} x2={x + ww} y1={Y(w.line) - g} y2={Y(w.line) - g} className={styles.glass} strokeDasharray={dash} />
                <line x1={x} x2={x + ww} y1={Y(w.line) + g} y2={Y(w.line) + g} className={styles.glass} strokeDasharray={dash} />
              </>
            )}
            <rect x={x - 0.35} y={y - 0.35} width={ww + 0.7} height={hh + 0.7} className={styles.hit} />
          </g>
        );
      })}

      {/* doors: leaf + swing arc (arches: dashed head lines) */}
      {doors.map((d0) => {
        if (!d0.points.length) return null;
        const d = shownDoor(d0);
        const sel = selection?.kind === "door" && selection.id === d.id;
        const g = doorSwing(d);
        const t = thick(d.axis, d.line);
        const [ox, oy, ow, oh] = d.axis === "x" ? [X(d.line - t / 2), Y(d.at_ft + d.width_ft), t, d.width_ft]
          : [X(d.at_ft), Y(d.line + t / 2), d.width_ft, t];
        const leaf = g ? <line x1={X(g.hinge[0])} y1={Y(g.hinge[1])} x2={X(g.tip[0])} y2={Y(g.tip[1])} className={styles.leaf} /> : null;
        // the swing box (for hit testing): hinge, tip and jamb
        const hb = g ? [g.hinge, g.tip, g.jamb] : null;
        const hitBox = hb ? [Math.min(...hb.map((p) => X(p[0]))), Math.min(...hb.map((p) => Y(p[1]))),
          Math.max(...hb.map((p) => X(p[0]))), Math.max(...hb.map((p) => Y(p[1])))] : [ox, oy, ox + ow, oy + oh];
        return (
          <g key={d.id} className={`${styles.door} ${sel ? styles.sel : ""} ${d.kind === "main" ? styles.mainDoor : ""}`}
            data-door={d.id} onPointerDown={(ev) => startOpening(ev, "door", d0, "move")}>
            <title>{`${d.kind === "main" ? "Main door" : d.kind === "arch" ? "Open arch" : "Door"} ${fmtFt(d.width_ft)}`}</title>
            <rect x={ox} y={oy} width={ow} height={oh} className={styles.doorGap} />
            {g ? (
              <>
                <path d={arcPath(d, toSvg)} className={styles.arc} />
                {leaf}
              </>
            ) : (
              d.axis === "x" ? (
                <>
                  <line x1={ox} x2={ox} y1={oy} y2={oy + oh} className={styles.archLine} />
                  <line x1={ox + ow} x2={ox + ow} y1={oy} y2={oy + oh} className={styles.archLine} />
                </>
              ) : (
                <>
                  <line x1={ox} x2={ox + ow} y1={oy} y2={oy} className={styles.archLine} />
                  <line x1={ox} x2={ox + ow} y1={oy + oh} y2={oy + oh} className={styles.archLine} />
                </>
              )
            )}
            <rect x={hitBox[0] - 0.2} y={hitBox[1] - 0.2} width={hitBox[2] - hitBox[0] + 0.4} height={hitBox[3] - hitBox[1] + 0.4}
              className={styles.hit} />
          </g>
        );
      })}

      {/* columns (locked) */}
      {drawing.columns.filter((c) => rooms.some((r) => r.x_ft - 0.6 <= c.x_ft && c.x_ft <= r.x_ft + r.width_ft + 0.6
        && r.y_ft - 0.6 <= c.y_ft && c.y_ft <= r.y_ft + r.length_ft + 0.6)).map((c) => (
        <rect key={c.id} x={X(c.x_ft - c.b_in / 24)} y={Y(c.y_ft + c.h_in / 24)} width={c.b_in / 12} height={c.h_in / 12}
          className={styles.column}><title>{`Column ${c.id}: ${c.b_in}" x ${c.h_in}" (stays where it is)`}</title></rect>
      ))}

      {/* entry arrow at the main door */}
      {isGround && (() => {
        const m = doors.find((d) => d.kind === "main" && d.points.length);
        if (!m || m.swing_dir === undefined) return null;
        const mid = m.at_ft + m.width_ft / 2, out = -m.swing_dir;
        const tip = m.axis === "x" ? toSvg(m.line + out * 1.1, mid) : toSvg(mid, m.line + out * 1.1);
        const tail = m.axis === "x" ? toSvg(m.line + out * 3.6, mid) : toSvg(mid, m.line + out * 3.6);
        const a = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
        const hd = [tip, [tip[0] - 0.9 * Math.cos(a - 0.45), tip[1] - 0.9 * Math.sin(a - 0.45)], [tip[0] - 0.9 * Math.cos(a + 0.45), tip[1] - 0.9 * Math.sin(a + 0.45)]];
        const lab = m.axis === "x" ? toSvg(m.line + out * 4.6, mid) : toSvg(mid, m.line + out * 4.4);
        return (
          <g className={styles.entry}>
            <line x1={tail[0]} y1={tail[1]} x2={tip[0]} y2={tip[1]} />
            <polygon points={hd.map((p) => p.join(",")).join(" ")} />
            <text x={lab[0]} y={lab[1]} textAnchor="middle" dominantBaseline="central">ENTRY</text>
          </g>
        );
      })()}

      {/* room names, sizes and areas */}
      {layers.labels !== false && rooms.map((r) => {
        const l = roomLabel(r);
        if (!l) return null;
        const [cx, cy] = toSvg(l.x, l.y);
        const sub = l.fs * 0.72;
        const total = l.fs + (l.lines - 1) * sub * 1.25;
        const top = cy - total / 2 + l.fs * 0.8;
        return (
          <g key={`l${r.id}`} className={styles.label}>
            <text x={cx} y={top} fontSize={l.fs} textAnchor="middle" className={styles.roomName}>{l.name}</text>
            {l.lines >= 2 && <text x={cx} y={top + sub * 1.3} fontSize={sub} textAnchor="middle" className={styles.roomSize}>{l.size}</text>}
            {l.lines >= 3 && <text x={cx} y={top + sub * 2.55} fontSize={sub} textAnchor="middle" className={styles.roomArea}>{l.area}</text>}
          </g>
        );
      })}

      {/* door and window tags */}
      {layers.tags && (
        <g className={styles.tags}>
          {tags.doors.map((d) => {
            const mid = d.at_ft + d.width_ft / 2;
            const s = d.swing_dir ?? 1;
            const [x, y] = d.axis === "x" ? toSvg(d.line - s * 0.9, mid) : toSvg(mid, d.line - s * 0.9);
            return <g key={d.id}><circle cx={x} cy={y} r={0.62} /><text x={x} y={y} textAnchor="middle" dominantBaseline="central">{d.tag}</text></g>;
          })}
          {tags.windows.map((w) => {
            const mid = w.at_ft + w.width_ft / 2;
            const side = w.side === "left" || w.side === "bottom" ? -1 : 1;
            const [x, y] = w.axis === "x" ? toSvg(w.line + side * 1.5, mid) : toSvg(mid, w.line + side * 1.5);
            return <g key={w.id}><rect x={x - 0.75} y={y - 0.5} width={1.5} height={1.0} rx={0.15} /><text x={x} y={y} textAnchor="middle" dominantBaseline="central">{w.tag}</text></g>;
          })}
        </g>
      )}

      {/* dimension strings */}
      {layers.dims && (
        <>
          <DimRow positions={xs} axis="x" at={dimY1} X={X} Y={Y} ext={[Y(by0) + 0.5, dimY1]} />
          <DimRow positions={[bx0, bx1]} axis="x" at={dimY2} X={X} Y={Y} />
          <DimRow positions={ys} axis="y" at={dimX1} X={X} Y={Y} ext={[X(bx0) - 0.5, dimX1]} />
          <DimRow positions={[by0, by1]} axis="y" at={dimX2} X={X} Y={Y} />
        </>
      )}

      {/* selected room: blue outline and fill, width and length as dimension lines outside it */}
      {selRoom ? <RoomSelection r={selRoom} X={X} Y={Y} px={px} /> : null}

      {/* selection: wall drag preview, opening grips and clear distances */}
      {drag?.kind === "wall" && drag.moved ? <WallGhost drag={drag} rooms={rooms} X={X} Y={Y} /> : null}
      {selWall && !drag ? <WallGrip piece={selWall} X={X} Y={Y} /> : null}
      {selection && selection.kind !== "wall" ? (() => {
        const o = selection.kind === "door" ? doors.find((d) => d.id === selection.id) : windows.find((w) => w.id === selection.id);
        if (!o) return null;
        const s = selection.kind === "door" ? shownDoor(o as Door) : shownWin(o as Win);
        const piece = pieceOf(pieces, o);
        const off = offsets(piece, s.at_ft, s.width_ft);
        const a = s.at_ft, b = s.at_ft + s.width_ft;
        const P = (v: number): [number, number] => (s.axis === "x" ? toSvg(s.line, v) : toSvg(v, s.line));
        const out = 1.6;
        const N = (v: number, k: number): [number, number] => (s.axis === "x" ? toSvg(s.line + k, v) : toSvg(v, s.line + k));
        const sideSign = "swing_dir" in s && s.swing_dir ? -s.swing_dir : ("side" in s && (s.side === "left" || s.side === "bottom") ? -1 : 1);
        return (
          <g className={styles.selLayer}>
            {(["start", "end"] as const).map((grip) => {
              const [hx, hy] = P(grip === "start" ? a : b);
              return <rect key={grip} x={hx - 0.42} y={hy - 0.42} width={0.84} height={0.84} className={styles.grip}
                data-grip={grip} onPointerDown={(ev) => startOpening(ev, selection.kind as "door" | "window", o, grip)} />;
            })}
            {off && piece ? (
              <g className={styles.offDim}>
                {[[piece.s, a, off[0]], [b, piece.e, off[1]], [a, b, s.width_ft]].map(([p, q, v], i) => {
                  if (v < 0.05) return null;
                  const [x1, y1] = N(p, sideSign * out), [x2, y2] = N(q, sideSign * out);
                  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
                  const vert = s.axis === "x";
                  return (
                    <g key={i} className={i === 2 ? styles.offMain : undefined}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} />
                      <text x={mx + (vert ? -0.35 : 0)} y={my - (vert ? 0 : 0.35)} textAnchor="middle"
                        transform={vert ? `rotate(-90 ${mx - 0.35} ${my})` : undefined}>{fmtFt(v)}</text>
                    </g>
                  );
                })}
              </g>
            ) : null}
          </g>
        );
      })() : null}

      {/* ghost of a new door / window */}
      {ghost ? <GhostOpening g={ghost} tool={tool} X={X} Y={Y} t={thick(ghost.axis, ghost.line)} /> : null}

      {/* north arrow, scale bar, title */}
      <g className={styles.north} transform={`translate(${X(bx1) + 5.3} ${Y(by0) + 6.5}) rotate(${northRotation(site?.north_deg)})`}>
        <circle r={1.6} />
        <polygon points="0,-1.45 0.65,0.9 0,0.45 -0.65,0.9" />
        <text y={-2.1} textAnchor="middle">N</text>
      </g>
      <g className={styles.scale} transform={`translate(${X(bx0)} ${Y(plotYmin) + 10.6})`}>
        {Array.from({ length: sb.total / sb.step }, (_, i) => (
          <rect key={i} x={i * sb.step} y={0} width={sb.step} height={0.45} className={i % 2 ? styles.scaleW : styles.scaleB} />
        ))}
        {Array.from({ length: sb.total / sb.step + 1 }, (_, i) => (
          <text key={`t${i}`} x={i * sb.step} y={1.5} textAnchor="middle">{i * sb.step}</text>
        ))}
        <text x={sb.total + 1} y={0.5} dominantBaseline="middle">FT</text>
      </g>
      <g className={styles.title} transform={`translate(${X(bx0) + sb.total + 5} ${Y(plotYmin) + 10.4})`}>
        <text className={styles.titleMain}>{floorName}</text>
        <line x1={0} x2={textWidthFt(floorName)} y1={0.45} y2={0.45} />
        <text y={1.6} className={styles.titleSub}>{`Covered area ${Math.round(totalArea)} sq ft · Scale 1:100 at A3 · all sizes in feet and inches`}</text>
      </g>
    </svg>
  );
}

const textWidthFt = (s: string) => s.length * 1.05 * 0.66;

/** The selected room: outline, light fill and its width and length as dimension lines just
 *  outside it, with the size in a pill so it reads at any zoom (sizes in screen pixels via px). */
function RoomSelection({ r, X, Y, px }: { r: PlanRoom; X: (v: number) => number; Y: (v: number) => number; px: number }) {
  const x0 = X(r.x_ft), x1 = X(r.x_ft + r.width_ft), yT = Y(r.y_ft + r.length_ft), yB = Y(r.y_ft);
  const off = 18 * px, tick = 5 * px, fs = 11 * px;
  const pill = (cx: number, cy: number, text: string, rot = 0) => {
    const w = (text.length * 6.4 + 12) * px, h = 18 * px;
    return (
      <g transform={`rotate(${rot} ${cx} ${cy})`}>
        <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={h / 2} className={styles.selPill} />
        <text x={cx} y={cy} fontSize={fs} textAnchor="middle" dominantBaseline="central" className={styles.selPillText}>{text}</text>
      </g>
    );
  };
  return (
    <g className={styles.roomSel} pointerEvents="none" data-room-selected={r.id}>
      <rect x={x0} y={yT} width={x1 - x0} height={yB - yT} className={styles.roomSelBox} />
      {/* width, above the room */}
      <line x1={x0} x2={x1} y1={yT - off} y2={yT - off} className={styles.roomSelDim} />
      <line x1={x0} x2={x0} y1={yT - off - tick} y2={yT - off + tick} className={styles.roomSelDim} />
      <line x1={x1} x2={x1} y1={yT - off - tick} y2={yT - off + tick} className={styles.roomSelDim} />
      {pill((x0 + x1) / 2, yT - off, fmtFt(r.width_ft))}
      {/* length, left of the room */}
      <line x1={x0 - off} x2={x0 - off} y1={yT} y2={yB} className={styles.roomSelDim} />
      <line x1={x0 - off - tick} x2={x0 - off + tick} y1={yT} y2={yT} className={styles.roomSelDim} />
      <line x1={x0 - off - tick} x2={x0 - off + tick} y1={yB} y2={yB} className={styles.roomSelDim} />
      {pill(x0 - off, (yT + yB) / 2, fmtFt(r.length_ft), -90)}
    </g>
  );
}

// ------------------------------------------------------------------ small pieces
function Defs() {
  return (
    <defs>
      <pattern id="p-tile-s" width={1} height={1} patternUnits="userSpaceOnUse">
        <rect width={1} height={1} fill="#eef4f7" /><path d="M0 0H1M0 0V1" stroke="#d3dfe6" strokeWidth={0.03} />
      </pattern>
      <pattern id="p-tile-k" width={2} height={2} patternUnits="userSpaceOnUse">
        <rect width={2} height={2} fill="#f1f5ee" /><path d="M0 0H2M0 0V2" stroke="#d9e2d2" strokeWidth={0.035} />
      </pattern>
      <pattern id="p-marble" width={2} height={2} patternUnits="userSpaceOnUse">
        <rect width={2} height={2} fill="#f8f6f1" /><path d="M0 0H2M0 0V2" stroke="#ebe6dc" strokeWidth={0.035} />
      </pattern>
      <pattern id="p-wood" width={4} height={0.5} patternUnits="userSpaceOnUse">
        <rect width={4} height={0.5} fill="#fbf4e9" /><path d="M0 0H4M2.6 0V0.5" stroke="#efe2cd" strokeWidth={0.03} />
      </pattern>
      <pattern id="p-paving" width={1.5} height={0.75} patternUnits="userSpaceOnUse">
        <rect width={1.5} height={0.75} fill="#f2f0ec" /><path d="M0 0H1.5M0.75 0V0.75" stroke="#e1ddd5" strokeWidth={0.035} />
      </pattern>
      <pattern id="p-hatch" width={0.6} height={0.6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={0.6} height={0.6} fill="#f4f2ee" /><path d="M0 0V0.6" stroke="#b9b4aa" strokeWidth={0.05} />
      </pattern>
      <pattern id="p-ground" width={1.2} height={1.2} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={1.2} height={1.2} fill="#f3f5ee" /><circle cx={0.3} cy={0.3} r={0.05} fill="#d6dccb" />
      </pattern>
    </defs>
  );
}

function FurnShape({ s, X, Y }: { s: Shape; X: (v: number) => number; Y: (v: number) => number }) {
  const cls = s.k === "rect" || s.k === "circle" ? (s.fill === "soft" ? styles.fSoft : s.fill === "dark" ? styles.fDark
    : s.fill === "glass" ? styles.fGlass : s.fill === "green" ? styles.fGreen : styles.fWhite) : styles.fWhite;
  switch (s.k) {
    case "rect": {
      const [x0, y0, x1, y1] = s.r;
      return <rect x={X(x0)} y={Y(y1)} width={x1 - x0} height={y1 - y0} rx={s.rx} className={cls} />;
    }
    case "circle": return <circle cx={X(s.c[0])} cy={Y(s.c[1])} r={s.r} className={cls} />;
    case "ellipse": return <ellipse cx={X(s.c[0])} cy={Y(s.c[1])} rx={s.rx} ry={s.ry} className={styles.fWhite} />;
    default: return <line x1={X(s.a[0])} y1={Y(s.a[1])} x2={X(s.b[0])} y2={Y(s.b[1])} />;
  }
}

function WallGhost({ drag, rooms, X, Y }: { drag: Extract<Drag, { kind: "wall" }>; rooms: PlanRoom[];
  X: (v: number) => number; Y: (v: number) => number }) {
  const p = drag.piece;
  const sizes = wallMovePreview(rooms, p, drag.now);
  return (
    <g className={styles.wallGhost}>
      {p.axis === "x"
        ? <rect x={X(drag.now) - 0.3} y={Y(p.e)} width={0.6} height={p.e - p.s} />
        : <rect x={X(p.s)} y={Y(drag.now) - 0.3} width={p.e - p.s} height={0.6} />}
      {sizes.map(({ room, w, l }) => {
        const cx = X(room.x_ft + room.width_ft / 2), cy = Y(room.y_ft + room.length_ft / 2);
        return (
          <g key={room.id}>
            <rect x={cx - 3.4} y={cy + 1.2} width={6.8} height={1.4} rx={0.3} />
            <text x={cx} y={cy + 2.25} textAnchor="middle">{fmtFt(w)} × {fmtFt(l)}</text>
          </g>
        );
      })}
    </g>
  );
}

function WallGrip({ piece, X, Y }: { piece: WallPiece; X: (v: number) => number; Y: (v: number) => number }) {
  const mid = (piece.s + piece.e) / 2;
  const [cx, cy] = piece.axis === "x" ? [X(piece.line), Y(mid)] : [X(mid), Y(piece.line)];
  const rot = piece.axis === "x" ? 0 : 90;
  return (
    <g className={styles.wallGrip} transform={`translate(${cx} ${cy}) rotate(${rot})`} pointerEvents="none">
      <circle r={0.75} />
      <path d="M-1.9 0 L-1.1 -0.5 L-1.1 0.5 Z M1.9 0 L1.1 -0.5 L1.1 0.5 Z" />
    </g>
  );
}

function GhostOpening({ g, tool, X, Y, t }: { g: Ghost; tool: Tool; X: (v: number) => number; Y: (v: number) => number; t: number }) {
  const [x, y, w, h] = g.axis === "x" ? [X(g.line - t / 2 - 0.1), Y(g.at + g.width), t + 0.2, g.width] : [X(g.at), Y(g.line + t / 2 + 0.1), g.width, t + 0.2];
  const cx = x + w / 2, cy = y + h / 2;
  return (
    <g className={g.ok ? styles.ghostOk : styles.ghostBad} pointerEvents="none">
      <rect x={x} y={y} width={w} height={h} />
      <text x={cx} y={g.axis === "x" ? cy : cy - 1.1} dx={g.axis === "x" ? 1.4 : 0} textAnchor={g.axis === "x" ? "start" : "middle"}>
        {g.ok ? `${tool === "door" ? "Door" : "Window"} ${fmtFt(g.width)}` : g.why}
      </text>
    </g>
  );
}

function DimRow({ positions, axis, at, X, Y, ext }: { positions: number[]; axis: "x" | "y"; at: number;
  X: (v: number) => number; Y: (v: number) => number; ext?: [number, number] }) {
  const segs = dimTexts(positions);
  if (!segs.length) return null;
  const a = segs[0].a, b = segs[segs.length - 1].b;
  const ticks = [...segs.map((s) => s.a), b];
  const off = (row: 0 | 1) => (row === 0 ? -0.32 : 0.95);
  return (
    <g className={styles.dim}>
      {axis === "x"
        ? <line x1={X(a) - 0.5} x2={X(b) + 0.5} y1={at} y2={at} />
        : <line y1={Y(a) + 0.5} y2={Y(b) - 0.5} x1={at} x2={at} />}
      {ext && ticks.map((t, i) => axis === "x"
        ? <line key={`e${i}`} x1={X(t)} x2={X(t)} y1={ext[0]} y2={ext[1] + 0.4} className={styles.ext} />
        : <line key={`e${i}`} y1={Y(t)} y2={Y(t)} x1={ext[0]} x2={ext[1] - 0.4} className={styles.ext} />)}
      {ticks.map((t, i) => axis === "x"
        ? <line key={i} x1={X(t) - 0.28} x2={X(t) + 0.28} y1={at + 0.28} y2={at - 0.28} className={styles.tick} />
        : <line key={i} y1={Y(t) + 0.28} y2={Y(t) - 0.28} x1={at - 0.28} x2={at + 0.28} className={styles.tick} />)}
      {segs.map((s, i) => axis === "x"
        ? <text key={`t${i}`} x={X(s.mid)} y={at + off(s.row)} textAnchor="middle">{s.label}</text>
        : <text key={`t${i}`} x={at + off(s.row)} y={Y(s.mid)} textAnchor="middle"
          transform={`rotate(-90 ${at + off(s.row)} ${Y(s.mid)})`}>{s.label}</text>)}
    </g>
  );
}
