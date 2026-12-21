"use client";
// The drawing board (react-konva). Feet in, feet out: the parent keeps all state; this file
// only turns feet into pixels and mouse moves back into feet (snapped to 0.5 ft).

import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import { Arrow, Circle, Group, Label, Layer, Line, Rect, Stage, Tag as KTag, Text, Transformer } from "react-konva";

import { bbox, dist, fmt, outwardNormal, snap, snapPt, type Pt } from "@/lib/plot/geometry";
import { TAG_COLOUR, TAG_LABEL, type EditorState } from "@/lib/plot/site";
import {
  facingBySide, featureCorners, gapToPlot, plotCentre, readPoint, tidyAngle, type Feature, type FeatureKind,
} from "@/lib/plot/surroundings";
import { inputUnit, len, toFt as mToFt, toM, type Units } from "@/lib/plot/units";
import type { Selection } from "./PlotStep";
import { FeatureSymbol, PoleShape, TreeShape } from "./Symbols";
import { ACCENT, CANVAS_BG, FONT, GAP, GRID_MAJOR, GRID_MINOR, INK, MUTED, PAPER } from "./canvasLook";
import styles from "./canvas.module.css";

/** What a click on empty canvas does: pick things, add plot corners, or move the view. */
export type CanvasTool = "select" | "draw" | "pan";

export type PaletteItem = FeatureKind | "tree" | "electric_pole" | "noisy";

/** A typed value from the little box that opens when a measurement on the canvas is clicked. */
export type FieldEdit =
  | { target: "feature"; id: string; field: "gap" | "length" | "width"; value: number }
  | { target: "object"; id: string; field: "gap" | "size"; value: number };

type Box = Pick<Feature, "x_ft" | "y_ft" | "length_ft" | "width_ft" | "angle_deg">;

type Props = {
  state: EditorState;
  selection: Selection;
  fitKey: number;
  onSelect: (s: Selection) => void;
  onAddCorner: (p: Pt) => void;
  onClose: () => void;
  onMoveCorner: (i: number, p: Pt, done: boolean) => void;
  onInsertCorner: (side: number, p: Pt) => void;
  onMoveObject: (id: string, p: Pt, done: boolean) => void;
  onNorth: (deg: number, done: boolean) => void;
  onDropItem: (item: PaletteItem, p: Pt) => void;
  onMoveFeature: (id: string, centre: Pt, done: boolean) => void;
  onFeatureBox: (id: string, box: Box) => void;
  onField: (e: FieldEdit) => void;
  /** Phase 4: buildable outlines in feet (dashed setback line, light fill). */
  envelope?: Pt[][];
  /** How lengths are written on the drawing: feet, metres or both. */
  units: Units;
  /** One short line of help, shown over the bottom of the drawing. */
  hint?: string;
  /** Select (default), Draw (click adds a corner) or Pan (drag moves the view). */
  tool: CanvasTool;
  /** Layers that can be hidden from the settings menu. */
  show?: { envelope: boolean; dims: boolean; grid: boolean };
};

type View = { scale: number; ox: number; oy: number };
const PAD = 90;
const NORTH_R = 26;

