"use client";
// Site-plan symbols drawn with Konva, in pixels, centred on (0, 0). A feature's symbol fills a
// L x W pixel box (length along x). Trees and poles are drawn round their centre.

import type { ReactNode } from "react";
import { Circle, Group, Line, Path, Rect, Shape, Text } from "react-konva";

import { toM, type Units } from "@/lib/plot/units";
import { FEATURE_INFO, type Feature, type FeatureKind } from "@/lib/plot/surroundings";
import { ACCENT, FONT } from "./canvasLook";

const MIN_ICON = 14;

/** The plan symbol for one surrounding: fill, hatch or pattern, a small icon and its name. */
export function FeatureSymbol({ f, L, W, selected, scale, units = "ft" }: {
  f: Feature; L: number; W: number; selected: boolean; scale: number; units?: Units;
}) {
  const info = FEATURE_INFO[f.kind];
  const x0 = -L / 2, y0 = -W / 2;
  const stroke = selected ? ACCENT : info.stroke;
  const sw = selected ? 3 : 1.6;
  const icon = Math.min(30, W * 0.5, L * 0.35);
  const showIcon = icon >= MIN_ICON && f.kind !== "road" && f.kind !== "nala" && f.kind !== "open_plot";
  const title = (f.name?.trim() || info.short).toUpperCase();
  const sub = subtitle(f, units);
  const fs = Math.max(9, Math.min(13, W * 0.22));
  const textY = showIcon ? icon / 2 + 2 : f.kind === "road" && W >= 40 ? -W / 4 - fs * 0.9 : -fs * (sub ? 1 : 0.55);
  const showText = W >= 14 && L >= 34;

  return (
    <>
      <Rect x={x0} y={y0} width={L} height={W} fill={info.fill} />
      <Pattern kind={f.kind} L={L} W={W} scale={scale} />
      <Rect x={x0} y={y0} width={L} height={W} stroke={stroke} strokeWidth={sw}
        dash={f.kind === "open_plot" ? [8, 5] : undefined} />
      {(f.kind === "road" || f.kind === "nala") && (
        <>
          {/* kerbs / banks: heavier long edges */}
          <Line points={[x0, y0, x0 + L, y0]} stroke={stroke} strokeWidth={selected ? 3 : 2.6} />
          <Line points={[x0, y0 + W, x0 + L, y0 + W]} stroke={stroke} strokeWidth={selected ? 3 : 2.6} />
        </>
      )}
      {showIcon && <Icon kind={f.kind} size={icon} y={-icon / 2 - (showText ? fs * 0.6 : 0)} />}
      {showText && (
        <>
          <Text fontFamily={FONT} x={x0} y={textY - (showIcon ? fs * 0.6 : 0)} width={L} align="center" text={title}
            fontSize={fs} fontStyle="bold" letterSpacing={1} fill={info.ink} listening={false}
            wrap="none" ellipsis />
          {sub && W >= 26 && (
            <Text fontFamily={FONT} x={x0} y={textY - (showIcon ? fs * 0.6 : 0) + fs + 2} width={L} align="center" text={sub}
              fontSize={Math.max(9, fs - 2)} fill={info.ink} listening={false} wrap="none" ellipsis />
          )}
        </>
      )}
    </>
  );
}

function subtitle(f: Feature, u: Units): string {
  const v = (ft: number) => (u === "ft" ? `${fmt0(ft)} ft` : u === "m" ? `${fmt0(toM(ft))} m` : `${fmt0(ft)} ft · ${fmt0(toM(ft))} m`);
  if (f.kind === "road") return `${v(f.width_ft)} wide`;
  if (f.kind === "nala") return `${v(f.width_ft)} wide`;
  if (f.height_ft !== undefined && f.height_ft > 0) return `${v(f.height_ft)} high`;
  return "";
}
const fmt0 = (v: number) => (Math.round(v * 10) / 10).toString();

