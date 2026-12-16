"use client";
// Phase 5: the plan board (react-konva). Shows the plot, the dashed buildable line from
// Phase 4, and the rooms of one floor as rectangles you can drag and resize (0.5 ft grid).
// Walls that break a rule are drawn red with their clause; the flag clicked in the rules
// panel is drawn thicker.
// Phase 7: an optional column grid layer (grid lines and column marks) drawn on top.

import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";

import { bbox, type Pt } from "@/lib/plot/geometry";
import { ROOM_LABEL, type PlanRoom } from "@/lib/phase5/plan";
import type { gridDrawing } from "@/lib/phase7/structure";
import GridLayer from "../structure/GridLayer";

type Wall = { key: string; points: [number, number][]; label: string };

type Props = {
  corners: Pt[];
  envelope: Pt[][];
  rooms: PlanRoom[];
  ghost: PlanRoom[];                  // the floor below, faint, to line rooms up
  selected: string | null;
  flagged: Set<string>;
  walls: Wall[];
  picked: { room?: string; wallKey?: string; side?: number } | null;
  onSelect: (id: string | null) => void;
  onChange: (id: string, change: Partial<PlanRoom>) => void;
  grid?: ReturnType<typeof gridDrawing> | null;   // Phase 7: column grid layer
};

const HEIGHT = 560;
const PAD = 60;
const snap = (v: number) => Math.round(v * 2) / 2;

