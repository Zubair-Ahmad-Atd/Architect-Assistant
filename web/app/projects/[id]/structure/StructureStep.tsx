"use client";
// Phase 7: the Structure step. Works out one column grid for all floors from the saved plan,
// with loads from every floor, the tank, solar, generator and a floor to add later, and the
// preliminary sizes. Click a column to see its load on each floor. "Open structure sheet"
// saves the result and opens the printable sheet (every page carries the engineer notice).

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

import { ApiError } from "@/lib/api";
import { loadPlan } from "@/lib/phase5/check";
import { FLOOR_LABEL, fromServer, type Plan } from "@/lib/phase5/plan";
import {
  flagsBySeverity, footingText, gridDrawing, kips, loadAt, runStructure, SEVERITY_LABEL, sizeText, type Structure,
} from "@/lib/phase7/structure";
import { fromAnswer, loadSite } from "@/lib/plot/site";
import type { Pt } from "@/lib/plot/geometry";
import styles from "./structure.module.css";

const StructureCanvas = dynamic(() => import("./StructureCanvas"), {
  ssr: false,
  loading: () => <div className={styles.canvasLoading}>Loading the grid…</div>,
});

export default function StructureStep({ projectId }: { projectId: string }) {
  const [corners, setCorners] = useState<Pt[] | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [s, setS] = useState<Structure | null>(null);
  const [level, setLevel] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [later, setLater] = useState<boolean | undefined>(undefined);   // undefined = from the Needs brief
  const [genRoof, setGenRoof] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([loadSite(projectId), loadPlan(projectId)])
      .then(([site, saved]) => {
        const st = fromAnswer(site);
        if (!st) { setError("Draw and save the plot first (step 1)."); return; }
        setCorners(st.corners);
        setPlan(fromServer(saved.plan));
      })
      .catch((e) => setError(e.message));
  }, [projectId]);

  useEffect(() => {
    if (!corners) return;
    const ctrl = new AbortController();
    setBusy(true);
    runStructure(projectId, { future_floor: later, generator_on_roof: genRoof }, ctrl.signal)
      .then((r) => { setS(r); setError(null); if (later === undefined) setLater(r.inputs.future_floor); })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof ApiError && e.status === 409 ? `${e.message}` : `Could not work out the structure: ${e.message}`);
      })
      .finally(() => { if (!ctrl.signal.aborted) setBusy(false); });
    return () => ctrl.abort();
  }, [projectId, corners, later, genRoof]);

  const drawing = useMemo(() => (s ? gridDrawing(s, level) : null), [s, level]);
  const levels = s?.grid.levels ?? [0];
  const rooms = plan?.floors.find((f) => f.level === level)?.rooms
    ?? plan?.floors[plan.floors.length - 1]?.rooms ?? [];     // the later floor copies the top floor
  const col = s?.columns.find((c) => c.id === selected) ?? null;
  const flags = s ? flagsBySeverity(s) : null;

  async function openSheet() {
    setBusy(true);
    try {
      await runStructure(projectId, { future_floor: later, generator_on_roof: genRoof, save: true });
      window.open(`/projects/${projectId}/structure-sheet`, "_blank", "noopener");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !s) return <div className={styles.empty}>{error}</div>;

  return (
    <div className={styles.wrap}>
      <p className={styles.notice} role="note"><strong>Engineer notice.</strong> {s?.notice ?? "Preliminary only."}</p>
      <div className={styles.toolbar}>
        <div className={styles.group} role="tablist" aria-label="Floors">
          {levels.map((lv) => (
            <button key={lv} type="button" role="tab" aria-selected={lv === level}
              className={`${styles.tool} ${lv === level ? styles.toolOn : ""}`} onClick={() => setLevel(lv)}>
              {FLOOR_LABEL(lv)}{s?.inputs.future_floor && lv === levels[levels.length - 1] ? " (later)" : ""}
            </button>
          ))}
        </div>
        <div className={styles.group}>
          <label className={styles.check}>
            <input type="checkbox" checked={!!later} onChange={(e) => setLater(e.target.checked)} />
            Floor to add later
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={genRoof} onChange={(e) => setGenRoof(e.target.checked)}
              disabled={!s?.inputs.services.generator_kva} />
            Generator on the roof
          </label>
          <button type="button" className={styles.save} onClick={openSheet} disabled={busy || !s}>Open structure sheet</button>
        </div>
      </div>
      {busy && <p className={styles.muted} role="status">Working out the grid and loads…</p>}
      {error && s && <p className={styles.error}>{error}</p>}

      <div className={styles.body}>
        <div className={styles.centre}>
          <div className={styles.canvas}>
            {corners && <StructureCanvas corners={corners} rooms={rooms} drawing={drawing} selected={selected} onPick={setSelected} />}
          </div>
          <p className={styles.hint}>
            Black squares are columns, drawn to size, with their mark (C1, C2 …) and the load they carry on this
            floor. Blue dashed lines are grid lines on walls; a red line or column means it is not on a wall.
            The same grid is used on every floor.
          </p>
        </div>

        <div className={styles.side}>
          {s && (
            <section className={styles.box} aria-label="Summary">
              <h3>Summary</h3>
              <dl className={styles.dl}>
                <dt>Floors</dt><dd>{s.inputs.floors.join(", ")}</dd>
                <dt>Bays</dt><dd>{s.grid.bays_x_ft.join(" + ")} ft across, {s.grid.bays_y_ft.join(" + ")} ft deep</dd>
                <dt>Columns</dt><dd>{s.columns.length} ({s.column_schedule.map((c) => `${c.mark} ${sizeText(c)}`).join(", ")})</dd>
                <dt>Beams</dt><dd>{s.beam_schedule.map((b) => `${b.mark} ${b.width_in} × ${b.depth_in} in`).join(", ")}</dd>
                <dt>Slab</dt><dd>{s.slab.thick_in} in</dd>
                <dt>Foundation</dt><dd>{s.foundation.type}, {s.inputs.bearing_tsf} tsf ({s.inputs.bearing_source})</dd>
                <dt>Load at base</dt><dd>{kips(s.totals.base_kips)}{s.inputs.future_floor ? ` (${kips(s.totals.base_kips_without_later)} without the later floor)` : ""}</dd>
              </dl>
            </section>
          )}

          {col ? (
            <section className={styles.box} aria-label="Selected column">
              <h3>Column {col.id} · {col.mark}</h3>
              <p className={styles.muted}>{col.kind} column, {sizeText(col.size)}, {col.size.bars}</p>
              <table className={styles.mini}>
                <thead><tr><th>Floor</th><th>Load (1.2D + 1.6L)</th></tr></thead>
                <tbody>
                  {col.pu_by_storey.map((p) => <tr key={p.level}><td>{p.name}</td><td>{kips(p.kips)}</td></tr>)}
                </tbody>
              </table>
              <p className={styles.muted}>Footing {footingText(col.footing)}, {col.footing.bars}; service load {kips(col.service_kips)}.</p>
              {col.inside_rooms.length > 0 && <p className={styles.warn}>Stands inside: {col.inside_rooms.join(", ")}</p>}
              {loadAt(col, level) === null && <p className={styles.muted}>This column does not reach {FLOOR_LABEL(level)}.</p>}
            </section>
          ) : (
            <p className={styles.muted}>Click a column to see its load on each floor.</p>
          )}

          {flags && (
            <section className={styles.box} aria-label="Flags">
              <h3>Flags</h3>
              {(["engineer", "warning", "info"] as const).map((k) => flags[k].length > 0 && (
                <div key={k}>
                  <div className={styles.sev}>{SEVERITY_LABEL[k]}</div>
                  <ul className={styles.flags}>
                    {flags[k].map((f, i) => (
                      <li key={i} className={styles[`f_${k}`]}>
                        <button type="button" className={styles.flagBtn}
                          onClick={() => { if (s?.columns.some((c) => c.id === f.element)) setSelected(f.element); }}>
                          {f.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