/** Fill pattern inside the box, drawn straight on the canvas and clipped to it, so the box
 *  the resize handles go round is exactly the feature (L x W). */
function Pattern({ kind, L, W, scale }: { kind: FeatureKind; L: number; W: number; scale: number }) {
  const x0 = -L / 2, y0 = -W / 2;
  return (
    <Shape
      x={x0}
      y={y0}
      width={L}
      height={W}
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(kctx) => {
        const c = (kctx as unknown as { _context: CanvasRenderingContext2D })._context;
        c.save();
        c.beginPath(); c.rect(0, 0, L, W); c.clip();
        const line = (pts: number[], colour: string, width: number, dash: number[] = [], alpha = 1) => {
          c.beginPath(); c.setLineDash(dash); c.globalAlpha = alpha; c.strokeStyle = colour; c.lineWidth = width;
          c.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          c.stroke(); c.globalAlpha = 1; c.setLineDash([]);
        };
        if (kind === "road") {
          // centre line, dashed white; lane lines too on wide roads
          line([0, W / 2, L, W / 2], "#ffffff", 1.6, [14, 10], 0.9);
          if (W / Math.max(scale, 0.01) >= 60) {
            line([0, W / 4, L, W / 4], "#ffffff", 1, [6, 10], 0.5);
            line([0, (3 * W) / 4, L, (3 * W) / 4], "#ffffff", 1, [6, 10], 0.5);
          }
        } else if (kind === "nala") {
          const rows = Math.max(1, Math.min(4, Math.floor(W / 10)));
          for (let r = 0; r < rows; r++) {
            const y = ((r + 1) * W) / (rows + 1);
            const pts: number[] = [];
            for (let x = 0; x <= L + 4; x += 4) pts.push(x, y + 2.5 * Math.sin(x / 6 + r));
            line(pts, "#2a6fc0", 1, [], 0.55);
          }
        } else if (kind === "park") {
          const step = 28;
          let k = 0;
          for (let y = step / 2, row = 0; y < W && k < 600; y += step * 0.8, row++)
            for (let x = row % 2 ? step : step / 2; x < L && k < 600; x += step, k++) {
              c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2);
              c.fillStyle = "#a7d6a2"; c.fill(); c.strokeStyle = "#4f9a5a"; c.lineWidth = 1; c.stroke();
              c.beginPath(); c.arc(x, y, 1.4, 0, Math.PI * 2); c.fillStyle = "#4f9a5a"; c.fill();
            }
        } else if (kind === "open_plot") {
          line([0, 0, L, W], "#c9c4b9", 1);
          line([L, 0, 0, W], "#c9c4b9", 1);
        } else {
          // built things: 45° hatch, the usual way a plan shows a building
          const colour = HATCH[kind] ?? "#cccccc";
          for (let d = -W; d < L; d += 9) line([d, W, d + W, 0], colour, 1);
        }
        c.restore();
      }}
    />
  );
}

const HATCH: Partial<Record<FeatureKind, string>> = {
  building: "#c9ad8c", school: "#c5b2e0", mosque: "#a9d8d2", hospital: "#efb9b5", market: "#e8c98d",
};

