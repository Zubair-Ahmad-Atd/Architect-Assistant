"use client";
// Requirements, part 1: how many floors (and basements), and what each floor is for.
// One dropdown per floor with 15 uses plus "something else" (type it), and a text box that fills
// the floors from plain words. City rules never stop the owner here; they only give advice.

import { useState } from "react";

import {
  applyBuildingRead, copyFloor, floorName, levelsAbove, mapFloor, MAX_BASEMENTS, MAX_FLOORS_ABOVE,
  readBuildingText, setShape, setUse, shortName, useColour, useLabel,
} from "@/lib/requirements/requirements";
import { FlowBar, LevelDot, Loading, SaveBar, Stepper } from "./parts";
import type { ReqState } from "./useRequirements";
import styles from "./requirements.module.css";

const QUICK = [
  { label: "Ground only", n: 1 }, { label: "G+1", n: 2 }, { label: "G+2", n: 3 }, { label: "G+3", n: 4 },
  { label: "G+4", n: 5 }, { label: "5 floors", n: 5 }, { label: "10 floors", n: 10 }, { label: "15 floors", n: 15 },
  { label: "20 floors", n: 20 },
].filter((q, i, a) => a.findIndex((x) => x.n === q.n) === i);

const EXAMPLE = "Basement parking, ground floor shops, 1st floor software house, 2nd floor clinic, 3rd to 6th floor flats";