export default function PlotCanvas(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const [width, setWidth] = useState(800);
  const [HEIGHT, setHeight] = useState(620);
  const [localFit, setLocalFit] = useState(0);
  const u = p.units;
  const [view, setView] = useState<View>({ scale: 7, ox: PAD, oy: HEIGHT - PAD });
  const [hover, setHover] = useState<Pt | null>(null);
  const [editing, setEditing] = useState<(Omit<FieldEdit, "value"> & { x: number; y: number; value: string }) | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; text: string } | null>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const panned = useRef(false);
  const tr = useRef<Konva.Transformer>(null);
  const featureNodes = useRef<Record<string, Konva.Group | null>>({});
  const { corners, closed, edges, objects, features } = p.state;
  const sel = p.selection;
  const selFeature = sel?.kind === "feature" ? features.find((f) => f.id === sel.id) ?? null : null;
  const selObject = sel?.kind === "object" ? objects.find((o) => o.id === sel.id) ?? null : null;
  const facing = useMemo(() => (closed ? facingBySide(features, corners) : []), [closed, features, corners]);

  // hold Space to pan with any tool; F fits everything in view
  const [spaceDown, setSpaceDown] = useState(false);
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.tagName === "BUTTON" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === "Space") { e.preventDefault(); setSpaceDown(true); }
      else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) setLocalFit((k) => k + 1);
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpaceDown(false); };
    const blur = () => setSpaceDown(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);
  const panMode = p.tool === "pan" || spaceDown;
  const show = p.show ?? { envelope: true, dims: true, grid: true };

  // follow the container's width
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      setWidth(Math.max(320, Math.floor(e.contentRect.width)));
      setHeight(Math.max(420, Math.floor(e.contentRect.height)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // fit the plot in view when asked (new shape, load, Fit button) or when the width changes
  useEffect(() => {
    const pts = corners.length >= 2
      ? [...corners, ...features.flatMap((f) => featureCorners(f)), ...objects.map((o) => ({ x: o.x_ft, y: o.y_ft }))]
      : [{ x: 0, y: 0 }, { x: 60, y: 80 }];
    const b = bbox(pts);
    const w = Math.max(b.maxX - b.minX, 10), h = Math.max(b.maxY - b.minY, 10);
    // keep clear of the floating pills: more room at the top and at the bottom (tool dock)
    const top = 100, bottom = 100, side = PAD;
    const scale = Math.min((width - 2 * side) / w, (HEIGHT - top - bottom) / h);
    setView({
      scale,
      ox: (width - w * scale) / 2 - b.minX * scale,
      oy: top + (HEIGHT - top - bottom + h * scale) / 2 + b.minY * scale,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.fitKey, localFit, width, HEIGHT]);

  const toPx = (q: Pt) => ({ x: view.ox + q.x * view.scale, y: view.oy - q.y * view.scale });
  const toFt = (x: number, y: number): Pt => ({ x: (x - view.ox) / view.scale, y: (view.oy - y) / view.scale });
  const pointerFt = () => {
    const pos = stage.current?.getPointerPosition();
    return pos ? snapPt(toFt(pos.x, pos.y)) : null;
  };
  const snapPx = (pos: { x: number; y: number }) => toPx(snapPt(toFt(pos.x, pos.y)));

  // the resize / turn handles sit on the selected surrounding
  useEffect(() => {
    const node = selFeature ? featureNodes.current[selFeature.id] : null;
    tr.current?.nodes(node ? [node] : []);
    tr.current?.getLayer()?.batchDraw();
  }, [selFeature?.id, selFeature, view]);

  function zoomAt(sx: number, sy: number, k: number) {
    setView((v) => {
      const scale = Math.min(80, Math.max(0.3, v.scale * k));
      const fx = (sx - v.ox) / v.scale, fy = (v.oy - sy) / v.scale;
      return { scale, ox: sx - fx * scale, oy: sy + fy * scale };
    });
  }
  function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const pos = stage.current?.getPointerPosition();
    if (pos) zoomAt(pos.x, pos.y, e.evt.deltaY < 0 ? 1.15 : 1 / 1.15);
  }
  function onMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
    const isBg = e.target === e.target.getStage() || e.target.name() === "bg";
    if (e.evt.button === 1) e.evt.preventDefault();                 // middle button always pans
    else if (!panMode && (!isBg || p.tool === "draw")) return;
    pan.current = { x: e.evt.clientX, y: e.evt.clientY, ox: view.ox, oy: view.oy, moved: false };
  }
  function onMouseMovePan(e: Konva.KonvaEventObject<MouseEvent>) {
    const g = pan.current;
    if (!g) return;
    const dx = e.evt.clientX - g.x, dy = e.evt.clientY - g.y;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    stage.current!.container().style.cursor = "grabbing";
    setView((v) => ({ ...v, ox: g.ox + dx, oy: g.oy + dy }));
  }
  function endPan() {
    if (pan.current?.moved) { panned.current = true; stage.current!.container().style.cursor = ""; }
    pan.current = null;
  }

  function openEditor(e: Omit<FieldEdit, "value">, at: { x: number; y: number }, value: number) {
    const shown = inputUnit(u) === "m" ? Math.round(toM(value) * 100) / 100 : Math.round(value * 10) / 10;
    setEditing({ ...e, x: at.x, y: at.y, value: String(shown) } as typeof editing);
  }
  function finishEditor(apply: boolean) {
    if (editing && apply) {
      const typed = Number(editing.value);
      const v = inputUnit(u) === "m" ? mToFt(typed) : typed;
      if (editing.value.trim() !== "" && Number.isFinite(v)) {
        const { x: _x, y: _y, value: _v, ...rest } = editing;
        p.onField({ ...rest, value: v } as FieldEdit);
      }
    }
    setEditing(null);
  }

  // grid lines every 5 ft (darker every 10 ft)
  const grid = useMemo(() => {
    const a = { x: (0 - view.ox) / view.scale, y: (view.oy - HEIGHT) / view.scale };
    const b = { x: (width - view.ox) / view.scale, y: view.oy / view.scale };
    // the finest step that is still at least 11 px apart; every 5th line is a little darker
    const step = [1, 2, 5, 10, 20, 50, 100, 200].find((s) => s * view.scale >= 11) ?? 500;
    const major = step * 5;
    const isMajor = (v: number) => Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const lines: { pts: number[]; major: boolean }[] = [];
    for (let x = Math.ceil(a.x / step) * step; x <= b.x; x += step)
      lines.push({ pts: [view.ox + x * view.scale, 0, view.ox + x * view.scale, HEIGHT], major: isMajor(x) });
    for (let y = Math.ceil(a.y / step) * step; y <= b.y; y += step)
      lines.push({ pts: [0, view.oy - y * view.scale, width, view.oy - y * view.scale], major: isMajor(y) });
    return lines;
  }, [view, width, HEIGHT]);

  const px = corners.map(toPx);
  const flat = px.flatMap((q) => [q.x, q.y]);

  function onStageClick(e: Konva.KonvaEventObject<MouseEvent>) {
    if (e.evt.button !== 0) return;
    if (panned.current) { panned.current = false; return; }
    const name = e.target.name();
    if (e.target !== e.target.getStage() && name !== "bg") return;
    if (p.tool === "draw") {
      const q = pointerFt();
      if (q) p.onAddCorner(q);
    } else if (p.tool === "select") {
      p.onSelect(null);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const item = e.dataTransfer.getData("application/x-naqsha") as PaletteItem;
    const r = box.current!.getBoundingClientRect();
    if (item) p.onDropItem(item, snapPt(toFt(e.clientX - r.left, e.clientY - r.top)));
  }

  const north = { x: width - 54, y: 108 };
  const rad = (p.state.north_deg * Math.PI) / 180;
  const tip = { x: north.x + NORTH_R * Math.sin(rad), y: north.y - NORTH_R * Math.cos(rad) };

  const last = px[px.length - 1];
  const hoverPx = hover ? toPx(hover) : null;

  return (
    <div
      ref={box}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDrop={onDrop}
      style={{ width: "100%", height: "100%", cursor: panMode ? "grab" : p.tool === "draw" ? "crosshair" : "default", position: "relative" }}
      data-testid="plot-canvas"
    >
      <Stage
        ref={stage}
        width={width}
        height={HEIGHT}
        onClick={onStageClick}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={(e) => { onMouseMovePan(e); setHover(p.tool === "draw" && !panMode ? pointerFt() : null); }}
        onMouseUp={endPan}
        onMouseLeave={() => { endPan(); setHover(null); }}
      >
        <Layer listening={true}>
          <Rect name="bg" x={0} y={0} width={width} height={HEIGHT} fill={CANVAS_BG} />
          {show.grid && grid.map((g, i) => (
            <Line key={i} name="bg" points={g.pts} stroke={g.major ? GRID_MAJOR : GRID_MINOR} strokeWidth={1} />
          ))}
        </Layer>

        <Layer listening={!panMode}>
          {/* surroundings: real-size plan symbols; drag to move, handles to resize and turn */}
          {features.map((f) => {
            const c = toPx({ x: f.x_ft, y: f.y_ft });
            const sel = selFeature?.id === f.id;
            return (
              <Group
                key={f.id}
                ref={(n) => { featureNodes.current[f.id] = n; }}
                x={c.x}
                y={c.y}
                rotation={-f.angle_deg}
                draggable
                dragBoundFunc={snapPx}
                onMouseDown={(ev) => { ev.cancelBubble = true; }}
                onClick={(ev) => { ev.cancelBubble = true; p.onSelect({ kind: "feature", id: f.id }); }}
                onTap={(ev) => { ev.cancelBubble = true; p.onSelect({ kind: "feature", id: f.id }); }}
                onDragStart={() => p.onSelect({ kind: "feature", id: f.id })}
                onDragMove={(ev) => p.onMoveFeature(f.id, snapPt(toFt(ev.target.x(), ev.target.y())), false)}
                onDragEnd={(ev) => p.onMoveFeature(f.id, snapPt(toFt(ev.target.x(), ev.target.y())), true)}
                onTransform={(ev) => {
                  const n = ev.target;
                  const pos = stage.current?.getPointerPosition();
                  if (pos) setGhost({
                    x: pos.x + 14, y: pos.y + 10,
                    text: `${len(snap(f.length_ft * Math.abs(n.scaleX())), u)} × ${len(snap(f.width_ft * Math.abs(n.scaleY())), u)} · ${fmt(tidyAngle(-n.rotation()), 0)}°`,
                  });
                }}
                onTransformEnd={(ev) => {
                  const n = ev.target;
                  const sx = Math.abs(n.scaleX()), sy = Math.abs(n.scaleY());
                  n.scaleX(1); n.scaleY(1);
                  const q = toFt(n.x(), n.y());
                  setGhost(null);
                  p.onFeatureBox(f.id, {
                    x_ft: Math.round(q.x * 100) / 100, y_ft: Math.round(q.y * 100) / 100,
                    length_ft: Math.max(1, snap(f.length_ft * sx)), width_ft: Math.max(1, snap(f.width_ft * sy)),
                    angle_deg: tidyAngle(-n.rotation()),
                  });
                }}
                onMouseEnter={(ev) => { ev.target.getStage()!.container().style.cursor = "move"; }}
                onMouseLeave={(ev) => { ev.target.getStage()!.container().style.cursor = "default"; }}
              >
                <FeatureSymbol f={f} L={f.length_ft * view.scale} W={f.width_ft * view.scale} selected={sel} scale={view.scale} units={u} />
              </Group>
            );
          })}

          {closed && corners.length >= 3 && (
            <Line points={flat} closed fill={PAPER} stroke={INK} strokeWidth={1} listening={false}
              shadowColor="rgba(20,22,30,0.10)" shadowBlur={18} shadowOffsetY={4} />
          )}

          {/* Phase 4: buildable area inside the setbacks, dashed */}
          {closed && show.envelope && (p.envelope ?? []).map((ring, k) => (
            <Line key={`env${k}`} points={ring.flatMap((q) => { const v = toPx(q); return [v.x, v.y]; })} closed
              fill="rgba(43,102,224,0.05)" stroke={ACCENT} strokeWidth={1.2} dash={[7, 5]} opacity={0.85} listening={false} />
          ))}

          {/* sides: coloured by tag, wide invisible hit area, label outside */}
          {closed && corners.map((c, i) => {
            const a = px[i], b = px[(i + 1) % px.length];
            const e = edges[i];
            const sel = p.selection?.kind === "side" && p.selection.index === i;
            const covered = !!facing[i];
            const n0 = outwardNormal(corners, i);
            const n = covered ? { x: -n0.x, y: -n0.y } : n0;
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const lenFt = dist(c, corners[(i + 1) % corners.length]);
            const colour = e && e.tag !== "open" ? TAG_COLOUR[e.tag] : INK;
            const tagText = covered ? (e?.noisy ? "noisy" : "") : e && (e.tag !== "open" || e.noisy)
              ? `${e.tag === "open" ? "" : TAG_LABEL[e.tag].replace(" (drain)", "")}${e.tag === "road" ? ` ${len(e.road_width_ft ?? 30, u, 0)}` : ""}${e.noisy ? `${e.tag === "open" ? "" : " · "}noisy` : ""}`
              : "";
            // Labels sit outside the side. On upright sides they line up beside it, on flat
            // sides above or below it, so they never sit on top of each other.
            const upright = Math.abs(n.x) > 0.7;
            const L = 150;
            const at = { x: mid.x + n.x * 10, y: mid.y - n.y * 10 };
            const lab = (line: number) => upright
              ? { x: n.x > 0 ? at.x : at.x - L, y: at.y - 8 + line * 16, align: n.x > 0 ? "left" : "right" }
              : { x: at.x - L / 2, y: (n.y > 0 ? at.y - 16 - line * 16 : at.y + 2 + line * 16), align: "center" };
            const l0 = lab(0), l1 = lab(1);
            return (
              <Group key={`s${i}`}>
                <Line
                  points={[a.x, a.y, b.x, b.y]}
                  stroke={sel ? ACCENT : colour}
                  strokeWidth={sel ? 4.5 : e && e.tag !== "open" ? 4 : 2.5}
                  lineCap="round"
                  hitStrokeWidth={16}
                  onClick={(ev) => { ev.cancelBubble = true; p.onSelect({ kind: "side", index: i }); }}
                  onDblClick={(ev) => {
                    ev.cancelBubble = true;
                    const q = pointerFt();
                    if (q) p.onInsertCorner(i, q);
                  }}
                  onMouseEnter={(ev) => { ev.target.getStage()!.container().style.cursor = "pointer"; }}
                  onMouseLeave={(ev) => { ev.target.getStage()!.container().style.cursor = "default"; }}
                />
                {covered ? (() => {
                  // something stands outside this side: write its length just inside, along the side
                  let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
                  if (ang > 90) ang -= 180;
                  if (ang <= -90) ang += 180;
                  const inPt = { x: mid.x + n.x * 11, y: mid.y - n.y * 11 };
                  return (
                    <Text fontFamily={FONT} x={inPt.x} y={inPt.y} offsetX={60} offsetY={6} width={120} align="center" rotation={ang}
                      text={`${i + 1}  ·  ${len(lenFt, u)}`} fontSize={11} fill={sel ? ACCENT : MUTED} listening={false} />
                  );
                })() : (
                  <Text fontFamily={FONT} x={l0.x} y={l0.y} width={L} align={l0.align} text={`${i + 1}  ·  ${len(lenFt, u)}`}
                    fontSize={11.5} fontStyle="500" fill={sel ? ACCENT : MUTED} listening={false} />
                )}
                {tagText && (
                  <Text fontFamily={FONT} x={l1.x} y={l1.y} width={L} align={l1.align} fontSize={10.5} fontStyle="600"
                    fill={e!.tag === "open" || covered ? GAP : colour} listening={false} text={tagText.toUpperCase()} letterSpacing={0.6} />
                )}
              </Group>
            );
          })}

          {/* while drawing: the open outline and a preview line to the mouse */}
          {!closed && px.length > 0 && (
            <>
              <Line points={flat} stroke={INK} strokeWidth={3} lineCap="round" lineJoin="round" listening={false} />
              {px.slice(1).map((q, k) => (
                <LenTag key={`lt${k}`} a={px[k]} b={q} text={len(dist(corners[k], corners[k + 1]), u)} />
              ))}
              {hoverPx && last && !panMode && (
                <>
                  <Line points={[last.x, last.y, hoverPx.x, hoverPx.y]} stroke={ACCENT} strokeWidth={2} dash={[6, 5]} lineCap="round" listening={false} />
                  {dist(corners[corners.length - 1], hover!) > 0 && (
                    <LenTag a={last} b={hoverPx} text={len(dist(corners[corners.length - 1], hover!), u)} live />
                  )}
                </>
              )}
            </>
          )}

          {/* draw mode: where the next corner goes */}
          {hoverPx && !panMode && (
            <Circle x={hoverPx.x} y={hoverPx.y} radius={4} fill={ACCENT} opacity={0.9} listening={false} />
          )}

          {/* corners */}
          {px.map((q, i) => {
            const sel = p.selection?.kind === "corner" && p.selection.index === i;
            const canClose = !closed && i === 0 && corners.length >= 3;
            return (
              <Circle
                key={`c${i}`}
                x={q.x}
                y={q.y}
                radius={canClose ? 9 : sel ? 7 : 5.5}
                fill={sel ? ACCENT : canClose ? "#e3ecfc" : "#fff"}
                stroke={canClose || sel ? ACCENT : INK}
                strokeWidth={canClose ? 2.5 : 1.8}
                shadowColor="rgba(20,22,30,0.25)" shadowBlur={3} shadowOffsetY={1}
                hitStrokeWidth={10}
                onMouseEnter={(ev) => { if (closed) ev.target.getStage()!.container().style.cursor = "move"; }}
                onMouseLeave={(ev) => { ev.target.getStage()!.container().style.cursor = ""; }}
                draggable={closed}
                dragBoundFunc={snapPx}
                onClick={(ev) => {
                  ev.cancelBubble = true;
                  if (canClose) p.onClose();
                  else if (closed) p.onSelect({ kind: "corner", index: i });
                }}
                onDragMove={(ev) => p.onMoveCorner(i, snapPt(toFt(ev.target.x(), ev.target.y())), false)}
                onDragEnd={(ev) => p.onMoveCorner(i, snapPt(toFt(ev.target.x(), ev.target.y())), true)}
              />
            );
          })}

          {/* trees and electric poles: plan symbols */}
          {objects.map((o) => {
            const q = toPx({ x: o.x_ft, y: o.y_ft });
            const sel = selObject?.id === o.id;
            const removed = o.action === "remove";
            const r = Math.max(8, ((o.size_ft ?? 15) * view.scale) / 2);
            return (
              <Group
                key={o.id}
                x={q.x}
                y={q.y}
                draggable
                dragBoundFunc={snapPx}
                opacity={removed ? 0.55 : 1}
                onMouseDown={(ev) => { ev.cancelBubble = true; }}
                onClick={(ev) => { ev.cancelBubble = true; p.onSelect({ kind: "object", id: o.id }); }}
                onDragStart={() => p.onSelect({ kind: "object", id: o.id })}
                onDragMove={(ev) => p.onMoveObject(o.id, snapPt(toFt(ev.target.x(), ev.target.y())), false)}
                onDragEnd={(ev) => p.onMoveObject(o.id, snapPt(toFt(ev.target.x(), ev.target.y())), true)}
              >
                {o.kind === "tree"
                  ? <TreeShape r={r} stroke={sel ? ACCENT : "#2f6b3a"} strokeWidth={sel ? 2.5 : 1.4} />
                  : <PoleShape selected={sel} />}
                {removed && <Line points={[-9, -9, 9, 9, 0, 0, 9, -9, -9, 9]} stroke={GAP} strokeWidth={2} />}
                {(sel || removed) && (
                  <Text fontFamily={FONT} x={-50} y={(o.kind === "tree" ? r : 8) + 3} width={100} align="center" fontSize={11} fill={INK}
                    text={`${o.kind === "tree" ? "Tree" : "Pole"}${removed ? " (remove)" : ""}`} listening={false} />
                )}
              </Group>
            );
          })}

          {/* measurements: clear distance from the plot wall to every surrounding */}
          {closed && show.dims && corners.length >= 3 && features.map((f) => {
            const g = gapToPlot(featureCorners(f), corners);
            if (!g) return null;
            const sel = selFeature?.id === f.id;
            if (g.state === "overlap" || g.state === "inside") {
              const c = toPx({ x: f.x_ft, y: f.y_ft });
              return <Tagged key={`g${f.id}`} x={c.x} y={c.y - 26} text="Overlaps the plot" colour="#d92d20" strong />;
            }
            if (g.gap < 0.05) {
              if (!sel) return null;
              const at = toPx(g.from);
              return (
                <Tagged key={`g${f.id}`} x={at.x} y={at.y} text={`${len(0, u, 0)} · on the wall`} colour={GAP} strong
                  onClick={() => openEditor({ target: "feature", id: f.id, field: "gap" }, at, 0)} />
              );
            }
            return (
              <Dim key={`g${f.id}`} a={toPx(g.from)} b={toPx(g.to)} text={len(g.gap, u)} strong={sel}
                onClick={(at) => openEditor({ target: "feature", id: f.id, field: "gap" }, at, g.gap)} />
            );
          })}

          {/* the selected surrounding: its length and width, outside its edges */}
          {selFeature && (() => {
            const k = featureCorners(selFeature);
            const c = { x: selFeature.x_ft, y: selFeature.y_ft };
            const pc = closed && corners.length >= 3 ? plotCentre(corners) : c;
            // put the length on the long edge away from the plot
            const e1 = [k[0], k[1]], e2 = [k[3], k[2]];
            const far = (e: Pt[]) => dist({ x: (e[0].x + e[1].x) / 2, y: (e[0].y + e[1].y) / 2 }, pc);
            const lenEdge = far(e1) >= far(e2) ? e1 : e2;
            const widEdge = [k[1], k[2]];
            const off = (e: Pt[], d: number) => {
              const m = { x: (e[0].x + e[1].x) / 2, y: (e[0].y + e[1].y) / 2 };
              const v = { x: m.x - c.x, y: m.y - c.y };
              const l = Math.hypot(v.x, v.y) || 1;
              const s2 = d / view.scale;
              return e.map((q) => toPx({ x: q.x + (v.x / l) * s2, y: q.y + (v.y / l) * s2 }));
            };
            const L = off(lenEdge, 26), W = off(widEdge, 26);
            return (
              <>
                <Dim a={L[0]} b={L[1]} text={`L ${len(selFeature.length_ft, u)}`} strong colour={ACCENT}
                  onClick={(at) => openEditor({ target: "feature", id: selFeature.id, field: "length" }, at, selFeature.length_ft)} />
                <Dim a={W[0]} b={W[1]} text={`W ${len(selFeature.width_ft, u)}`} strong colour={ACCENT}
                  onClick={(at) => openEditor({ target: "feature", id: selFeature.id, field: "width" }, at, selFeature.width_ft)} />
              </>
            );
          })()}

          {/* the selected tree or pole: distance to the nearest wall */}
          {selObject && closed && (() => {
            const g = readPoint({ x: selObject.x_ft, y: selObject.y_ft }, corners);
            if (!g || g.gap < 0.05) return null;
            return (
              <Dim a={toPx(g.from)} b={toPx(g.to)} text={`${len(g.gap, u)}${g.state === "inside" ? " inside" : ""}`} strong
                onClick={(at) => openEditor({ target: "object", id: selObject.id, field: "gap" }, at, g.gap)} />
            );
          })()}

          {/* resize / turn handles, on top of everything */}
          <Transformer
            ref={tr}
            rotateEnabled
            rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
            rotationSnapTolerance={6}
            keepRatio={false}
            ignoreStroke
            flipEnabled={false}
            enabledAnchors={["top-left", "top-center", "top-right", "middle-right", "middle-left", "bottom-left", "bottom-center", "bottom-right"]}
            anchorSize={9}
            anchorStroke={ACCENT}
            anchorCornerRadius={3}
            anchorFill="#ffffff"
            borderStroke={ACCENT}
            borderDash={[4, 3]}
            rotateAnchorOffset={22}
            boundBoxFunc={(oldBox, newBox) => (newBox.width < 4 || newBox.height < 4 ? oldBox : newBox)}
          />

          {/* north arrow: drag the red tip to turn it */}
          <Group>
            <Circle x={north.x} y={north.y} radius={NORTH_R + 8} fill="rgba(255,255,255,0.96)" stroke="#e2e2e4"
              shadowColor="rgba(16,24,40,0.10)" shadowBlur={10} shadowOffsetY={2} />
            <Arrow points={[north.x - (tip.x - north.x) * 0.6, north.y - (tip.y - north.y) * 0.6, tip.x, tip.y]}
              stroke={INK} fill={INK} strokeWidth={1.6} pointerLength={8} pointerWidth={9} listening={false} />
            <Text fontFamily={FONT} x={north.x + (tip.x - north.x) * 1.45 - 6} y={north.y + (tip.y - north.y) * 1.45 - 7}
              text="N" fontSize={12} fontStyle="700" fill={ACCENT} width={12} align="center" listening={false} />
            <Circle
              x={tip.x}
              y={tip.y}
              radius={6}
              fill={ACCENT}
              stroke="#fff"
              strokeWidth={2}
              draggable
              dragBoundFunc={(pos) => {
                const a = Math.atan2(pos.x - north.x, -(pos.y - north.y));
                return { x: north.x + NORTH_R * Math.sin(a), y: north.y - NORTH_R * Math.cos(a) };
              }}
              onDragMove={(ev) => p.onNorth(angleFrom(north, ev.target.x(), ev.target.y()), false)}
              onDragEnd={(ev) => p.onNorth(angleFrom(north, ev.target.x(), ev.target.y()), true)}
              onMouseEnter={(ev) => { ev.target.getStage()!.container().style.cursor = "grab"; }}
              onMouseLeave={(ev) => { ev.target.getStage()!.container().style.cursor = "default"; }}
            />
          </Group>
        </Layer>
      </Stage>

      {/* bottom-right: zoom in / out and recentre; bottom-left: scale; above the tool bar: help */}
      <div className={styles.zoomCol}>
        <div className={styles.zoom} role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom in" title="Zoom in (or mouse wheel)" onClick={() => zoomAt(width / 2, HEIGHT / 2, 1.25)}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
          <button type="button" aria-label="Zoom out" title="Zoom out (or mouse wheel)" onClick={() => zoomAt(width / 2, HEIGHT / 2, 0.8)}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden><path d="M5 12h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
        </div>
        <button type="button" className={styles.recentre} aria-label="Fit everything in view" title="Fit everything in view (F)"
          onClick={() => setLocalFit((k) => k + 1)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
            <circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
          </svg>
        </button>
      </div>
      {p.hint && <div className={styles.canvasHint}>{p.hint}</div>}
      <ScaleBar scale={view.scale} units={u} />
      <span className={styles.zoomPct} aria-hidden>{Math.round((view.scale / 7) * 100)}%</span>

      {ghost && (
        <div style={{ position: "absolute", left: ghost.x, top: ghost.y, pointerEvents: "none", background: INK, color: "#fff", fontSize: 12, padding: "4px 8px", borderRadius: 6, boxShadow: "0 4px 12px rgba(0,0,0,.15)", whiteSpace: "nowrap" }}>
          {ghost.text}
        </div>
      )}

      {editing && (
        <form
          style={{ position: "absolute", left: Math.min(width - 150, Math.max(4, editing.x - 60)), top: Math.max(4, editing.y - 18), display: "flex", gap: 4, background: "#fff", border: `1.5px solid ${ACCENT}`, borderRadius: 9, padding: 4, boxShadow: "0 8px 24px rgba(16,24,40,.16)" }}
          onSubmit={(e) => { e.preventDefault(); finishEditor(true); }}
        >
          <input
            autoFocus
            type="number"
            step={0.5}
            min={0}
            aria-label={`${editing.field === "gap" ? "Distance from the plot wall" : editing.field === "length" ? "Length" : editing.field === "width" ? "Width" : "Size"}, ${inputUnit(u)}`}
            value={editing.value}
            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finishEditor(false); } }}
            onBlur={() => finishEditor(true)}
            onFocus={(e) => e.target.select()}
            style={{ width: 74, height: 28, fontSize: 14, border: "1px solid #e2e2e4", borderRadius: 6, padding: "0 6px", outline: "none" }}
          />
          <span style={{ alignSelf: "center", fontSize: 12, color: MUTED, paddingRight: 4 }}>{inputUnit(u)} ↵</span>
        </form>
      )}
    </div>
  );
}

