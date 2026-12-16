"use client";
// Phase 6, step 7: the needs form. + and − buttons for people, cars and bedrooms per floor,
// ticks for elderly / disabled / a floor later, extras per floor, and a text box that fills
// the form (English or Roman Urdu). The form is the main path; the text only fills it.

import { useState } from "react";

import {
  clamp, floorName, saveProblems, setFloor, toggle,
  type Extra,
} from "@/lib/phase6/brief";
import Counter from "./Counter";
import RoomList from "./RoomList";
import SaveBar from "./SaveBar";
import type { BriefState } from "./useBrief";
import styles from "./brief.module.css";

const EXAMPLE = "Hum 6 log hain, 2 gariyan. Neeche ammi abbu ke liye 2 kamre, upar hamare liye 3 kamre aur study. " +
  "Namaz ka kamra bhi. Budget 3 crore, modern.";

export default function NeedsStep({ state }: { state: BriefState }) {
  const { answer, brief, update, busy, questions, warnings } = state;
  const [text, setText] = useState("");
  if (!brief || !answer) return <p className={styles.muted}>{state.error ?? "Loading…"}</p>;
  const hh = brief.household;
  const opts = answer.options;
  const setHH = (patch: Partial<typeof hh>) => update((b) => ({ ...b, household: { ...b.household, ...patch } }));

  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="text-h">
        <h3 id="text-h">Describe your needs (optional)</h3>
        <p className={styles.muted}>
          Type in English or Roman Urdu, then press the button. It fills the form below; you check it and save.
          {answer.reader === "llm" ? " The AI reader is on." : " This works without any AI key."}
        </p>
        <textarea className={styles.textarea} rows={4} maxLength={4000} value={text} placeholder={EXAMPLE}
          onChange={(e) => setText(e.target.value)} aria-label="Describe your needs" />
        <div className={styles.row}>
          <button type="button" className={styles.btn} disabled={!text.trim() || busy === "read"}
            onClick={() => state.fillFromText(text)}>
            {busy === "read" ? "Reading…" : "Fill the form from this text"}
          </button>
          <button type="button" className={styles.link} onClick={() => setText(EXAMPLE)}>Use an example</button>
          <span className={styles.muted}>{text.length} / 4000</span>
        </div>
        {warnings.map((w, i) => <p key={i} className={styles.warn} role="alert">{w}</p>)}
        {questions.length > 0 && (
          <div className={styles.questions}>
            <strong>Please answer in the form:</strong>
            <ul>{questions.map((q) => <li key={q.field}>{q.question}</li>)}</ul>
          </div>
        )}
      </section>

      <section className={styles.card} aria-labelledby="family-h">
        <h3 id="family-h">Family</h3>
        <div className={styles.counters}>
          <Counter label="People living here" value={hh.members} min={1} max={30} onChange={(n) => setHH({ members: n })} />
          <Counter label="Cars to park" value={hh.cars} min={0} max={6} onChange={(n) => setHH({ cars: n })}
            hint={hh.cars ? `Car porch ${10 * hh.cars} × 18 ft` : undefined} />
        </div>
        <label className={styles.check}>
          <input type="checkbox" checked={hh.elderly} onChange={(e) => setHH({ elderly: e.target.checked })} />
          An elderly person lives here
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={hh.disabled} onChange={(e) => setHH({ disabled: e.target.checked })} />
          Someone uses a wheelchair or cannot climb stairs
        </label>
        {(hh.elderly || hh.disabled) && (
          <p className={styles.notice}>Adds a ground-floor bedroom with an accessible bath, a ramp at the entrance, and room for a lift.</p>
        )}
        <label className={styles.check}>
          <input type="checkbox" checked={hh.floor_later} onChange={(e) => setHH({ floor_later: e.target.checked })} />
          We will add one more floor later
        </label>
      </section>

      {brief.floors.map((f) => (
        <section key={f.level} className={styles.card} aria-labelledby={`floor-${f.level}`}>
          <h3 id={`floor-${f.level}`}>{floorName(f.level)} <span className={styles.tag}>{opts.uses[f.use]}</span></h3>
          <Counter label="Bedrooms (each with a bath)" value={f.bedrooms} min={0} max={8}
            onChange={(n) => update((b) => setFloor(b, f.level, { bedrooms: clamp(n, 0, 8) }))} />
          <div className={styles.chips} role="group" aria-label={`Extras on the ${floorName(f.level).toLowerCase()}`}>
            {(Object.keys(opts.extras) as Extra[]).map((e) => (
              <button key={e} type="button" aria-pressed={f.extras.includes(e)}
                className={`${styles.chip} ${f.extras.includes(e) ? styles.chipOn : ""}`}
                onClick={() => update((b) => setFloor(b, f.level, { extras: toggle(f.extras, e) }))}>
                {f.extras.includes(e) ? "✓ " : "+ "}{opts.extras[e]}
              </button>
            ))}
          </div>
        </section>
      ))}
      <p className={styles.muted}>To add a floor or change what a floor is for, open the Floors step.</p>

      <RoomList rooms={answer.rooms} />
      <SaveBar state={state} problems={saveProblems(brief, answer.floor_limit)} />
    </div>
  );
}
