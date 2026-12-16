"use client";
// Phase 7: the column grid as a react-konva layer. Used on the plan board (City rules step,
// "Show column grid") and on the Structure step. Grid lines are dashed with a bubble at each
// end (1, 2, 3 ... across, A, B, C ... up). Columns are drawn to scale with their mark.

import { Circle, Group, Layer, Line, Rect, Text } from "react-konva";

import type { gridDrawing } from "@/lib/phase7/structure";

type Drawing = ReturnType<typeof gridDrawing>;

type Props = {
  drawing: Drawing;
  toPx: (x: number, y: number) => { x: number; y: number };
  scale: number;                       // px per ft
  selected?: string | null;
  onPick?: (id: string) => void;
  showLoads?: boolean;
};

const RED = "#c8371e";
const INK = "#16181b";
const BLUE = "#1d6fc0";

export default function GridLayer({ drawing, toPx, scale, selected, onPick, showLoads }: Props) {
  const R = 11;
  return (
    <Layer listening={!!onPick}>
      {drawing.lines.map((ln) => {
        const a = toPx(ln.a[0], ln.a[1]);
        const b = toPx(ln.b[0], ln.b[1]);
        // bubbles sit just outside the building: below and above for x lines, left and right for y lines
        const off = ln.axis === "x" ? 42 : 30;
        const ends = ln.axis === "x"
          ? [{ x: a.x, y: a.y + off }, { x: b.x, y: b.y - off }]
          : [{ x: a.x - off, y: a.y }, { x: b.x + off, y: b.y }];
        return (
          <Group key={`${ln.axis}${ln.label}`} listening={false}>
            <Line points={[ends[0].x, ends[0].y, ends[1].x, ends[1].y]} stroke={ln.onWall ? BLUE : RED}
              strokeWidth={1} dash={[10, 4, 2, 4]} opacity={0.8} />
            {ends.map((e, i) => (
              <Group key={i}>
                <Circle x={e.x} y={e.y} radius={R} fill="#fff" stroke={ln.onWall ? BLUE : RED} strokeWidth={1.5} />
                <Text x={e.x - R} y={e.y - 6} width={2 * R} align="center" fontSize={11} fontStyle="bold"
                  fill={ln.onWall ? BLUE : RED} text={ln.label} />
              </Group>
            ))}
          </Group>
        );
      })}
      {drawing.columns.map((c) => {
        const p = toPx(c.x, c.y);
        const right = c.x >= drawing.extent.x1 - 0.01;          // last line: label goes to the left
        const label = showLoads ? `${c.id} ${c.mark}\n${Math.round(c.kips)} k` : `${c.id} ${c.mark}`;
        const lh = showLoads ? 24 : 12;
        const w = Math.max(c.wFt * scale, 7), h = Math.max(c.hFt * scale, 7);
        const sel = selected === c.id;
        return (
          <Group key={c.id} onMouseDown={() => onPick?.(c.id)} onTap={() => onPick?.(c.id)}>
            <Rect x={p.x - w / 2} y={p.y - h / 2} width={w} height={h} fill={c.warn ? RED : INK}
              stroke={sel ? "#f2b705" : undefined} strokeWidth={sel ? 3 : 0} />
            <Text x={right ? p.x - w / 2 - 62 : p.x + w / 2 + 2} y={p.y - h / 2 - lh} width={60} lineHeight={1.15}
              align={right ? "right" : "left"} fontSize={10} fontStyle="bold" fill={c.warn ? RED : INK}
              text={label} listening={false} />
          </Group>
        );
      })}
    </Layer>
  );
}
