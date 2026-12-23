"use client";
// A length box. The value is always kept in feet; it is typed in metres when only metres are
// shown, and in feet otherwise (with the metre value beside it when both are shown).
// Only a real number is sent: typing "-" or "" is allowed while editing and is not sent.

import { useEffect, useState } from "react";

import { fmt } from "@/lib/plot/geometry";
import { inputUnit, toFt, toM, type Units } from "@/lib/plot/units";
import styles from "./plot.module.css";

export default function LenInput({ label, units, value, min, max, step, placeholder, onChange }: {
  label: string; units: Units; value: number | undefined; min: number; max: number; step?: number;
  placeholder?: number; onChange: (ft: number | undefined) => void;
}) {
  const unit = inputUnit(units);
  const show = (ft: number | undefined) =>
    ft === undefined ? "" : String(unit === "m" ? Math.round(toM(ft) * 100) / 100 : Math.round(ft * 100) / 100);
  const shown = show(value);
  const [text, setText] = useState(shown);
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setText(shown); }, [shown, focus]);

  const send = (t: string) => {
    if (t === shown) return;
    if (t.trim() === "") { if (placeholder !== undefined) onChange(undefined); return; }
    const typed = Number(t);
    if (!Number.isFinite(typed)) return;
    const ft = unit === "m" ? toFt(typed) : typed;
    onChange(Math.min(max, Math.max(min, ft)));
  };
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}<span className={styles.unit}>{unit}</span></span>
      <span className={styles.lenRow}>
        <input type="number" step={step ?? (unit === "m" ? 0.1 : 0.5)}
          min={unit === "m" ? Math.round(toM(min) * 100) / 100 : min} max={unit === "m" ? Math.round(toM(max) * 100) / 100 : max}
          value={focus ? text : shown} placeholder={placeholder !== undefined ? show(placeholder) : undefined}
          onFocus={() => { setFocus(true); setText(shown); }}
          onChange={(ev) => setText(ev.target.value)}
          onBlur={() => { setFocus(false); send(text); }}
          onKeyDown={(ev) => { if (ev.key === "Enter") { send(text); (ev.target as HTMLInputElement).blur(); } }} />
        {units === "both" && value !== undefined && <span className={styles.lenAlt}>{fmt(toM(value), 2)} m</span>}
      </span>
    </label>
  );
}
