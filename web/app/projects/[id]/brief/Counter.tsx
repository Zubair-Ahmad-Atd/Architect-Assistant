"use client";
// A number with − and + buttons (the needs form).

import styles from "./brief.module.css";

type Props = {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (n: number) => void;
  hint?: string;
};

export default function Counter({ label, value, min, max, onChange, hint }: Props) {
  const v = value ?? null;
  return (
    <div className={styles.counter}>
      <span className={styles.counterLabel}>{label}</span>
      <div className={styles.counterRow}>
        <button type="button" className={styles.round} aria-label={`Fewer: ${label}`}
          disabled={v != null && v <= min} onClick={() => onChange(Math.max(min, (v ?? min + 1) - 1))}>−</button>
        <output className={styles.count} aria-live="polite">{v ?? "?"}</output>
        <button type="button" className={styles.round} aria-label={`More: ${label}`}
          disabled={v != null && v >= max} onClick={() => onChange(Math.min(max, (v ?? min - 1) + 1))}>+</button>
      </div>
      {hint && <span className={styles.muted}>{hint}</span>}
    </div>
  );
}
