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
import type { Selection } from "./PlotStep";
import { FeatureSymbol, PoleShape, TreeShape } from "./Symbols";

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
};

type View = { scale: number; ox: number; oy: number };
const INITIAL_HEIGHT = 620;
const PAD = 80;
const NORTH_R = 34;

export default function PlotCanvas(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const [{ width, height }, setSize] = useState({ width: 800, height: INITIAL_HEIGHT });
  const [view, setView] = useState<View>({ scale: 7, ox: PAD, oy: INITIAL_HEIGHT - PAD });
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

  // follow the container in normal and full-screen view
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.floor(e.contentRect.width), h = Math.floor(e.contentRect.height);
      if (w && h) setSize((s) => s.width === w && s.height === h ? s : { width: w, height: h });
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
    const pad = Math.min(PAD, width / 4, height / 4);
    const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h);
    setView({
      scale,
      ox: (width - w * scale) / 2 - b.minX * scale,
      oy: (height + h * scale) / 2 + b.minY * scale,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.fitKey, width, height]);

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
    if (!isBg || (!closed && e.evt.button === 0)) return;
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
    if (pan.current?.moved) { panned.current = true; stage.current!.container().style.cursor = "default"; }
    pan.current = null;
  }

  function openEditor(e: Omit<FieldEdit, "value">, at: { x: number; y: number }, value: number) {
    setEditing({ ...e, x: at.x, y: at.y, value: String(Math.round(value * 10) / 10) } as typeof editing);
  }
  function finishEditor(apply: boolean) {
    if (editing && apply) {
      const v = Number(editing.value);
      if (Number.isFinite(v)) {
        const { x: _x, y: _y, value: _v, ...rest } = editing;
        p.onField({ ...rest, value: v } as FieldEdit);
      }
    }
    setEditing(null);
  }

  // grid lines every 5 ft (darker every 10 ft)
  const grid = useMemo(() => {
    const a = { x: (0 - view.ox) / view.scale, y: (view.oy - height) / view.scale };
    const b = { x: (width - view.ox) / view.scale, y: view.oy / view.scale };
    const step = view.scale < 3 ? 10 : 5;
    const lines: { pts: number[]; major: boolean }[] = [];
    for (let x = Math.ceil(a.x / step) * step; x <= b.x; x += step)
      lines.push({ pts: [view.ox + x * view.scale, 0, view.ox + x * view.scale, height], major: x % 10 === 0 });
    for (let y = Math.ceil(a.y / step) * step; y <= b.y; y += step)
      lines.push({ pts: [0, view.oy - y * view.scale, width, view.oy - y * view.scale], major: y % 10 === 0 });
    return lines;
  }, [view, width, height]);

  const px = corners.map(toPx);
  const flat = px.flatMap((q) => [q.x, q.y]);

  function onStageClick(e: Konva.KonvaEventObject<MouseEvent>) {
    if (e.evt.button !== 0) return;
    if (panned.current) { panned.current = false; return; }
    const name = e.target.name();
    if (e.target !== e.target.getStage() && name !== "bg") return;
    if (!closed) {
      const q = pointerFt();
      if (q) p.onAddCorner(q);
    } else {
      p.onSelect(null);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const item = e.dataTransfer.getData("application/x-naqsha") as PaletteItem;
    const r = box.current!.getBoundingClientRect();
    if (item) p.onDropItem(item, snapPt(toFt(e.clientX - r.left, e.clientY - r.top)));
  }

  const north = { x: width - 56, y: 56 };
  const rad = (p.state.north_deg * Math.PI) / 180;
  const tip = { x: north.x + NORTH_R * Math.sin(rad), y: north.y - NORTH_R * Math.cos(rad) };

  const last = px[px.length - 1];
  const hoverPx = hover ? toPx(hover) : null;

  return (
    <div
      ref={box}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDrop={onDrop}
      style={{ width: "100%", height: "100%", cursor: closed ? "default" : "crosshair", position: "relative" }}
      data-testid="plot-canvas"
    >
      <Stage
        ref={stage}
        width={width}
        height={height}
        onClick={onStageClick}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={(e) => { onMouseMovePan(e); setHover(closed ? null : pointerFt()); }}
        onMouseUp={endPan}
        onMouseLeave={() => { endPan(); setHover(null); }}
      >
        <Layer listening={true}>
          <Rect name="bg" x={0} y={0} width={width} height={height} fill="#fbfaf8" />
          {grid.map((g, i) => (
            <Line key={i} name="bg" points={g.pts} stroke={g.major ? "#e2dfd9" : "#efede9"} strokeWidth={1} />
          ))}
        </Layer>

        <Layer>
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
                    text: `${fmt(snap(f.length_ft * Math.abs(n.scaleX())))} × ${fmt(snap(f.width_ft * Math.abs(n.scaleY())))} ft · ${fmt(tidyAngle(-n.rotation()), 0)}°`,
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
                <FeatureSymbol f={f} L={f.length_ft * view.scale} W={f.width_ft * view.scale} selected={sel} scale={view.scale} />
              </Group>
            );
          })}

          {closed && corners.length >= 3 && (
            <Line points={flat} closed fill="rgba(200,55,30,0.06)" stroke="#16181b" strokeWidth={1} listening={false} />
          )}

          {/* Phase 4: buildable area inside the setbacks, dashed */}
          {closed && (p.envelope ?? []).map((ring, k) => (
            <Line key={`env${k}`} points={ring.flatMap((q) => { const v = toPx(q); return [v.x, v.y]; })} closed
              fill="rgba(29,111,192,0.08)" stroke="#1d6fc0" strokeWidth={1.5} dash={[8, 5]} listening={false} />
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
            const colour = e ? TAG_COLOUR[e.tag] : "#16181b";
            const tagText = covered ? (e?.noisy ? "noisy" : "") : e && (e.tag !== "open" || e.noisy)
              ? `${e.tag === "open" ? "" : TAG_LABEL[e.tag].replace(" (drain)", "")}${e.tag === "road" ? ` ${e.road_width_ft ?? ""} ft` : ""}${e.noisy ? `${e.tag === "open" ? "" : " · "}noisy` : ""}`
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
                  stroke={sel ? "#c8371e" : colour}
                  strokeWidth={sel ? 5 : e && e.tag !== "open" ? 4 : 2}
                  dash={e && e.tag === "open" ? [6, 4] : undefined}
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
                    <Text x={inPt.x} y={inPt.y} offsetX={60} offsetY={6} width={120} align="center" rotation={ang}
                      text={`${i + 1}: ${fmt(lenFt)} ft`} fontSize={11} fill="#575b62" listening={false} />
                  );
                })() : (
                  <Text x={l0.x} y={l0.y} width={L} align={l0.align} text={`${i + 1}: ${fmt(lenFt)} ft`}
                    fontSize={12} fill="#575b62" listening={false} />
                )}
                {tagText && (
                  <Text x={l1.x} y={l1.y} width={L} align={l1.align} fontSize={13} fontStyle="bold"
                    fill={e!.tag === "open" || covered ? "#c8371e" : colour} listening={false} text={tagText} />
                )}
              </Group>
            );
          })}

          {/* while drawing: the open outline and a preview line to the mouse */}
          {!closed && px.length > 0 && (
            <>
              <Line points={flat} stroke="#16181b" strokeWidth={2} listening={false} />
              {hoverPx && last && (
                <>
                  <Line points={[last.x, last.y, hoverPx.x, hoverPx.y]} stroke="#c8371e" dash={[5, 4]} listening={false} />
                  <Text x={hoverPx.x + 10} y={hoverPx.y - 18} fontSize={12} fill="#c8371e" listening={false}
                    text={`${fmt(dist(corners[corners.length - 1], hover!))} ft`} />
                </>
              )}
            </>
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
                radius={canClose ? 9 : 6}
                fill={sel ? "#c8371e" : canClose ? "#ffd9cf" : "#fff"}
                stroke={canClose ? "#c8371e" : "#16181b"}
                strokeWidth={2}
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
                  ? <TreeShape r={r} stroke={sel ? "#c8371e" : "#2f6b3a"} strokeWidth={sel ? 2.5 : 1.4} />
                  : <PoleShape selected={sel} />}
                {removed && <Line points={[-9, -9, 9, 9, 0, 0, 9, -9, -9, 9]} stroke="#c8371e" strokeWidth={2} />}
                {(sel || removed) && (
                  <Text x={-50} y={(o.kind === "tree" ? r : 8) + 3} width={100} align="center" fontSize={11} fill="#16181b"
                    text={`${o.kind === "tree" ? "Tree" : "Pole"}${removed ? " (remove)" : ""}`} listening={false} />
                )}
              </Group>
            );
          })}

          {/* measurements: clear distance from the plot wall to every surrounding */}
          {closed && corners.length >= 3 && features.map((f) => {
            const g = gapToPlot(featureCorners(f), corners);
            if (!g) return null;
            const sel = selFeature?.id === f.id;
            if (g.state === "overlap" || g.state === "inside") {
              const c = toPx({ x: f.x_ft, y: f.y_ft });
              return <Tagged key={`g${f.id}`} x={c.x} y={c.y - 26} text="Overlaps the plot" colour="#b3261e" strong />;
            }
            if (g.gap < 0.05) {
              if (!sel) return null;
              const at = toPx(g.from);
              return (
                <Tagged key={`g${f.id}`} x={at.x} y={at.y} text="0 ft · on the wall" colour="#c8371e" strong
                  onClick={() => openEditor({ target: "feature", id: f.id, field: "gap" }, at, 0)} />
              );
            }
            return (
              <Dim key={`g${f.id}`} a={toPx(g.from)} b={toPx(g.to)} text={`${fmt(g.gap)} ft`} strong={sel}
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
                <Dim a={L[0]} b={L[1]} text={`L ${fmt(selFeature.length_ft)} ft`} strong colour="#1d6fc0"
                  onClick={(at) => openEditor({ target: "feature", id: selFeature.id, field: "length" }, at, selFeature.length_ft)} />
                <Dim a={W[0]} b={W[1]} text={`W ${fmt(selFeature.width_ft)} ft`} strong colour="#1d6fc0"
                  onClick={(at) => openEditor({ target: "feature", id: selFeature.id, field: "width" }, at, selFeature.width_ft)} />
              </>
            );
          })()}

          {/* the selected tree or pole: distance to the nearest wall */}
          {selObject && closed && (() => {
            const g = readPoint({ x: selObject.x_ft, y: selObject.y_ft }, corners);
            if (!g || g.gap < 0.05) return null;
            return (
              <Dim a={toPx(g.from)} b={toPx(g.to)} text={`${fmt(g.gap)} ft${g.state === "inside" ? " inside" : ""}`} strong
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
            anchorStroke="#c8371e"
            anchorFill="#ffffff"
            borderStroke="#c8371e"
            borderDash={[4, 3]}
            rotateAnchorOffset={22}
            boundBoxFunc={(oldBox, newBox) => (newBox.width < 4 || newBox.height < 4 ? oldBox : newBox)}
          />

          {/* north arrow: drag the red tip to turn it */}
          <Group>
            <Circle x={north.x} y={north.y} radius={NORTH_R + 8} fill="rgba(255,255,255,0.9)" stroke="#d8d6d2" />
            <Arrow points={[north.x - (tip.x - north.x) * 0.6, north.y - (tip.y - north.y) * 0.6, tip.x, tip.y]}
              stroke="#16181b" fill="#16181b" strokeWidth={2} pointerLength={9} pointerWidth={9} listening={false} />
            <Text x={north.x + (tip.x - north.x) * 1.45 - 6} y={north.y + (tip.y - north.y) * 1.45 - 7}
              text="N" fontSize={13} fontStyle="bold" fill="#c8371e" width={12} align="center" listening={false} />
            <Circle
              x={tip.x}
              y={tip.y}
              radius={7}
              fill="#c8371e"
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

      {/* zoom */}
      <div style={{ position: "absolute", left: 10, bottom: 10, display: "flex", gap: 4 }}>
        {([["+", 1.25, "Zoom in"], ["−", 0.8, "Zoom out"]] as const).map(([t, k, label]) => (
          <button key={t} type="button" aria-label={label} title={`${label} (or use the mouse wheel)`}
            onClick={() => zoomAt(width / 2, height / 2, k)}
            style={{ width: 30, height: 30, borderRadius: 6, border: "1px solid #d8d6d2", background: "#fff", fontSize: 17, cursor: "pointer" }}>
            {t}
          </button>
        ))}
        <span style={{ alignSelf: "center", marginLeft: 6, fontSize: 12, color: "#575b62", background: "rgba(255,255,255,.85)", padding: "2px 6px", borderRadius: 4 }}>
          Drag empty space to move · wheel to zoom · click a measurement to type it
        </span>
      </div>

      {ghost && (
        <div style={{ position: "absolute", left: ghost.x, top: ghost.y, pointerEvents: "none", background: "#16181b", color: "#fff", fontSize: 12, padding: "3px 7px", borderRadius: 5, whiteSpace: "nowrap" }}>
          {ghost.text}
        </div>
      )}

      {editing && (
        <form
          style={{ position: "absolute", left: Math.min(width - 150, Math.max(4, editing.x - 60)), top: Math.max(4, editing.y - 18), display: "flex", gap: 4, background: "#fff", border: "2px solid #c8371e", borderRadius: 7, padding: 4, boxShadow: "0 4px 14px rgba(0,0,0,.18)" }}
          onSubmit={(e) => { e.preventDefault(); finishEditor(true); }}
        >
          <input
            autoFocus
            type="number"
            step={0.5}
            min={0}
            aria-label={editing.field === "gap" ? "Distance from the plot wall, ft" : editing.field === "length" ? "Length, ft" : editing.field === "width" ? "Width, ft" : "Size, ft"}
            value={editing.value}
            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finishEditor(false); } }}
            onBlur={() => finishEditor(true)}
            onFocus={(e) => e.target.select()}
            style={{ width: 74, height: 28, fontSize: 14, border: "1px solid #c9c6c0", borderRadius: 5, padding: "0 6px" }}
          />
          <span style={{ alignSelf: "center", fontSize: 13, color: "#575b62" }}>ft ↵</span>
        </form>
      )}
    </div>
  );
}

/** An architect's dimension: a thin line with slashes at both ends and the value in a box.
 *  Click the value to type a new one. */
function Dim({ a, b, text, strong, colour = "#c8371e", onClick }: {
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
      <KTag fill="#ffffff" stroke={colour} strokeWidth={strong ? 1.4 : 1} cornerRadius={4} />
      <Text text={text} width={w} align="center" padding={4} fontSize={12} fontStyle={strong ? "bold" : "normal"} fill={colour} />
    </Label>
  );
}

/** Degrees clockwise from up, snapped to 5. */
function angleFrom(c: { x: number; y: number }, x: number, y: number) {
  const deg = (Math.atan2(x - c.x, -(y - c.y)) * 180) / Math.PI;
  return ((Math.round(deg / 5) * 5) % 360 + 360) % 360;
}