/** An architect's dimension: a thin line with slashes at both ends and the value in a box.
 *  Click the value to type a new one. */
function Dim({ a, b, text, strong, colour = GAP, onClick }: {
  a: { x: number; y: number }; b: { x: number; y: number }; text: string; strong?: boolean; colour?: string;
  onClick?: (at: { x: number; y: number }) => void;
}) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const u = { x: dx / l, y: dy / l };
  const t = 5;                                   // 45° slash
  const slash = (q: { x: number; y: number }) =>
    [q.x - (u.x - u.y) * t, q.y - (u.y + u.x) * t, q.x + (u.x - u.y) * t, q.y + (u.y + u.x) * t];
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return (
    <Group opacity={strong ? 1 : 0.85}>
      <Line points={[a.x, a.y, b.x, b.y]} stroke={colour} strokeWidth={strong ? 1.4 : 1} dash={strong ? undefined : [4, 3]} listening={false} />
      <Line points={slash(a)} stroke={colour} strokeWidth={1.6} listening={false} />
      <Line points={slash(b)} stroke={colour} strokeWidth={1.6} listening={false} />
      <Tagged x={m.x} y={m.y} text={text} colour={colour} strong={strong} onClick={onClick ? () => onClick(m) : undefined} />
    </Group>
  );
}

