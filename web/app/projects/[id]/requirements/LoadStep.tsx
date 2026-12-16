"use client";
// Requirements, part 3: the load on each floor. How many people (on a normal day and at the
// busiest time) and which machines (count, weight, power). Known machines bring typical weight and
// power; the owner can change them or add their own. Ends with a summary of the whole building.

import { useEffect, useState } from "react";

import {
  allMachines, findCatMachine, floorName, fmt, fromCatMachine, mapFloor, readMachinesText, upsertMachine,
  useColour, useLabel, useOf,
  type Floor, type Machine,
} from "@/lib/requirements/requirements";
import { FloorPicker, FlowBar, LevelDot, Loading, SaveBar, Stepper } from "./parts";
import type { ReqState } from "./useRequirements";
import styles from "./requirements.module.css";

const num = (raw: string, max: number) => Math.min(max, Math.max(0, Number(raw.replace(/[^0-9.]/g, "")) || 0));

export default function LoadStep({ state }: { state: ReqState }) {
  const { catalogue: cat, req, answer, update } = state;
  const [level, setLevel] = useState<number | null>(null);
  const [pick, setPick] = useState("");
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!req || level != null) return;
    const first = req.floors.find((f) => f.use && f.people.regular == null && f.people.peak == null)
      ?? req.floors.find((f) => f.level === 0) ?? req.floors[0];
    setLevel(first.level);
  }, [req, level]);

  if (!cat || !req || !answer) return <Loading state={state} />;
  const f = req.floors.find((x) => x.level === level) ?? req.floors.find((x) => x.level === 0)!;
  const use = useOf(cat, f.use);
  const sum = answer.summary.floors.find((x) => x.level === f.level);
  const setFloor = (fn: (x: Floor) => Floor) => update((r) => mapFloor(r, f.level, fn));
  const setMachines = (fn: (list: Machine[]) => Machine[]) => setFloor((x) => ({ ...x, machines: fn(x.machines) }));
  const ownKeys = new Set(use?.machines.map((m) => m.key) ?? []);
  const extra = f.machines.map((m, i) => ({ m, i })).filter(({ m }) => !m.key || !ownKeys.has(m.key));
  const idx = req.floors.findIndex((x) => x.level === f.level);
  const above = req.floors[idx + 1];
  const usual = sum?.people_usual_max ?? null;

  function goTo(lv: number) { setLevel(lv); setTyped(""); setPick(""); setNote(""); }
  function addPicked() {
    if (!cat || !pick) return;
    const c = findCatMachine(cat, pick);
    if (c) setMachines((list) => upsertMachine(list, fromCatMachine(c, 1)));
    setPick("");
  }
  function addTyped() {
    if (!cat) return;
    const found = readMachinesText(cat, f.use, typed);
    if (!found.length) return;
    setMachines((list) => found.reduce(upsertMachine, list));
    const unknown = found.filter((m) => !m.key).length;
    setNote(`Added ${found.map((m) => `${m.count} × ${m.name}`).join(", ")}.${unknown ? " Put the weight and power of the ones we did not know." : ""}`);
    setTyped("");
  }

  const tons = (kg: number) => (kg >= 1000 ? `${fmt(kg / 1000, 1)} t` : `${fmt(kg)} kg`);

  return (
    <div className={styles.wrap}>
      <FlowBar at={3} />
      <div className={styles.split}>
        <FloorPicker cat={cat} floors={req.floors} current={f.level} onPick={goTo} part="load" />

        <div className={styles.wrap} style={{ maxWidth: "none" }}>
          <section className={styles.card} aria-labelledby="lfloor-h">
            <div className={styles.floorHead}>
              <div className={styles.floorTitle}>
                <LevelDot floor={f} />
                <div>
                  <h3 id="lfloor-h">{floorName(f.level)}</h3>
                  <span className={styles.badge} style={{ background: useColour(f.use) }}>{use?.icon} {useLabel(cat, f)}</span>
                </div>
              </div>
              {!use && <span className={styles.warn}>Choose this floor&apos;s use in “Floors and uses” first.</span>}
            </div>

            <div>
              <h3>People</h3>
              <p className={styles.sub}>Staff, residents, patients, customers or students: everyone on this floor.</p>
            </div>
            <div className={styles.tall}>
              <div className={styles.numBox}>
                <span className={styles.numLabel}>On a normal day</span>
                <Stepper allowEmpty label="People on a normal day" value={f.people.regular} min={0} max={20000}
                  onChange={(n) => setFloor((x) => ({ ...x, people: { regular: n, peak: x.people.peak != null && n != null && x.people.peak < n ? n : x.people.peak } }))} />
              </div>
              <div className={styles.numBox}>
                <span className={styles.numLabel}>At the busiest time</span>
                <Stepper allowEmpty label="People at the busiest time" value={f.people.peak} min={f.people.regular ?? 0} max={20000}
                  onChange={(n) => setFloor((x) => ({ ...x, people: { ...x.people, peak: n } }))} />
              </div>
              {usual != null && usual > 0 && (
                <p className={styles.muted} style={{ maxWidth: 280 }}>
                  The space you asked for usually holds about <b>{fmt(usual)}</b> people.{" "}
                  {f.people.peak == null && (
                    <button type="button" className={styles.link}
                      onClick={() => setFloor((x) => ({ ...x, people: { regular: x.people.regular ?? Math.round(usual * 0.7), peak: usual } }))}>
                      Use this
                    </button>
                  )}
                </p>
              )}
            </div>
          </section>

          <section className={styles.card} aria-labelledby="mach-h">
            <div>
              <h3 id="mach-h">Machines and heavy things</h3>
              <p className={styles.sub}>Weight and power are typical values. Change them if you know the real ones (see the machine&apos;s label or brochure).</p>
            </div>
            {use && use.machines.length > 0 && (
              <table className={styles.items}>
                <thead>
                  <tr><th className={styles.checkCell} aria-label="Wanted" /><th>Machine</th><th>How many</th><th>Weight of one (kg)</th><th>Power of one (kW)</th><th className={styles.num}>Total weight</th></tr>
                </thead>
                <tbody>
                  {use.machines.map((c) => {
                    const i = f.machines.findIndex((m) => m.key === c.key);
                    const m = i >= 0 ? f.machines[i] : null;
                    const on = !!m && m.count > 0;
                    const set = (patch: Partial<Machine>) => setMachines((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                    return (
                      <tr key={c.key} className={on ? "" : styles.off}>
                        <td className={styles.checkCell}>
                          <input type="checkbox" checked={on} aria-label={c.name}
                            onChange={(e) => setMachines((list) => e.target.checked
                              ? (m ? list.map((x, j) => (j === i ? { ...x, count: Math.max(1, x.count) } : x)) : [...list, fromCatMachine(c)])
                              : list.filter((x) => x.key !== c.key))} />
                        </td>
                        <td>{c.name}</td>
                        <td>
                          <Stepper small label={`How many: ${c.name}`} value={m?.count ?? 0} min={0} max={5000}
                            onChange={(n) => setMachines((list) => (n ?? 0) === 0 ? list.filter((x) => x.key !== c.key)
                              : m ? list.map((x, j) => (j === i ? { ...x, count: n ?? 0 } : x)) : [...list, fromCatMachine(c, n ?? 1)])} />
                        </td>
                        <td><input className={`${styles.input} ${styles.small}`} inputMode="decimal" aria-label={`Weight of one: ${c.name}`} disabled={!m}
                          value={m?.weight_kg ?? c.weight_kg} onChange={(e) => set({ weight_kg: num(e.target.value, 200000) })} /></td>
                        <td><input className={`${styles.input} ${styles.small}`} inputMode="decimal" aria-label={`Power of one: ${c.name}`} disabled={!m}
                          value={m?.power_kw ?? c.power_kw} onChange={(e) => set({ power_kw: num(e.target.value, 5000) })} /></td>
                        <td className={styles.num}>{m ? tons(m.count * m.weight_kg) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {extra.length > 0 && (
              <div>
                <p className={styles.muted} style={{ marginBottom: 6 }}>Added by you</p>
                <table className={styles.items}>
                  <thead><tr><th>Machine</th><th>How many</th><th>Weight of one (kg)</th><th>Power of one (kW)</th><th className={styles.num}>Total weight</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {extra.map(({ m, i }) => {
                      const set = (patch: Partial<Machine>) => setMachines((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                      return (
                        <tr key={`${m.key ?? "own"}-${i}`}>
                          <td>{m.key ? m.name : <input className={styles.input} maxLength={80} value={m.name} aria-label="Name of the machine" onChange={(e) => set({ name: e.target.value })} />}</td>
                          <td><Stepper small label={`How many: ${m.name}`} value={m.count} min={0} max={5000} onChange={(n) => set({ count: n ?? 0 })} /></td>
                          <td><input className={`${styles.input} ${styles.small}`} inputMode="decimal" aria-label={`Weight of one: ${m.name}`} value={m.weight_kg} onChange={(e) => set({ weight_kg: num(e.target.value, 200000) })} /></td>
                          <td><input className={`${styles.input} ${styles.small}`} inputMode="decimal" aria-label={`Power of one: ${m.name}`} value={m.power_kw} onChange={(e) => set({ power_kw: num(e.target.value, 5000) })} /></td>
                          <td className={styles.num}>{tons(m.count * m.weight_kg)}</td>
                          <td><button type="button" className={styles.iconBtn} aria-label={`Remove ${m.name}`} onClick={() => setMachines((list) => list.filter((_, j) => j !== i))}>×</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className={styles.addBox}>
              <strong style={{ fontSize: 14 }}>Add more</strong>
              <div className={styles.addRow}>
                <select className={styles.select} aria-label="Add a machine from the list" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Pick a machine from the list…</option>
                  {allMachines(cat, f.use).map((g) => (
                    <optgroup key={g.use.key} label={`${g.use.icon} ${g.use.name}`}>
                      {g.machines.map((m) => <option key={m.key} value={m.key}>{m.name} (~{fmt(m.weight_kg)} kg)</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className={styles.btn} disabled={!pick} onClick={addPicked}>Add</button>
              </div>
              <div className={styles.addRow}>
                <input className={styles.input} maxLength={500} value={typed} aria-label="Type machines to add"
                  placeholder="Or type them: 2 server racks, 40 computers, laser cutter"
                  onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTyped(); }} />
                <button type="button" className={styles.btn} disabled={!typed.trim()} onClick={addTyped}>Add these</button>
              </div>
              {note && <span className={styles.muted} role="status">{note}</span>}
            </div>

            <label className={styles.numBox}>
              <span className={styles.numLabel}>Anything else about the load? (optional)</span>
              <textarea className={styles.textarea} rows={2} maxLength={2000} value={f.load_notes}
                placeholder="e.g. heavy files in the record room, water tank on this roof, machines that shake"
                onChange={(e) => setFloor((x) => ({ ...x, load_notes: e.target.value }))} />
            </label>
          </section>

          {sum && (
            <section className={styles.card} aria-labelledby="lsum-h">
              <h3 id="lsum-h">Load on this floor</h3>
              <div className={styles.facts}>
                <div className={styles.fact}><span className={styles.factNum}>{fmt(sum.people_peak ?? sum.people_regular)}</span><span className={styles.factLabel}>people at the busiest time</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{tons(sum.machine_weight_kg)}</span><span className={styles.factLabel}>machines, total weight</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{fmt(sum.machine_power_kw, 1)} kW</span><span className={styles.factLabel}>machines, total power</span></div>
                <div className={styles.fact}><span className={styles.factNum}>{sum.live_load_psf ?? "–"} psf</span><span className={styles.factLabel}>usual design floor load for this use</span></div>
              </div>
              {sum.notes.length > 0 && <ul className={styles.notes}>{sum.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            </section>
          )}

          <div className={styles.row}>
            {above && <button type="button" className={`${styles.btn} ${styles.btnDark}`} onClick={() => goTo(above.level)}>Next: {floorName(above.level)} ↑</button>}
          </div>

          <BuildingSummary state={state} onPick={goTo} />
          <SaveBar state={state} label="Save people and machines" />
        </div>
      </div>
    </div>
  );
}

function BuildingSummary({ state, onPick }: { state: ReqState; onPick: (level: number) => void }) {
  const { answer } = state;
  if (!answer) return null;
  const s = answer.summary;
  const rows = [...s.floors].reverse();
  return (
    <section className={styles.card} aria-labelledby="bsum-h">
      <div className={styles.cardHead}>
        <div>
          <h3 id="bsum-h">Your requirements, whole building</h3>
          <p className={styles.sub}>{s.total_floors} levels · {fmt(s.gross_sqft)} sq ft asked for · {fmt(s.people_peak)} people at the busiest time · {fmt(s.machine_power_kw, 1)} kW of machines</p>
        </div>
        {!s.complete && <span className={styles.warn}>Some floors have no use yet.</span>}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className={styles.sumTable}>
          <thead>
            <tr><th>Floor</th><th>Use</th><th className={styles.num}>Spaces</th><th className={styles.num}>Sq ft asked</th><th className={styles.num}>Can build</th>
              <th className={styles.num}>People (normal / busiest)</th><th className={styles.num}>Machines</th><th>Check</th></tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.level}>
                <td><button type="button" className={styles.link} onClick={() => onPick(f.level)}>{f.name}</button></td>
                <td>{f.use_label ?? "–"}</td>
                <td className={styles.num}>{fmt(f.spaces)}</td>
                <td className={styles.num}>{fmt(f.gross_sqft)}</td>
                <td className={styles.num}>{fmt(f.available_sqft)}</td>
                <td className={styles.num}>{fmt(f.people_regular)} / {fmt(f.people_peak)}</td>
                <td className={styles.num}>{fmt(f.machine_weight_kg / 1000, 1)} t · {fmt(f.machine_power_kw, 1)} kW</td>
                <td>{f.notes.length ? <span title={f.notes.join("\n")} style={{ color: "#6d4300" }}>⚠ {f.notes.length}</span> : <span style={{ color: "#1d6b3a" }}>✓</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.muted}>{s.note}</p>
    </section>
  );
}