export default function PlanCanvas(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tr = useRef<Konva.Transformer>(null);
  const nodes = useRef<Record<string, Konva.Rect | null>>({});
  const [width, setWidth] = useState(800);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const view = useMemo(() => {
    const pts = p.corners.length >= 3 ? p.corners : [{ x: 0, y: 0 }, { x: 40, y: 60 }];
    const b = bbox(pts);
    const w = Math.max(b.maxX - b.minX, 10), h = Math.max(b.maxY - b.minY, 10);
    const scale = Math.min((width - 2 * PAD) / w, (HEIGHT - 2 * PAD) / h);
    return { scale, ox: (width - w * scale) / 2 - b.minX * scale, oy: (HEIGHT + h * scale) / 2 + b.minY * scale };
  }, [p.corners, width]);

  const toPx = (x: number, y: number) => ({ x: view.ox + x * view.scale, y: view.oy - y * view.scale });
  const flat = (pts: Pt[]) => pts.flatMap((q) => { const v = toPx(q.x, q.y); return [v.x, v.y]; });

  // attach the resize handles to the selected room
  useEffect(() => {
    const node = p.selected ? nodes.current[p.selected] : null;
    tr.current?.nodes(node ? [node] : []);
    tr.current?.getLayer()?.batchDraw();
  }, [p.selected, p.rooms]);

  function fromNode(node: Konva.Node, r: PlanRoom): Partial<PlanRoom> {
    const w = snap((node.width() * node.scaleX()) / view.scale);
    const l = snap((node.height() * node.scaleY()) / view.scale);
    node.scaleX(1);
    node.scaleY(1);
    const x = snap((node.x() - view.ox) / view.scale);
    const yTop = (view.oy - node.y()) / view.scale;
    return { x_ft: x, y_ft: snap(yTop - l), width_ft: Math.max(1, w || r.width_ft), length_ft: Math.max(1, l || r.length_ft) };
  }

  const pickedSide = p.picked?.side;

  return (
    <div ref={box} style={{ width: "100%", height: HEIGHT }} data-testid="plan-canvas">
      <Stage width={width} height={HEIGHT}
        onMouseDown={(e) => { if (e.target === e.target.getStage() || e.target.name() === "bg") p.onSelect(null); }}>
        <Layer>
          <Rect name="bg" x={0} y={0} width={width} height={HEIGHT} fill="#fbfaf8" />
          {p.corners.length >= 3 && (
            <Line name="bg" points={flat(p.corners)} closed fill="rgba(200,55,30,0.05)" stroke="#16181b" strokeWidth={1.5} />
          )}
          {pickedSide !== undefined && p.corners.length >= 3 && (
            <Line points={flat([p.corners[pickedSide], p.corners[(pickedSide + 1) % p.corners.length]])}
              stroke="#c8371e" strokeWidth={7} listening={false} />
          )}
          {p.envelope.map((ring, k) => (
            <Line key={`env${k}`} points={flat(ring)} closed stroke="#1d6fc0" strokeWidth={1.5} dash={[8, 5]} listening={false} />
          ))}
          {p.ghost.map((r) => {
            const a = toPx(r.x_ft, r.y_ft + r.length_ft);
            return <Rect key={`g${r.id}`} x={a.x} y={a.y} width={r.width_ft * view.scale} height={r.length_ft * view.scale}
              stroke="#b9b6b0" dash={[4, 4]} strokeWidth={1} listening={false} />;
          })}
        </Layer>

        <Layer>
          {p.rooms.map((r) => {
            const a = toPx(r.x_ft, r.y_ft + r.length_ft);
            const w = r.width_ft * view.scale, h = r.length_ft * view.scale;
            const bad = p.flagged.has(r.id);
            const sel = p.selected === r.id;
            const pick = p.picked?.room === r.id && !p.picked?.wallKey;
            return (
              <Group key={r.id}>
                <Rect
                  ref={(n) => { nodes.current[r.id] = n; }}
                  x={a.x} y={a.y} width={w} height={h}
                  fill={bad ? "rgba(200,55,30,0.16)" : "rgba(255,255,255,0.92)"}
                  stroke={pick ? "#c8371e" : sel ? "#1d6fc0" : "#16181b"}
                  strokeWidth={pick ? 4 : sel ? 2.5 : 1.5}
                  draggable
                  dragBoundFunc={(pos) => ({ x: view.ox + snap((pos.x - view.ox) / view.scale) * view.scale,
                    y: view.oy - snap((view.oy - pos.y) / view.scale) * view.scale })}
                  onMouseDown={() => p.onSelect(r.id)}
                  onTap={() => p.onSelect(r.id)}
                  onDragEnd={(e) => p.onChange(r.id, fromNode(e.target, r))}
                  onTransformEnd={(e) => p.onChange(r.id, fromNode(e.target, r))}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = "move"; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = "default"; }}
                />
                <Text x={a.x + 4} y={a.y + 4} width={Math.max(w - 8, 10)} fontSize={12} fontStyle="bold"
                  fill={bad ? "#8a1c1c" : "#16181b"} text={r.name || ROOM_LABEL[r.type]} listening={false} />
                <Text x={a.x + 4} y={a.y + 19} width={Math.max(w - 8, 10)} fontSize={11} fill="#575b62"
                  text={`${r.width_ft} × ${r.length_ft} ft`} listening={false} />
              </Group>
            );
          })}

          {/* walls that break a rule */}
          {p.walls.map((wl) => {
            const [a, b] = wl.points.map(([x, y]) => toPx(x, y));
            const pick = p.picked?.wallKey === wl.key;
            const horizontal = Math.abs(a.y - b.y) < Math.abs(a.x - b.x);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            return (
              <Group key={wl.key} listening={false}>
                <Line points={[a.x, a.y, b.x, b.y]} stroke="#c8371e" strokeWidth={pick ? 9 : 5} lineCap="round"
                  shadowColor="#c8371e" shadowBlur={pick ? 12 : 0} />
                <Text x={horizontal ? mid.x - 90 : mid.x + 8} y={horizontal ? mid.y + 6 : mid.y - 7}
                  width={180} align={horizontal ? "center" : "left"} fontSize={12} fontStyle="bold"
                  fill="#c8371e" text={wl.label} />
              </Group>
            );
          })}

          <Transformer ref={tr} rotateEnabled={false} keepRatio={false} flipEnabled={false}
            enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right", "middle-left", "middle-right", "top-center", "bottom-center"]}
            boundBoxFunc={(oldBox, box) => (box.width < view.scale || box.height < view.scale ? oldBox : box)} />
        </Layer>
        {p.grid && <GridLayer drawing={p.grid} toPx={toPx} scale={view.scale} />}
      </Stage>
    </div>
  );
}