function Tagged({ x, y, text, colour, strong, onClick }: {
  x: number; y: number; text: string; colour: string; strong?: boolean; onClick?: () => void;
}) {
  const w = text.length * 6.6 + 12;
  return (
    <Label
      x={x - w / 2}
      y={y - 10}
      onMouseDown={(ev) => { ev.cancelBubble = true; }}
      onClick={(ev) => { ev.cancelBubble = true; onClick?.(); }}
      onMouseEnter={(ev) => { if (onClick) ev.target.getStage()!.container().style.cursor = "text"; }}
      onMouseLeave={(ev) => { ev.target.getStage()!.container().style.cursor = "default"; }}
    >
      <KTag fill="#ffffff" stroke={colour} strokeWidth={strong ? 1.2 : 0.8} cornerRadius={10}
        shadowColor="rgba(16,24,40,0.12)" shadowBlur={6} shadowOffsetY={1} />
      <Text fontFamily={FONT} text={text} width={w} align="center" padding={5} fontSize={11.5} fontStyle={strong ? "600" : "normal"} fill={colour} />
    </Label>
  );
}

/** Degrees clockwise from up, snapped to 5. */
function angleFrom(c: { x: number; y: number }, x: number, y: number) {
  const deg = (Math.atan2(x - c.x, -(y - c.y)) * 180) / Math.PI;
  return ((Math.round(deg / 5) * 5) % 360 + 360) % 360;
}

