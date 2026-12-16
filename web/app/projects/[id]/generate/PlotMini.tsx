"use client";
// A small drawing of the plot for the Generate page summary: the outline with each side coloured
// by what is in front of it, side numbers, the surroundings around it, and a north arrow.

import { featureCorners, FEATURE_INFO, type Feature } from "@/lib/plot/surroundings";
import { TAG_COLOUR, type Edge, type Tag } from "@/lib/plot/site";
import type { Pt } from "@/lib/plot/geometry";

export default function PlotMini({ corners, edges, features, northDeg, highlight }: {
  corners: Pt[]; edges: Edge[]; features: Feature[]; northDeg: number; highlight?: number | null;
}) {
  if (corners.length < 3) return null;
  // Fit the plot plus whatever is drawn within 60 ft of it.
  const pts = [...corners];
  const near = features.filter((f) => {
    const c = featureCorners(f);
    return c.some((p) => corners.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 160));
  });
  for (const f of near) pts.push(...featureCorners(f));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const pad = Math.max(8, 0.06 * Math.max(...pts.map((p) => Math.abs(p.x)), 40));
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad;
  const minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
  const w = maxX - minX, h = maxY - minY;
  const tx = (p: Pt) => `${(p.x - minX).toFixed(2)},${(maxY - p.y).toFixed(2)}`;
  const unit = Math.max(w, h) / 100;     // 1% of the drawing, for strokes and text

  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Plot outline with its surroundings"
      style={{ width: "100%", height: "auto", maxHeight: 260, display: "block" }}>
      {near.map((f, i) => {
        const info = FEATURE_INFO[f.kind];
        const c = featureCorners(f);
        const mid = { x: f.x_ft, y: f.y_ft };
        return (
          <g key={i}>
            <polygon points={c.map(tx).join(" ")} fill={info.fill} stroke={info.stroke} strokeWidth={unit * 0.4} />
            <text x={mid.x - minX} y={maxY - mid.y} fontSize={unit * 3.2} fill={info.ink} textAnchor="middle"
              dominantBaseline="middle" style={{ fontWeight: 600, letterSpacing: ".04em" }}>
              {(f.name || info.short).slice(0, 18)}
            </text>
          </g>
        );
      })}
      <polygon points={corners.map(tx).join(" ")} fill="#fffdf8" stroke="none" />
      {corners.map((p, i) => {
        const q = corners[(i + 1) % corners.length];
        const e = edges[i];
        const colour = TAG_COLOUR[(e?.tag ?? "open") as Tag] ?? "#999";
        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
        // label just inside the side
        const lx = mx + (cx - mx) * 0.16, ly = my + (cy - my) * 0.16;
        const on = highlight === i;
        return (
          <g key={i}>
            <line x1={p.x - minX} y1={maxY - p.y} x2={q.x - minX} y2={maxY - q.y} stroke={colour}
              strokeWidth={unit * (on ? 2.4 : 1.4)} strokeLinecap="round" />
            {e?.is_front && (
              <line x1={p.x - minX} y1={maxY - p.y} x2={q.x - minX} y2={maxY - q.y} stroke="#c8371e"
                strokeWidth={unit * 0.6} strokeDasharray={`${unit * 2} ${unit * 1.5}`} />
            )}
            <circle cx={lx - minX} cy={maxY - ly} r={unit * 3.4} fill={on ? "#16181b" : "#fff"} stroke="#16181b" strokeWidth={unit * 0.35} />
            <text x={lx - minX} y={maxY - ly} fontSize={unit * 3.6} textAnchor="middle" dominantBaseline="central"
              fill={on ? "#fff" : "#16181b"} style={{ fontWeight: 700 }}>{i + 1}</text>
          </g>
        );
      })}
      {/* north arrow, top right */}
      <g transform={`translate(${w - unit * 7}, ${unit * 11}) rotate(${northDeg})`}>
        <circle r={unit * 5.5} fill="#fff" stroke="#c9c6c0" strokeWidth={unit * 0.3} />
        <path d={`M0 ${-unit * 4.2} L${unit * 2} ${unit * 2.6} L0 ${unit * 1.4} L${-unit * 2} ${unit * 2.6} Z`} fill="#16181b" />
        <text y={-unit * 6.5} fontSize={unit * 3.4} textAnchor="middle" fill="#16181b" style={{ fontWeight: 700 }}>N</text>
      </g>
    </svg>
  );
}
