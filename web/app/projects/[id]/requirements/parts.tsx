"use client";
// Small parts shared by the three requirements steps.

import { useEffect, useState } from "react";

import {
  floorName, progress, saveProblems, shortName, useColour, useLabel,
  type Catalogue, type Floor,
} from "@/lib/requirements/requirements";
import type { ReqState } from "./useRequirements";
import styles from "./requirements.module.css";

/** A number with − and + and a box you can type in. Empty means "not given" when allowEmpty. */
export function Stepper({ value, min, max, onChange, label, small, allowEmpty, step = 1 }: {
  value: number | null; min: number; max: number; onChange: (n: number | null) => void; label: string;
  small?: boolean; allowEmpty?: boolean; step?: number;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => setText(value == null ? "" : String(value)), [value]);
  const commit = (raw: string) => {
    if (raw.trim() === "") { if (allowEmpty) onChange(null); else setText(String(value ?? min)); return; }
    const n = Number(raw);
    if (!Number.isFinite(n)) { setText(value == null ? "" : String(value)); return; }
    onChange(Math.min(max, Math.max(min, Math.round(n))));
  };
  const v = value ?? min;
  return (
    <span className={`${styles.stepper} ${small ? styles.stepperSm : ""}`}>
      <button type="button" aria-label={`Less: ${label}`} disabled={value != null && v <= min}
        onClick={() => onChange(Math.max(min, (value ?? min + step) - step))}>−</button>
      <input inputMode="numeric" aria-label={label} value={text}
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") commit((e.target as HTMLInputElement).value); }} />
      <button type="button" aria-label={`More: ${label}`} disabled={value != null && v >= max}
        onClick={() => onChange(Math.min(max, (value == null ? min : v + step)))}>+</button>
    </span>
  );
}

/** The three-part flow, so the owner always sees where they are. */
export function FlowBar({ at }: { at: 1 | 2 | 3 }) {
  const parts = ["Floors and uses", "Spaces on each floor", "People and machines"];
  return (
    <div className={styles.flow} aria-label="Requirements in three parts">
      {parts.map((p, i) => (
        <span key={p} style={{ display: "contents" }}>
          {i > 0 && <span className={styles.flowArrow}>→</span>}
          <span className={`${styles.flowStep} ${i + 1 === at ? styles.flowOn : ""} ${i + 1 < at ? styles.flowDone : ""}`}>
            <b>{i + 1 < at ? "✓" : i + 1}</b>{p}
          </span>
        </span>
      ))}
    </div>
  );
}

export function LevelDot({ floor }: { floor: Floor }) {
  return <span className={styles.levelDot} style={{ background: useColour(floor.use) }}>{shortName(floor.level)}</span>;
}

/** Left column: every floor, top floor first, with a tick when that part is done. */
export function FloorPicker({ cat, floors, current, onPick, part }: {
  cat: Catalogue; floors: Floor[]; current: number; onPick: (level: number) => void; part: "spaces" | "load";
}) {
  return (
    <nav className={styles.picker} aria-label="Floors">
      {[...floors].reverse().map((f) => {
        const done = progress(f)[part];
        return (
          <button key={f.level} type="button" className={`${styles.pick} ${f.level === current ? styles.pickOn : ""}`}
            aria-current={f.level === current ? "true" : undefined} onClick={() => onPick(f.level)}>
            <LevelDot floor={f} />
            <span style={{ minWidth: 0 }}>
              <span className={styles.pickName}>{floorName(f.level)}</span>
              <span className={styles.pickUse}>{useLabel(cat, f)}</span>
            </span>
            <span className={`${styles.tick} ${done ? styles.tickOn : ""}`} aria-label={done ? "done" : "not done"}>{done ? "✓" : ""}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function SaveBar({ state, label }: { state: ReqState; label: string }) {
  const { busy, error, status, dirty, answer, req } = state;
  const problems = req ? saveProblems(req) : [];
  return (
    <>
      {problems.map((p, i) => <p key={i} className={styles.warn}>{p}</p>)}
      <div className={styles.saveBar}>
        <button type="button" className={styles.save} disabled={busy === "save" || problems.length > 0 || !req}
          onClick={state.save}>
          {busy === "save" ? "Saving…" : label}
        </button>
        {status && <span className={styles.ok} role="status">✓ {status}</span>}
        {!status && dirty && <span className={styles.muted}>Changes not saved yet</span>}
        {!dirty && !status && answer?.saved_at && (
          <span className={styles.muted}>Saved {new Date(answer.saved_at).toLocaleString()}</span>
        )}
        <span className={styles.spacer} />
        {error && <span className={styles.error} role="alert">{error}</span>}
      </div>
    </>
  );
}

export function Loading({ state }: { state: ReqState }) {
  return <p className={styles.muted}>{state.error ?? "Loading…"}</p>;
}
