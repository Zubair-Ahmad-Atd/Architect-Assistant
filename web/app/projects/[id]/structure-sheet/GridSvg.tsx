// Phase 7: the column grid as plain SVG for the printed sheet (prints sharp, no canvas).
import React from "react";
import { FLOOR_LABEL, type PlanRoom } from "../../../../lib/phase5/plan";
import { gridDrawing, type Structure } from "../../../../lib/phase7/structure";

export default function GridSvg({ s, level, rooms }: { s: Structure; level: number; rooms: PlanRoom[] }) {
  const d = gridDrawing(s, level);
  const pad = 6;                                    // ft around the building for the bubbles
  const W = d.extent.x1 - d.extent.x0 + 2 * pad;
  const H = d.extent.y1 - d.extent.y0 + 2 * pad;
  const X = (x: number) => x - d.extent.x0 + pad;
  const Y = (y: number) => d.extent.y1 - y + pad;   // y up in the plan, down in SVG
  const r = 1.4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxHeight: "125mm" }} role="img"
      aria-label={`Column grid, ${FLOOR_LABEL(level)} floor`}>
      {rooms.map((m) => (
        <g key={m.id}>
          <rect x={X(m.x_ft)} y={Y(m.y_ft + m.length_ft)} width={m.width_ft} height={m.length_ft}
            fill="#fff" stroke="#9a968f" strokeWidth={0.12} />
          <text x={X(m.x_ft + m.width_ft / 2)} y={Y(m.y_ft + m.length_ft / 2)} fontSize={1.1} textAnchor="middle" fill="#8a867f">
            {m.name || m.type.replace("_", " ")}
          </text>
        </g>
      ))}
      {d.lines.map((ln) => {
        const [ax, ay] = ln.a, [bx, by] = ln.b;
        const e1 = ln.axis === "x" ? [X(ax), Y(ay) + pad - r - 0.3] : [X(ax) - pad + r + 0.3, Y(ay)];
        const e2 = ln.axis === "x" ? [X(bx), Y(by) - pad + r + 0.3] : [X(bx) + pad - r - 0.3, Y(by)];
        const col = ln.onWall ? "#1d6fc0" : "#c8371e";
        return (
          <g key={`${ln.axis}${ln.label}`}>
            <line x1={e1[0]} y1={e1[1]} x2={e2[0]} y2={e2[1]} stroke={col} strokeWidth={0.12} strokeDasharray="1 0.4 0.2 0.4" />
            {[e1, e2].map(([cx, cy], i) => (
              <g key={i}>
                <circle cx={cx} cy={cy} r={r} fill="#fff" stroke={col} strokeWidth={0.15} />
                <text x={cx} y={cy + 0.45} fontSize={1.3} fontWeight={700} textAnchor="middle" fill={col}>{ln.label}</text>
              </g>
            ))}
          </g>
        );
      })}
      {d.columns.map((c) => (
        <g key={c.id}>
          <rect x={X(c.x) - c.wFt / 2} y={Y(c.y) - c.hFt / 2} width={c.wFt} height={c.hFt} fill={c.warn ? "#c8371e" : "#16181b"} />
          <text x={X(c.x) + c.wFt / 2 + 0.3} y={Y(c.y) - c.hFt / 2 - 0.3} fontSize={1} fontWeight={700} fill="#16181b">
            {c.id} {c.mark}
          </text>
        </g>
      ))}
    </svg>
  );
}
