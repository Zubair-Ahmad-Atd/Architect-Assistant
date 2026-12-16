"use client";
// Phase 8: the five plan options side by side. Each card shows the plan of the chosen floor,
// its four scores, the weighted total and the first cost estimate. Moving a weight slider
// re-orders the cards at once (same sum as the server). The floor switcher changes every card
// together, so the same floor can be compared across options.

import { useMemo, useState } from "react";

import { FLOOR_LABEL } from "@/lib/phase5/plan";
import {
  CRITERIA, CRITERION_HINT, CRITERION_LABEL, DEFAULT_WEIGHTS, floorDrawing, floorsOf, pkr, rankOptions,
  type LayoutOption, type Weights,
} from "@/lib/phase8/layout";
import styles from "./generate.module.css";

type Props = {
  options: LayoutOption[];
  weights: Weights;
  onWeights: (w: Weights) => void;
  onChoose: (o: LayoutOption) => void;
  choosing: string | null;
};

export default function OptionsView({ options, weights, onWeights, onChoose, choosing }: Props) {
  const floors = useMemo(() => floorsOf(options), [options]);
  const [level, setLevel] = useState(floors[0] ?? 0);
  const ranked = useMemo(() => rankOptions(options, weights), [options, weights]);

  return (
    <div className={styles.options}>
      <div className={styles.controls}>
        <fieldset className={styles.weights}>
          <legend className={styles.legend}>What matters most to you</legend>
          {CRITERIA.map((k) => (
            <label key={k} className={styles.slider} title={CRITERION_HINT[k]}>
              <span className={styles.sliderName}>{CRITERION_LABEL[k]}</span>
              <input type="range" min={0} max={100} step={5} value={weights[k]}
                aria-label={`${CRITERION_LABEL[k]} weight`}
                onChange={(e) => onWeights({ ...weights, [k]: Number(e.target.value) })} />
              <span className={styles.sliderVal}>{weights[k]}</span>
            </label>
          ))}
          <button type="button" className={styles.link} onClick={() => onWeights({ ...DEFAULT_WEIGHTS })}>
            Reset to 30 / 25 / 25 / 20
          </button>
        </fieldset>
        <div className={styles.floors} role="group" aria-label="Floor">
          {floors.map((lv) => (
            <button key={lv} type="button" aria-pressed={lv === level}
              className={`${styles.floorBtn} ${lv === level ? styles.floorOn : ""}`}
              onClick={() => setLevel(lv)}>
              {FLOOR_LABEL(lv)} floor
            </button>
          ))}
        </div>
      </div>

      <ol className={styles.cards}>
        {ranked.map((o) => (
          <li key={o.id} className={`${styles.card} ${o.chosen ? styles.chosen : ""}`}>
            <div className={styles.cardHead}>
              <span className={styles.rank}>#{o.rank}</span>
              <h3 className={styles.cardTitle}>Option {o.label}</h3>
              <span className={styles.total} title="Weighted total out of 100">{Math.round(o.total)}</span>
            </div>
            <p className={styles.variant}>{o.variant_label ?? o.variant}</p>
            <FloorPlan option={o} level={level} />
            <dl className={styles.scores}>
              {CRITERIA.map((k) => (
                <div key={k} className={styles.scoreRow}>
                  <dt>{CRITERION_LABEL[k]}</dt>
                  <dd>
                    <span className={styles.bar}><span className={styles.barFill} style={{ width: `${o.scores[k]}%` }} /></span>
                    <span className={styles.scoreNum}>{Math.round(o.scores[k])}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className={styles.cost}>
              About {pkr(o.cost_pkr)}
              {o.detail.cost_basis === "rooms_only" ? " (no budget given)" : ""}
            </p>
            <p className={o.detail.check.passed ? styles.pass : styles.fail}>
              {o.detail.check.passed ? "Passes the city rules check" : `Fails ${o.detail.check.failed_rules.length} rules`}
              {!o.detail.check.passed && o.detail.advice?.some((a) => a.startsWith("fails the rules check"))
                ? " (advice only, for now)" : ""}
            </p>
            {o.detail.advice?.length ? (
              <details className={styles.advice}>
                <summary>Things to know ({o.detail.advice.length})</summary>
                <ul>{o.detail.advice.map((a) => <li key={a}>{a}</li>)}</ul>
              </details>
            ) : null}
            <button type="button" className={styles.choose} disabled={o.chosen || choosing !== null}
              onClick={() => onChoose(o)}>
              {o.chosen ? "Chosen" : choosing === o.id ? "Saving…" : "Use this option"}
            </button>
          </li>
        ))}
      </ol>
      <p className={styles.muted}>
        Cost is a first estimate from assumed rates, for comparing options only. Columns (black squares) come
        from the structure grid; blue dots are the toilet drain stacks that line up on every floor.
      </p>
    </div>
  );
}

function FloorPlan({ option, level }: { option: LayoutOption; level: number }) {
  const d = useMemo(() => floorDrawing(option, level), [option, level]);
  const hasFloor = option.plan.floors.some((f) => f.level === level);
  if (!hasFloor) return <div className={styles.noFloor}>No {FLOOR_LABEL(level).toLowerCase()} floor</div>;
  const { x, y, w, h } = d.view;
  const fs = Math.max(0.9, Math.min(w, h) / 22);
  return (
    <svg className={styles.plan} viewBox={`${x} ${y} ${w} ${h}`} role="img"
      aria-label={`Option ${option.label}, ${FLOOR_LABEL(level)} floor plan`}>
      {d.open.map((s, i) => (
        <rect key={`o${i}`} x={s.x} y={s.y} width={s.w} height={s.h} fill="#eef6e8" />
      ))}
      {d.airwell && (
        <rect x={d.airwell.x} y={d.airwell.y} width={d.airwell.w} height={d.airwell.h}
          fill="#fff" stroke="#7a8a99" strokeWidth={0.15} strokeDasharray="0.6 0.4" />
      )}
      {d.rooms.map((r) => (
        <g key={r.id}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} stroke="#33373d" strokeWidth={0.3} />
          {r.w > 3 && r.h > 2.5 && (
            <text x={r.x + r.w / 2} y={r.y + r.h / 2} fontSize={Math.min(fs, r.w / 6)} textAnchor="middle"
              className={styles.roomText}>
              <tspan x={r.x + r.w / 2} dy="-0.2em">{r.name}</tspan>
              <tspan x={r.x + r.w / 2} dy="1.2em" className={styles.roomSize}>{r.size}</tspan>
            </text>
          )}
        </g>
      ))}
      {d.doors.map((dr, i) => (
        <line key={`d${i}`} x1={dr.x1} y1={dr.y1} x2={dr.x2} y2={dr.y2}
          stroke={dr.main ? "#c8371e" : "#ffffff"} strokeWidth={dr.main ? 0.7 : 0.55} />
      ))}
      {d.columns.map((c, i) => (
        <rect key={`c${i}`} x={c.x - 0.375} y={c.y - 0.5} width={0.75} height={1} fill="#16181b" />
      ))}
      {d.stacks.map((s, i) => <circle key={`s${i}`} cx={s.x} cy={s.y} r={0.45} fill="#1d6fc0" />)}
    </svg>
  );
}