export default function FloorsUsesStep({ state }: { state: ReqState }) {
  const { catalogue: cat, req, answer, update } = state;
  const [text, setText] = useState("");
  const [readNote, setReadNote] = useState("");
  if (!cat || !req || !answer) return <Loading state={state} />;
  const rules = answer.rules;
  const top = [...req.floors].reverse();
  const tight = req.floors.length > 14;
  const stackFloor = (f: (typeof req.floors)[number]) => (
    <div key={f.level} className={`${styles.stackFloor} ${f.level < 0 ? styles.stackBelow : ""}`}
      style={{ background: useColour(f.use), minHeight: tight ? 14 : 24, fontSize: tight ? 10 : 12 }}
      title={`${floorName(f.level)}: ${useLabel(cat, f)}`}>
      <b>{shortName(f.level)}</b>{f.use ? useLabel(cat, f) : "—"}
    </div>
  );

  function fill() {
    if (!cat) return;
    const read = readBuildingText(cat, text);
    if (read.uses.size === 0 && read.floors_above == null && read.basements == null) {
      setReadNote("We could not find floors or uses in this text. Try words like “ground floor parking, 1st floor clinic”.");
      return;
    }
    update((r) => ({ ...applyBuildingRead(cat, r, read), description: text.slice(0, 4000) }));
    setReadNote(`Filled ${read.uses.size} floor${read.uses.size === 1 ? "" : "s"} from your text. Check them below.`);
  }

  return (
    <div className={styles.wrap}>
      <FlowBar at={1} />

      <section className={styles.card} aria-labelledby="tall-h">
        <div className={styles.cardHead}>
          <div>
            <h3 id="tall-h">How many floors do you want?</h3>
            <p className={styles.sub}>Count the ground floor as one. A ground-only house is 1; ground + 4 is 5.</p>
          </div>
        </div>
        <div className={styles.chips} role="group" aria-label="Quick choices">
          {QUICK.map((q) => (
            <button key={q.label} type="button" className={`${styles.chip} ${req.floors_above === q.n ? styles.chipOn : ""}`}
              onClick={() => update((r) => setShape(r, q.n, r.basements))}>{q.label}</button>
          ))}
        </div>
        <div className={styles.tall}>
          <div className={styles.numBox}>
            <span className={styles.numLabel}>Floors above the ground (with ground)</span>
            <Stepper label="Floors above the ground" value={req.floors_above} min={1} max={MAX_FLOORS_ABOVE}
              onChange={(n) => update((r) => setShape(r, n ?? 1, r.basements))} />
          </div>
          <div className={styles.numBox}>
            <span className={styles.numLabel}>Basements</span>
            <Stepper label="Basements" value={req.basements} min={0} max={MAX_BASEMENTS}
              onChange={(n) => update((r) => setShape(r, r.floors_above, n ?? 0))} />
          </div>
          <p className={styles.muted}>Total: <b>{req.floors.length}</b> level{req.floors.length === 1 ? "" : "s"}</p>
        </div>
        {rules.known && rules.text && <p className={rules.over ? styles.warn : styles.info}>ⓘ {rules.text}</p>}
      </section>

      <section className={styles.card} aria-labelledby="say-h">
        <div>
          <h3 id="say-h">Tell us in your own words <span className={styles.muted}>(optional)</span></h3>
          <p className={styles.sub}>Write it in English or Roman Urdu and press the button. It fills the floors below; you can change anything after.</p>
        </div>
        <textarea className={styles.textarea} rows={3} maxLength={4000} value={text} placeholder={EXAMPLE}
          onChange={(e) => setText(e.target.value)} aria-label="Describe your building" />
        <div className={styles.row}>
          <button type="button" className={`${styles.btn} ${styles.btnDark}`} disabled={!text.trim()} onClick={fill}>Fill the floors from this text</button>
          <button type="button" className={styles.link} onClick={() => setText(EXAMPLE)}>Use an example</button>
          {readNote && <span className={styles.muted} role="status">{readNote}</span>}
        </div>
      </section>

      <section className={styles.card} aria-labelledby="uses-h">
        <div>
          <h3 id="uses-h">What do you want on each floor?</h3>
          <p className={styles.sub}>Pick a use for every floor. Not in the list? Choose “Something else” and type it. Use “Copy up” when many floors are the same.</p>
        </div>
        <div className={styles.two}>
          <div className={styles.floorTable} role="table" aria-label="Use of each floor">
            {top.map((f) => (
              <div key={f.level} className={styles.floorRow} role="row">
                <span className={styles.levelTag} role="cell"><LevelDot floor={f} />{floorName(f.level)}</span>
                <span role="cell">
                  <select className={styles.select} style={{ width: "100%" }} aria-label={`Use of the ${floorName(f.level)}`}
                    value={f.use ?? ""} onChange={(e) => update((r) => setUse(cat, r, f.level, e.target.value || null, f.use_name))}>
                    <option value="">Choose a use…</option>
                    {cat.uses.map((u) => <option key={u.key} value={u.key}>{u.icon} {u.name}</option>)}
                  </select>
                </span>
                <span role="cell">
                  {f.use === "other" ? (
                    <input className={styles.input} style={{ width: "100%" }} maxLength={80} placeholder="What is this floor for?"
                      aria-label={`What the ${floorName(f.level)} is for`} value={f.use_name}
                      onChange={(e) => update((r) => mapFloor(r, f.level, (x) => ({ ...x, use_name: e.target.value })))} />
                  ) : (
                    <span className={styles.muted}>
                      {f.use ? `${f.spaces.filter((s) => s.count > 0).length} spaces suggested` : ""}
                    </span>
                  )}
                </span>
                <span className={styles.rowTools} role="cell">
                  {f.level > -req.basements && (
                    <button type="button" className={styles.btn} title="Make this floor the same as the one below"
                      onClick={() => update((r) => copyFloor(r, f.level - 1, [f.level]))}>Same as below</button>
                  )}
                  {f.use && levelsAbove(req, f.level).length > 0 && (
                    <button type="button" className={styles.btn} title="Copy this floor to every floor above it"
                      onClick={() => update((r) => copyFloor(r, f.level, levelsAbove(r, f.level)))}>Copy up ↑</button>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className={styles.stackBox} aria-label="Your building">
            <span className={styles.numLabel}>Your building</span>
            <div className={styles.stack}>
              {top.filter((f) => f.level >= 0).map((f) => stackFloor(f))}
            </div>
            <div className={styles.stackBase} title="Ground line" />
            {req.basements > 0 && (
              <div className={`${styles.stack} ${styles.stackUnder}`}>
                {top.filter((f) => f.level < 0).map((f) => stackFloor(f))}
              </div>
            )}
            <span className={styles.legend}>The brown line is the ground. Colours match the dropdowns.</span>
          </div>
        </div>
      </section>

      <SaveBar state={state} label="Save floors and uses" />
    </div>
  );
}
