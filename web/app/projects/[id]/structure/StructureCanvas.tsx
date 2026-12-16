"use client";
// Phase 7: read-only board for the Structure step: the plot, the rooms of one floor (faint),
// and the column grid layer. Click a column to see its loads and sizes.

import { useEffect, useMemo, useRef, useState } from "react";
import { Layer, Line, Rect, Stage, Text } from "react-konva";

import { bbox, type Pt } from "@/lib/plot/geometry";
import { ROOM_LABEL, type PlanRoom } from "@/lib/phase5/plan";
import type { gridDrawing } from "@/lib/phase7/structure";
import GridLayer from "./GridLayer";

type Props = {
  corners: Pt[];
  rooms: PlanRoom[];
  drawing: ReturnType<typeof gridDrawing> | null;
  selected: string | null;
  onPick: (id: string | null) => void;
};

const HEIGHT = 560;
const PAD = 80;

export default function StructureCanvas(p: Props) {
  const box = useRef<HTMLDivElement>(null);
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

  return (
    <div ref={box} style={{ width: "100%", height: HEIGHT }} data-testid="structure-canvas">
      <Stage width={width} height={HEIGHT}
        onMouseDown={(e) => { if (e.target === e.target.getStage() || e.target.name() === "bg") p.onPick(null); }}>
        <Layer>
          <Rect name="bg" x={0} y={0} width={width} height={HEIGHT} fill="#fbfaf8" />
          {p.corners.length >= 3 && (
            <Line name="bg" points={flat(p.corners)} closed stroke="#16181b" strokeWidth={1.5} fill="rgba(0,0,0,0.02)" />
          )}
          {p.rooms.map((r) => {
            const a = toPx(r.x_ft, r.y_ft + r.length_ft);
            const w = r.width_ft * view.scale, h = r.length_ft * view.scale;
            return (
              <Rect key={r.id} name="bg" x={a.x} y={a.y} width={w} height={h} fill="rgba(255,255,255,0.9)"
                stroke="#9a968f" strokeWidth={1} />
            );
          })}
          {p.rooms.map((r) => {
            const a = toPx(r.x_ft, r.y_ft + r.length_ft);
            const w = r.width_ft * view.scale, h = r.length_ft * view.scale;
            return (
              <Text key={`t${r.id}`} x={a.x + 4} y={a.y + h / 2 - 6} width={Math.max(w - 8, 10)} align="center"
                fontSize={11} fill="#8a867f" text={r.name || ROOM_LABEL[r.type]} listening={false} />
            );
          })}
        </Layer>
        {p.drawing && (
          <GridLayer drawing={p.drawing} toPx={toPx} scale={view.scale} selected={p.selected}
            onPick={(id) => p.onPick(id)} showLoads />
        )}
      </Stage>
    </div>
  );
}