/** Small icon for built things and parks, drawn in a size x size box centred on (0, y + size/2). */
function Icon({ kind, size, y }: { kind: FeatureKind; size: number; y: number }) {
  const s = size;
  const info = FEATURE_INFO[kind];
  const c = info.stroke;
  const g = (children: ReactNode) => (
    <Group x={-s / 2} y={y} listening={false}>
      <Circle x={s / 2} y={s / 2} radius={s / 2} fill="#ffffff" stroke={c} strokeWidth={1.2} opacity={0.95} />
      {children}
    </Group>
  );
  const k = s / 24;                 // icons are drawn on a 24 x 24 grid
  switch (kind) {
    case "mosque":
      return g(<Path scaleX={k} scaleY={k} fill={c}
        data="M12 3.2c.9.9.9 2.3 0 3.1-.5-.6-.5-1.6 0-3.1zM6 18v-3.5C6 10.9 8.7 8.4 12 8.4s6 2.5 6 6.1V18zM3.3 18V9.5l.9-1.6.9 1.6V18zM18.9 18V9.5l.9-1.6.9 1.6V18zM3 18.6h18V20H3z" />);
    case "school":
      return g(<Path scaleX={k} scaleY={k} fill={c}
        data="M12 4 2.5 9 12 14l7.5-3.95V15h1.5V9zM6.5 12.6v3.2c0 1.5 2.5 3.2 5.5 3.2s5.5-1.7 5.5-3.2v-3.2L12 15.5z" />);
    case "hospital":
      return g(<Path scaleX={k} scaleY={k} fill={c} data="M9.5 5h5v4.5H19v5h-4.5V19h-5v-4.5H5v-5h4.5z" />);
    case "market":
      return g(<Path scaleX={k} scaleY={k} fill={c}
        data="M4 5h16l1.5 4.5c0 1.4-1.1 2.5-2.5 2.5-1 0-1.9-.6-2.3-1.5-.4.9-1.3 1.5-2.3 1.5s-1.9-.6-2.4-1.5c-.4.9-1.3 1.5-2.3 1.5S7.8 11.4 7.4 10.5C7 11.4 6.1 12 5 12c-1.4 0-2.5-1.1-2.5-2.5zM5 13.2V19h14v-5.8h-1.6V17.5H6.6v-4.3z" />);
    case "park":
      return g(<Path scaleX={k} scaleY={k} fill={c}
        data="M12 3c2.6 0 4.6 2 4.6 4.5.9.6 1.4 1.6 1.4 2.7 0 1.9-1.6 3.4-3.5 3.4h-1.7V20h-1.6v-6.4H9.5C7.6 13.6 6 12.1 6 10.2c0-1.1.5-2.1 1.4-2.7C7.4 5 9.4 3 12 3z" />);
    case "building":
    default:
      return g(<Path scaleX={k} scaleY={k} fill={c}
        data="M5 20V6.5L13 4v16zM14 20V9h5v11zM7 8.5v1.6h1.6V8.5zm3 0v1.6h1.6V8.5zm-3 3v1.6h1.6v-1.6zm3 0v1.6h1.6v-1.6zm-3 3v1.6h1.6v-1.6zm3 0v1.6h1.6v-1.6zM15.5 11v1.4h2V11zm0 3v1.4h2V14z" />);
  }
}

/** Plan tree: a scalloped canopy with a trunk dot and a cross. */
export function TreeShape({ r, fill = "#8cc68f", stroke = "#2f6b3a", strokeWidth = 1.4 }: {
  r: number; fill?: string; stroke?: string; strokeWidth?: number;
}) {
  const n = r > 14 ? 11 : 8;
  const pts: number[] = [];
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const rr = r * (0.84 + 0.16 * Math.abs(Math.sin((n * t) / 2)));
    pts.push(rr * Math.cos(t), rr * Math.sin(t));
  }
  return (
    <>
      <Line points={pts} closed fill={fill} stroke={stroke} strokeWidth={strokeWidth} opacity={0.92} />
      <Line points={[-r * 0.35, 0, r * 0.35, 0]} stroke={stroke} strokeWidth={0.8} />
      <Line points={[0, -r * 0.35, 0, r * 0.35]} stroke={stroke} strokeWidth={0.8} />
      <Circle radius={Math.max(1.5, r * 0.09)} fill={stroke} />
    </>
  );
}

/** Electric pole: the usual circle with a cross and a filled centre, and "EP". */
export function PoleShape({ selected }: { selected: boolean }) {
  const c = selected ? ACCENT : "#3a3100";
  return (
    <>
      <Circle radius={7} fill="#ffe680" stroke={c} strokeWidth={selected ? 2.5 : 1.5} />
      <Line points={[-5, -5, 5, 5]} stroke={c} strokeWidth={1.2} />
      <Line points={[-5, 5, 5, -5]} stroke={c} strokeWidth={1.2} />
      <Circle radius={1.8} fill={c} />
      <Text fontFamily={FONT} x={8} y={-14} text="EP" fontSize={10} fontStyle="bold" fill={c} listening={false} />
    </>
  );
}