/** A drawn scale: one bar in feet and, when metres are shown, one in metres, each a round length. */
function ScaleBar({ scale, units }: { scale: number; units: Units }) {
  const nice = (pxPerUnit: number) => {
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    return steps.find((v) => v * pxPerUnit >= 70) ?? 1000;
  };
  const ftLen = nice(scale);
  const mLen = nice(scale / M_PER_FT);
  return (
    <div className={styles.scale} aria-label="Drawing scale">
      {units !== "m" && (
        <div className={styles.scaleRow}>
          <span className={styles.scaleBar} style={{ width: ftLen * scale }} />
          <span>{ftLen} ft</span>
        </div>
      )}
      {units !== "ft" && (
        <div className={styles.scaleRow}>
          <span className={styles.scaleBar} style={{ width: (mLen * scale) / M_PER_FT }} />
          <span>{mLen} m</span>
        </div>
      )}
    </div>
  );
}
const M_PER_FT = 0.3048;

/** A live length written along a line, in a small white pill that turns with the line. */
function LenTag({ a, b, text, live }: { a: { x: number; y: number }; b: { x: number; y: number }; text: string; live?: boolean }) {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 28) return null;
  let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang <= -90) ang += 180;
  const r = (ang * Math.PI) / 180;
  // sit just off the line, on its upper / left side
  const m = { x: (a.x + b.x) / 2 + Math.sin(r) * 14, y: (a.y + b.y) / 2 - Math.cos(r) * 14 };
  const w = text.length * 6.4 + 14;
  return (
    <Label x={m.x} y={m.y} rotation={ang} offsetX={w / 2} offsetY={10} listening={false}>
      <KTag fill={live ? ACCENT : "#ffffff"} cornerRadius={10} stroke={live ? ACCENT : "#e2e2e4"} strokeWidth={0.8}
        shadowColor="rgba(16,24,40,0.14)" shadowBlur={6} shadowOffsetY={1} />
      <Text text={text} width={w} align="center" padding={5} fontSize={11.5} fontStyle="600" fontFamily={FONT}
        fill={live ? "#ffffff" : INK} />
    </Label>
  );
}
