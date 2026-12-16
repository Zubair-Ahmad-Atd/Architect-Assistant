"use client";
// Phase 4, step 6: services. Water tanks, boring, solar, generator and UPS.

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import { emptyServices, loadServices, numOrNull, saveServices, type Services } from "@/lib/phase4/ground";
import styles from "../ground/ground.module.css";

type NumKey = "overhead_tank_gal" | "underground_tank_gal" | "boring_depth_ft" | "solar_kw" | "generator_kva" | "ups_kva";

export default function ServicesStep({ projectId }: { projectId: string }) {
  const [s, setS] = useState<Services>(emptyServices());
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadServices(projectId)
      .then((a) => { if (a.services) setS({ ...emptyServices(), ...a.services }); setNotes(a.notes); })
      .catch((e) => setError(e.message));
  }, [projectId]);

  const set = (patch: Partial<Services>) => { setS((x) => ({ ...x, ...patch })); setStatus(""); };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const a = await saveServices(projectId, s);
      setS({ ...emptyServices(), ...a.services });
      setNotes(a.notes);
      setStatus("Saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const num = (key: NumKey, label: string, opts: { max: number; step: number; disabled?: boolean }) => (
    <label className={styles.field}>{label}
      <input type="number" min={0} max={opts.max} step={opts.step} disabled={opts.disabled}
        value={s[key] ?? ""} onChange={(e) => set({ [key]: numOrNull(e.target.value) } as Partial<Services>)} />
    </label>
  );

  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="water-h">
        <h3 id="water-h">Water</h3>
        <div className={styles.grid}>
          {num("overhead_tank_gal", "Overhead tank, gallons", { max: 20000, step: 100 })}
          {num("underground_tank_gal", "Underground tank, gallons", { max: 100000, step: 500 })}
        </div>
        <label className={styles.check}>
          <input type="checkbox" checked={s.boring}
            onChange={(e) => set({ boring: e.target.checked, boring_depth_ft: e.target.checked ? s.boring_depth_ft : null })} />
          Boring (bore well)
        </label>
        {s.boring && <div className={styles.grid}>{num("boring_depth_ft", "Boring depth, ft (if known)", { max: 1500, step: 10 })}</div>}
      </section>

      <section className={styles.card} aria-labelledby="power-h">
        <h3 id="power-h">Power</h3>
        <div className={styles.grid}>
          {num("solar_kw", "Solar panels, kW", { max: 500, step: 0.5 })}
          {num("generator_kva", "Generator, kVA", { max: 1000, step: 0.5 })}
        </div>
        <label className={styles.check}>
          <input type="checkbox" checked={s.ups}
            onChange={(e) => set({ ups: e.target.checked, ups_kva: e.target.checked ? s.ups_kva : null })} />
          UPS
        </label>
        {s.ups && <div className={styles.grid}>{num("ups_kva", "UPS size, kVA (if known)", { max: 100, step: 0.5 })}</div>}
      </section>

      {notes.length > 0 && (
        <div className={styles.found}>
          For later steps:
          <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </div>
      )}

      <div className={styles.row}>
        <button type="button" className={styles.save} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save services"}</button>
        {status && <span className={styles.ok} role="status">{status}</span>}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
