"use client";
// Requirements, part 2: the spaces on each floor. The floor's use brings its usual spaces as a
// tick list (with counts and sizes). The owner can add any space from the full list, type their
// own, or write a line like "3 cabins, a podcast room" and press Add.

import { useEffect, useState } from "react";

import {
  allSpaces, copyFloor, findCatSpace, floorName, fmt, fromCatSpace, levelsAbove, mapFloor, readSpacesText,
  setUse, upsertSpace, useColour, useLabel, useOf,
  type Floor, type Space,
} from "@/lib/requirements/requirements";
import { FloorPicker, FlowBar, LevelDot, Loading, SaveBar, Stepper } from "./parts";
import type { ReqState } from "./useRequirements";
import styles from "./requirements.module.css";

export default function SpacesStep({ state }: { state: ReqState }) {
  const { catalogue: cat, req, answer, update } = state;
  const [level, setLevel] = useState<number | null>(null);
  const [pick, setPick] = useState("");
  const [typed, setTyped] = useState("");
  const [copyTo, setCopyTo] = useState("");
  const [note, setNote] = useState("");

  // Start on the lowest floor that has a use but no spaces yet, else the ground floor.
  useEffect(() => {
    if (!req || level != null) return;
    const first = req.floors.find((f) => f.use && !f.spaces.length) ?? req.floors.find((f) => f.level === 0) ?? req.floors[0];
    setLevel(first.level);
  }, [req, level]);

  if (!cat || !req || !answer) return <Loading state={state} />;
  const f = req.floors.find((x) => x.level === level) ?? req.floors.find((x) => x.level === 0)!;
  const use = useOf(cat, f.use);
  const sum = answer.summary.floors.find((x) => x.level === f.level);
  const setFloor = (fn: (x: Floor) => Floor) => update((r) => mapFloor(r, f.level, fn));
  const setSpaces = (fn: (list: Space[]) => Space[]) => setFloor((x) => ({ ...x, spaces: fn(x.spaces) }));
  const suggestedKeys = new Set(use?.spaces.map((s) => s.key) ?? []);
  const extra = f.spaces.map((s, i) => ({ s, i })).filter(({ s }) => !s.key || !suggestedKeys.has(s.key));
  const idx = req.floors.findIndex((x) => x.level === f.level);
  const above = req.floors[idx + 1];

  function goTo(lv: number) { setLevel(lv); setTyped(""); setPick(""); setNote(""); setCopyTo(""); }

  function addPicked() {
    if (!cat || !pick) return;
    const c = findCatSpace(cat, pick);
    if (c) setSpaces((list) => upsertSpace(list, fromCatSpace(c, c.unit === "room" ? 1 : c.count || 1)));
    setPick("");
  }
  function addTyped() {
    if (!cat) return;
    const found = readSpacesText(cat, f.use, typed);
    if (!found.length) return;
    setSpaces((list) => found.reduce(upsertSpace, list));
    setNote(`Added ${found.map((s) => `${s.count} × ${s.name}`).join(", ")}.`);
    setTyped("");
  }
  function doCopy() {
    if (!copyTo) return;
    const to = copyTo === "above" ? levelsAbove(req!, f.level) : [Number(copyTo)];
    update((r) => copyFloor(r, f.level, to));
    setNote(`Copied to ${to.length === 1 ? floorName(to[0]) : `${to.length} floors`}.`);
    setCopyTo("");
  }

  const pct = sum?.available_sqft ? Math.min(100, (sum.gross_sqft / sum.available_sqft) * 100) : null;
  const over = !!(sum?.available_sqft && sum.gross_sqft > sum.available_sqft * 1.02);

  return (
    <div className={styles.wrap}>
      <FlowBar at={2} />
      <div className={styles.split}>
        <FloorPicker cat={cat} floors={req.floors} current={f.level} onPick={goTo} part="spaces" />

        <div className={styles.wrap} style={{ maxWidth: "none" }}>
          <section className={styles.card} aria-labelledby="floor-h">
            <div className={styles.floorHead}>
              <div className={styles.floorTitle}>
                <LevelDot floor={f} />
                <div>
                  <h3 id="floor-h">{floorName(f.level)}</h3>
                  <span className={styles.badge} style={{ background: useColour(f.use) }}>{use?.icon} {useLabel(cat, f)}</span>
                </div>
              </div>
              <div className={styles.row}>
                <select className={styles.select} aria-label="Change the use of this floor" value={f.use ?? ""}
                  onChange={(e) => update((r) => setUse(cat, r, f.level, e.target.value || null, f.use_name))}>
                  <option value="">Choose a use…</option>
                  {cat.uses.map((u) => <option key={u.key} value={u.key}>{u.icon} {u.name}</option>)}
                </select>
                <select className={styles.select} aria-label="Copy this floor to" value={copyTo} onChange={(e) => setCopyTo(e.target.value)}>
                  <option value="">Copy this floor to…</option>
                  {levelsAbove(req, f.level).length > 0 && <option value="above">Every floor above</option>}
                  {req.floors.filter((x) => x.level !== f.level).map((x) => <option key={x.level} value={x.level}>{floorName(x.level)}</option>)}
                </select>
                <button type="button" className={styles.btn} disabled={!copyTo} onClick={doCopy}>Copy</button>
              </div>
            </div>

            {f.use === "other" && (
              <label className={styles.row}>
                <span className={styles.muted}>This floor is for</span>
                <input className={styles.input} maxLength={80} value={f.use_name} placeholder="e.g. printing press"
                  onChange={(e) => setFloor((x) => ({ ...x, use_name: e.target.value }))} />
              </label>
            )}

            {!use ? (
              <p className={styles.info}>Choose what this floor is for, and we will list the spaces it usually needs.</p>
            ) : use.spaces.length > 0 && (
              <div>
                <p className={styles.muted} style={{ marginBottom: 6 }}>
                  Usually needed for <b>{use.name}</b>. Tick what you want, then set how many and the size.
                </p>
                <table className={styles.items}>
                  <thead>
                    <tr><th className={styles.checkCell} aria-label="Wanted" /><th>Space</th><th>How many</th><th>Size of one (sq ft)</th><th className={styles.num}>Total sq ft</th></tr>
                  </thead>
                  <tbody>
                    {use.spaces.map((c) => {
                      const i = f.spaces.findIndex((s) => s.key === c.key);
                      const s = i >= 0 ? f.spaces[i] : null;
                      const on = !!s && s.count > 0;
                      return (
                        <tr key={c.key} className={on ? "" : styles.off}>
                          <td className={styles.checkCell}>
                            <input type="checkbox" checked={on} aria-label={c.name}
                              onChange={(e) => setSpaces((list) => e.target.checked
                                ? (s ? list.map((x, j) => (j === i ? { ...x, count: Math.max(1, x.count) } : x)) : [...list, fromCatSpace(c)])
                                : list.filter((x) => x.key !== c.key))} />
                          </td>
                          <td>{c.name}</td>
                          <td>
                            <Stepper small label={`How many: ${c.name}`} value={s?.count ?? 0} min={0} max={2000}
                              onChange={(n) => setSpaces((list) => (n ?? 0) === 0 ? list.filter((x) => x.key !== c.key)
                                : s ? list.map((x, j) => (j === i ? { ...x, count: n ?? 0 } : x)) : [...list, fromCatSpace(c, n ?? 1)])} />
                            {c.unit !== "room" && <span className={styles.unit}> {c.unit}s</span>}
                          </td>
                          <td>
                            <input className={`${styles.input} ${styles.small}`} inputMode="numeric" aria-label={`Size of one: ${c.name}`}
                              value={s?.area_sqft ?? c.area_sqft} disabled={!s}
                              onChange={(e) => {
                                const v = Math.min(100000, Number(e.target.value.replace(/[^0-9.]/g, "")) || 0);
                                setSpaces((list) => list.map((x, j) => (j === i ? { ...x, area_sqft: v } : x)));
                              }} />
                          </td>
                          <td className={styles.num}>{s ? fmt(s.count * s.area_sqft) : "–"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {extra.length > 0 && (
              <div>
                <p className={styles.muted} style={{ marginBottom: 6 }}>Added by you</p>
                <table className={styles.items}>
                  <thead><tr><th>Space</th><th>How many</th><th>Size of one (sq ft)</th><th className={styles.num}>Total sq ft</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {extra.map(({ s, i }) => (
                      <tr key={`${s.key ?? "own"}-${i}`}>
                        <td>
                          {s.key ? s.name : (
                            <input className={styles.input} maxLength={80} value={s.name} aria-label="Name of the space"
                              onChange={(e) => setSpaces((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                          )}
                        </td>
                        <td>
                          <Stepper small label={`How many: ${s.name}`} value={s.count} min={0} max={2000}
                            onChange={(n) => setSpaces((list) => list.map((x, j) => (j === i ? { ...x, count: n ?? 0 } : x)))} />
                        </td>
                        <td>
                          <input className={`${styles.input} ${styles.small}`} inputMode="numeric" aria-label={`Size of one: ${s.name}`}
                            value={s.area_sqft} onChange={(e) => {
                              const v = Math.min(100000, Number(e.target.value.replace(/[^0-9.]/g, "")) || 0);
                              setSpaces((list) => list.map((x, j) => (j === i ? { ...x, area_sqft: v } : x)));
                            }} />
                        </td>
                        <td className={styles.num}>{fmt(s.count * s.area_sqft)}</td>
                        <td><button type="button" className={styles.iconBtn} aria-label={`Remove ${s.name}`}
                          onClick={() => setSpaces((list) => list.filter((_, j) => j !== i))}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className={styles.addBox}>
              <strong style={{ fontSize: 14 }}>Add more</strong>
              <div className={styles.addRow}>
                <select className={styles.select} aria-label="Add a space from the list" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Pick a space from the list…</option>
                  {allSpaces(cat, f.use).map((g) => (
                    <optgroup key={g.use.key} label={`${g.use.icon} ${g.use.name}`}>
                      {g.spaces.map((s) => <option key={s.key} value={s.key}>{s.name} (~{s.area_sqft} sq ft)</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className={styles.btn} disabled={!pick} onClick={addPicked}>Add</button>
              </div>
              <div className={styles.addRow}>
                <input className={styles.input} maxLength={500} value={typed} aria-label="Type spaces to add"
                  placeholder="Or type them: 3 cabins, a podcast room, 2 washrooms"
                  onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTyped(); }} />
                <button type="button" className={styles.btn} disabled={!typed.trim()} onClick={addTyped}>Add these</button>
              </div>
              {note && <span className={styles.muted} role="status">{note}</span>}
            </div>

            <label className={styles.numBox}>
              <span className={styles.numLabel}>Anything else about this floor? (optional)</span>
              <textarea className={styles.textarea} rows={2} maxLength={2000} value={f.notes}
                placeholder="e.g. meeting room near the lift, glass cabins, server room with no window"
                onChange={(e) => setFloor((x) => ({ ...x, notes: e.target.value }))} />
            </label>
          </section>

          {sum && (
            <section className={styles.card} aria-labelledby="area-h">
              <h3 id="area-h">Space on this floor</h3>
              <div className={styles.facts}>
                <div className={styles.fact}><span className={styles.factNum}>{fmt(sum.spaces)}</span><span className={styles.factLabel}>spaces</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{fmt(sum.net_sqft)}</span><span className={styles.factLabel}>sq ft of rooms</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{fmt(sum.gross_sqft)}</span><span className={styles.factLabel}>sq ft with walls, corridors, stairs (+{Math.round((cat.circulation_factor - 1) * 100)}%)</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{sum.available_sqft ? fmt(sum.available_sqft) : "–"}</span><span className={styles.factLabel}>{sum.available_sqft ? "sq ft you can build on this floor" : "save the plot to see what fits"}</span></div>
              </div>
              {pct != null && (
                <div className={styles.meter}>
                  <div className={styles.bar}><div className={`${styles.barFill} ${over ? styles.barOver : ""}`} style={{ width: `${pct}%` }} /></div>
                  <span className={styles.muted}>{over ? "More than this floor can hold. Remove or shrink some spaces, or move them to another floor." : `${Math.round(pct)}% of what you can build on this floor.`}</span>
                </div>
              )}
            </section>
          )}

          <div className={styles.row}>
            {above && <button type="button" className={`${styles.btn} ${styles.btnDark}`} onClick={() => goTo(above.level)}>Next: {floorName(above.level)} ↑</button>}
          </div>
          <SaveBar state={state} label="Save spaces" />
        </div>
      </div>
    </div>
  );
}
