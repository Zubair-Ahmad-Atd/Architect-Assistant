"use client";
// Phase 9: the Download step. "Make the PDF set" builds A3 sheets from the current plan:
// cover and site plan, every floor at 1:100 with dimensions, door and window schedule, the
// structure sheet and the rules check report. Each set is kept (the newest 10) and can be
// downloaded again. Only you can download your sets: anyone else gets "not found".

import { useEffect, useState } from "react";

import { FLOOR_LABEL } from "@/lib/phase5/plan";
import {
  editError, floorSvgUrl, kb, listExports, loadDrawing, makeExport,
  type DrawingResponse, type ExportSet,
} from "@/lib/phase9/drawing";
import styles from "./download.module.css";

export default function DownloadStep({ projectId }: { projectId: string }) {
  const [sets, setSets] = useState<ExportSet[]>([]);
  const [drawing, setDrawing] = useState<DrawingResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadDrawing(projectId).then(setDrawing).catch((e) => setError(editError(e)));
    listExports(projectId).then(setSets).catch(() => undefined);
  }, [projectId]);

  async function make() {
    setBusy(true);
    setError(null);
    try {
      const s = await makeExport(projectId);
      setSets((old) => [s, ...old.filter((o) => o.id !== s.id)]);
    } catch (e) {
      setError(editError(e));
    } finally {
      setBusy(false);
    }
  }

  const newest = sets[0];
  const stale = newest && drawing && newest.plan_hash !== drawing.drawing.plan_hash;

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <button type="button" className={styles.make} onClick={make} disabled={busy || !drawing}>
          {busy ? "Making the PDF…" : "Make the PDF set"}
        </button>
        <p className={styles.muted}>A3 sheets: plans at 1:100 with dimensions, doors and windows, structure sheet, rules check report.</p>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {drawing && !drawing.check.passed && (
        <p className={styles.warn}>The plan does not pass the city rules check yet. The set will say so on every page that matters.</p>
      )}

      {newest && (
        <section className={styles.latest} aria-label="Latest PDF set">
          <div>
            <h3 className={styles.h3}>{newest.filename}</h3>
            <p className={styles.muted}>
              {new Date(newest.created_at).toLocaleString()} · {newest.pages} sheets · {kb(newest.size_bytes)} ·{" "}
              {newest.passed ? "passes the rules check" : "does not pass the rules check"}
            </p>
            {stale && <p className={styles.warn}>The plan changed after this set was made. Make a new set.</p>}
          </div>
          <a className={styles.download} href={newest.url} download={newest.filename}>Download PDF</a>
        </section>
      )}

      {newest && (
        <table className={styles.table}>
          <caption className={styles.caption}>Sheets in the latest set</caption>
          <thead><tr><th>No.</th><th>Sheet</th><th>Scale</th><th>Paper</th></tr></thead>
          <tbody>
            {newest.sheets.map((s) => (
              <tr key={s.number}><td>{s.number}</td><td>{s.title}</td><td>{s.scale}</td><td>{s.size}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      {drawing && (
        <section aria-label="Preview">
          <h3 className={styles.h3}>Preview</h3>
          <div className={styles.previews}>
            {drawing.levels.map((lv) => (
              <figure key={lv} className={styles.fig}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={floorSvgUrl(projectId, lv, drawing.drawing.plan_hash)} alt={`${FLOOR_LABEL(lv)} floor plan`} className={styles.img} />
                <figcaption>{FLOOR_LABEL(lv)} floor, 1:100</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {sets.length > 1 && (
        <section aria-label="Earlier sets">
          <h3 className={styles.h3}>Earlier sets</h3>
          <ul className={styles.list}>
            {sets.slice(1).map((s) => (
              <li key={s.id}>
                <a href={s.url} download={s.filename}>{s.filename}</a>{" "}
                <span className={styles.muted}>({s.pages} sheets, {kb(s.size_bytes)})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className={styles.muted}>
        Preliminary drawings made by software. A licensed architect and a structural engineer must check and sign them
        before they are used for approval or building.
      </p>
    </div>
  );
}