/** Small SVG of a symbol for the palette and the side panel. */
export function SymbolSwatch({ kind, size = 22 }: { kind: FeatureKind | "tree" | "electric_pole" | "noisy"; size?: number }) {
  if (kind === "tree") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path d="M12 2.5c1.6 0 2.4 1 3.2 1.6 1.1-.2 2.5.3 3 1.6 1.2.5 2 1.7 1.7 3 .9.9 1.2 2.3.5 3.5.6 1.1.3 2.6-.8 3.3-.1 1.4-1.2 2.5-2.6 2.6-.7 1.1-2.1 1.7-3.4 1.2-.6.8-1.6 1.2-2.6 1-1-.1-1.8-.8-2.1-1.6-1.4.3-2.8-.5-3.2-1.8-1.3-.5-2-1.9-1.6-3.2-.9-1-1-2.5-.2-3.5-.4-1.3.3-2.7 1.5-3.2.3-1.3 1.6-2.1 2.9-1.8C9.9 3.4 10.8 2.5 12 2.5z"
          fill="#8cc68f" stroke="#2f6b3a" strokeWidth="1" />
        <circle cx="12" cy="12" r="1.3" fill="#2f6b3a" />
      </svg>
    );
  }
  if (kind === "electric_pole") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="7" fill="#ffe680" stroke="#3a3100" strokeWidth="1.4" />
        <path d="M7 7l10 10M7 17 17 7" stroke="#3a3100" strokeWidth="1.2" />
      </svg>
    );
  }
  if (kind === "noisy") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="#c2410c" />
        <path d="M16 8.5c1.2 1 1.2 6 0 7M18.5 6.5c2.2 2 2.2 9 0 11" stroke="#c2410c" strokeWidth="1.5" fill="none" />
      </svg>
    );
  }
  const info = FEATURE_INFO[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <pattern id={`h-${kind}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" stroke={info.stroke} strokeWidth="0.8" opacity="0.45" />
        </pattern>
      </defs>
      <rect x="2" y="5" width="20" height="14" rx="1.5" fill={info.fill} stroke={info.stroke} strokeWidth="1.4"
        strokeDasharray={kind === "open_plot" ? "3 2" : undefined} />
      {kind === "road" && <line x1="3" y1="12" x2="21" y2="12" stroke="#fff" strokeWidth="1.3" strokeDasharray="3 2" />}
      {kind === "nala" && <path d="M3 10.5q2.25-2 4.5 0t4.5 0 4.5 0 4.5 0M3 14q2.25-2 4.5 0t4.5 0 4.5 0 4.5 0" stroke="#2a6fc0" fill="none" strokeWidth="1" />}
      {["building", "school", "mosque", "hospital", "market"].includes(kind) && <rect x="2" y="5" width="20" height="14" fill={`url(#h-${kind})`} />}
      {kind === "park" && <><circle cx="8" cy="10" r="2.5" fill="#9fd19a" stroke="#4f9a5a" /><circle cx="15" cy="14" r="2.5" fill="#9fd19a" stroke="#4f9a5a" /></>}
      {kind === "hospital" && <path d="M10.5 8h3v2.5H16v3h-2.5V16h-3v-2.5H8v-3h2.5z" fill={info.stroke} />}
      {kind === "mosque" && <path d="M8 16v-2.5a4 4 0 0 1 8 0V16zM12 7.5v2" stroke={info.stroke} fill={info.stroke} />}
      {kind === "school" && <path d="M12 8 6 11l6 3 6-3z" fill={info.stroke} />}
    </svg>
  );
}
