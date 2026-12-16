"use client";
// "Type sides": go round the plot, typing each side's length and the inside angle at its end.
// The shape must close within 0.1 ft, the same rule the server uses.

import { useState } from "react";

import { CLOSE_TOL_FT, fmt, problem, walkSides, type Pt } from "@/lib/plot/geometry";
import styles from "./plot.module.css";

type Row = { length: number; angleEnd: number };

type Props = {
  fromDrawing: { lengths: number[]; angles: number[] } | null;   // angles: inside angle at corner i
  initial: { lengths: number[]; angles: number[] } | null;
  onApply: (pts: Pt[], lengths: number[], anglesAtCorner: number[]) => void;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Server order (angle at corner i = start of side i) -> table rows (angle at the END of side i). */
function toRows(lengths: number[], anglesAtCorner: number[]): Row[] {
  const n = lengths.length;
  return lengths.map((l, i) => ({ length: r2(l), angleEnd: r2(anglesAtCorner[(i + 1) % n]) }));
}
function anglesAtCorner(rows: Row[]): number[] {
  const n = rows.length;
  return rows.map((_, i) => rows[(i - 1 + n) % n].angleEnd);
}

export default function SidesTable({ fromDrawing, initial, onApply }: Props) {
  const [rows, setRows] = useState<Row[]>(() =>
    initial ? toRows(initial.lengths, initial.angles)
      : [{ length: 40, angleEnd: 90 }, { length: 54, angleEnd: 90 }, { length: 40, angleEnd: 90 }, { length: 54, angleEnd: 90 }]);

  const lengths = rows.map((r) => r.length);
  const angles = anglesAtCorner(rows);
  const walk = walkSides(lengths, angles);
  const angleOk = Math.abs(walk.angleSum - walk.angleNeed) <= 0.5;
  const closes = walk.gap <= CLOSE_TOL_FT;
  const shapeProblem = angleOk && closes ? problem(walk.pts) : null;
  const ok = rows.length >= 3 && rows.length <= 50 && angleOk && closes && !shapeProblem;

  const set = (i: number, k: keyof Row, v: number) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, [k]: Number.isFinite(v) ? v : 0 } : r)));

  return (
    <div className={styles.sides}>
      <table>
        <thead>
          <tr><th>Side</th><th>Length, ft</th><th>Inside angle at its end, °</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td><input type="number" min={1} max={1000} step={0.5} value={r.length} aria-label={`Side ${i + 1} length`}
                onChange={(e) => set(i, "length", e.target.valueAsNumber)} /></td>
              <td><input type="number" min={1} max={359} step={0.5} value={r.angleEnd} aria-label={`Angle at end of side ${i + 1}`}
                onChange={(e) => set(i, "angleEnd", e.target.valueAsNumber)} /></td>
              <td><button type="button" className={styles.link} disabled={rows.length <= 3}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.sidesBar}>
        <button type="button" className={styles.tool} disabled={rows.length >= 50}
          onClick={() => setRows([...rows, { length: 10, angleEnd: 90 }])}>Add side</button>
        {fromDrawing && (
          <button type="button" className={styles.tool}
            onClick={() => setRows(toRows(fromDrawing.lengths, fromDrawing.angles))}>Copy from drawing</button>
        )}
        <span className={ok ? styles.okText : styles.errText} aria-live="polite">
          {!angleOk
            ? `Angles add up to ${fmt(walk.angleSum)}°; ${rows.length} sides need ${walk.angleNeed}°.`
            : !closes
              ? `The sides do not meet: ${fmt(walk.gap, 2)} ft gap (allowed 0.1 ft).`
              : shapeProblem ?? `Closes (gap ${fmt(walk.gap, 2)} ft).`}
        </span>
        <span className={styles.muted}>Tip: an L-shape has one 270° corner.</span>
        <button type="button" className={styles.save} disabled={!ok}
          onClick={() => onApply(walk.pts, lengths, angles)}>Make plot</button>
      </div>
    </div>
  );
}
