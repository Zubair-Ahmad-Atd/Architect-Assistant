"use client";
// Phase 6, step 6: choose the number of floors (up to what the rules allow) and the use of
// each floor. Going past the limit is stopped here with the clause, and the server refuses it too.

import { useState } from "react";

import {
  DEFAULT_BEDROOMS, floorName, limitMessage, maxFloorsNow, saveProblems, setFloor, setFloorCount,
  type Use,
} from "@/lib/phase6/brief";
import RoomList from "./RoomList";
import SaveBar from "./SaveBar";
import type { BriefState } from "./useBrief";
import styles from "./brief.module.css";

export default function FloorsStep({ state }: { state: BriefState }) {
  const { answer, brief, update } = state;
  const [stopped, setStopped] = useState<string | null>(null);
  if (!brief || !answer) return <p className={styles.muted}>{state.error ?? "Loading…"}</p>;
  const limit = answer.floor_limit;
  const max = maxFloorsNow(limit, brief);
  const n = brief.floors.length;

  function more() {
    if (!brief || !answer) return;
    if (n + 1 > max) {
      setStopped(limitMessage(limit, brief));
      return;
    }
    setStopped(null);
    update((b) => setFloorCount(b, n + 1));
  }
  function fewer() {
    setStopped(null);
    update((b) => setFloorCount(b, Math.max(1, n - 1)));
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="limit-h">
        <h3 id="limit-h">How many floors</h3>
        <p className={limit.known ? styles.notice : styles.warn}>
          {limit.text}{limit.assumed ? " (This rule is marked for checking.)" : ""}
        </p>
        <div className={styles.counterRow}>
          <button type="button" className={styles.round} aria-label="Remove the top floor" disabled={n <= 1} onClick={fewer}>−</button>
          <output className={styles.count} aria-live="polite">{n}</output>
          <button type="button" className={styles.round} aria-label="Add a floor on top" onClick={more}>+</button>
          <span className={styles.muted}>
            floor{n === 1 ? "" : "s"} (ground{n > 1 ? ` + ${n - 1}` : " only"}){limit.known ? `, up to ${max} now` : ""}
            {brief.household.floor_later ? ", plus one later" : ""}
          </span>
        </div>
        {(stopped || answer.too_many_floors) && (
          <p className={styles.stop} role="alert">
            <strong>Not allowed.</strong> {stopped ?? answer.too_many_floors?.reason}
          </p>
        )}
        <label className={styles.check}>
          <input type="checkbox" checked={brief.household.floor_later}
            onChange={(e) => update((b) => ({ ...b, household: { ...b.household, floor_later: e.target.checked } }))} />
          We will add one more floor later (it has to be allowed too)
        </label>
      </section>

      <section className={styles.card} aria-labelledby="uses-h">
        <h3 id="uses-h">What each floor is for</h3>
        <div className={styles.floorList}>
          {[...brief.floors].reverse().map((f) => (
            <label key={f.level} className={styles.floorRow}>
              <span className={styles.floorName}>{floorName(f.level)}</span>
              <select value={f.use} onChange={(e) => {
                const use = e.target.value as Use;
                update((b) => setFloor(b, f.level, { use, bedrooms: f.bedrooms || DEFAULT_BEDROOMS[use] }));
              }}>
                {(Object.keys(answer.options.uses) as Use[]).map((u) => <option key={u} value={u}>{answer.options.uses[u]}</option>)}
              </select>
              <span className={styles.muted}>{f.bedrooms} bedroom{f.bedrooms === 1 ? "" : "s"}{f.extras.length ? `, ${f.extras.length} extra${f.extras.length === 1 ? "" : "s"}` : ""}</span>
            </label>
          ))}
        </div>
        <p className={styles.muted}>
          Family floor: kitchen, lounge, bedrooms with baths. Parents&apos; floor: sitting room, kitchenette, bedrooms.
          Rental portion: its own lounge, kitchen and entrance. Bedrooms and extras are set in the Needs step.
        </p>
      </section>

      <RoomList rooms={answer.rooms} compact />
      <SaveBar state={state} problems={saveProblems(brief, limit)} />
    </div>
  );
}
