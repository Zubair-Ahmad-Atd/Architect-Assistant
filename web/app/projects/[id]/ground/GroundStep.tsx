"use client";
// Phase 4, step 5: the ground. Pick a soil type from the list, or upload a soil report. Numbers
// read from the report are shown for the user to confirm or correct. The seismic zone comes
// from the city and cannot be typed.

import { useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import {
  ACCEPT, MAX_UPLOAD_MB, downloadLink, fromReading, loadGround, numOrNull, saveGround, uploadReport,
  type FileInfo, type Ground, type GroundAnswer, type Reading,
} from "@/lib/phase4/ground";
import styles from "./ground.module.css";

const EMPTY: Ground = { source: "list", soil_type: null, water_table_not_found: false, numbers_confirmed: false };

export default function GroundStep({ projectId }: { projectId: string }) {
  const [answer, setAnswer] = useState<GroundAnswer | null>(null);
  const [g, setG] = useState<Ground>(EMPTY);
  const [file, setFile] = useState<FileInfo | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState<"" | "upload" | "save">("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadGround(projectId)
      .then((a) => {
        setAnswer(a);
        if (a.ground) setG({ ...EMPTY, ...a.ground });
        setFile(a.report_file);
      })
      .catch((e) => setError(e.message));
  }, [projectId]);

  const set = (patch: Partial<Ground>) => { setG((x) => ({ ...x, ...patch })); setStatus(""); };

  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy("upload");
    setError(null);
    setStatus("");
    try {
      const r = await uploadReport(projectId, f);
      setFile(r.file);
      setReading(r.reading);
      setG((x) => fromReading(x, r.reading, r.file.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  }

  async function openFile() {
    if (!file) return;
    try {
      const { url } = await downloadLink(file.id);
      window.open(url, "_blank", "noopener");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const a = await saveGround(projectId, g);
      setAnswer(a);
      if (a.ground) setG({ ...EMPTY, ...a.ground });
      setStatus("Saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  const isReport = g.source === "report";
  const canSave = isReport
    ? !!g.soil_report_file_id && g.bearing_tsf != null && (g.water_table_ft != null || g.water_table_not_found) && g.numbers_confirmed
    : !!g.soil_type;

  return (
    <div className={styles.wrap}>
      <div className={styles.choice} role="radiogroup" aria-label="How do you know the soil?">
        <button type="button" role="radio" aria-checked={!isReport} className={`${styles.tab} ${!isReport ? styles.tabOn : ""}`}
          onClick={() => set({ source: "list", numbers_confirmed: false })}>Pick a soil type</button>
        <button type="button" role="radio" aria-checked={isReport} className={`${styles.tab} ${isReport ? styles.tabOn : ""}`}
          onClick={() => set({ source: "report" })}>Upload a soil report</button>
      </div>

      {isReport ? (
        <section className={styles.card} aria-labelledby="report-h">
          <h3 id="report-h">Soil report</h3>
          <div
            className={`${styles.drop} ${dragOver ? styles.dropOn : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); onFile(e.dataTransfer.files[0]); }}
          >
            <p style={{ margin: "0 0 8px" }}>Drop the report here, or</p>
            <button type="button" className={styles.btn} disabled={busy === "upload"} onClick={() => input.current?.click()}>
              {busy === "upload" ? "Reading the report…" : "Choose a file"}
            </button>
            <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => onFile(e.target.files?.[0])} />
            <p className={styles.muted} style={{ margin: "8px 0 0" }}>PDF, JPG or PNG, up to {MAX_UPLOAD_MB} MB.</p>
          </div>
          {file && (
            <div className={styles.row}>
              <span>📄 {file.name} ({(file.size_bytes / 1024).toFixed(0)} KB)</span>
              <button type="button" className={styles.btn} onClick={openFile}>Open</button>
            </div>
          )}
          {reading && (
            <p className={reading.needs_user ? styles.warn : styles.notice} role="status">{reading.message}</p>
          )}
          {reading && reading.snippets.length > 0 && (
            <div className={styles.found}>
              Where we found the numbers:
              <ul>{reading.snippets.map((s, i) => <li key={i}>“{s}”</li>)}</ul>
              {(reading.bearing_candidates_tsf.length > 1 || reading.water_candidates_ft.length > 1) && (
                <p className={styles.muted} style={{ margin: "6px 0 0" }}>
                  The report has more than one value. We picked the recommended or the safer one; change it if needed.
                </p>
              )}
            </div>
          )}
          <div className={styles.grid}>
            <label className={styles.field}>Allowable bearing capacity, tsf
              <input type="number" min={0.1} max={100} step={0.05} value={g.bearing_tsf ?? ""}
                onChange={(e) => set({ bearing_tsf: numOrNull(e.target.value), numbers_confirmed: false })} />
            </label>
            <label className={styles.field}>Water table, ft below ground
              <input type="number" min={0} max={500} step={0.5} value={g.water_table_ft ?? ""} disabled={g.water_table_not_found}
                onChange={(e) => set({ water_table_ft: numOrNull(e.target.value), numbers_confirmed: false })} />
            </label>
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={g.water_table_not_found}
              onChange={(e) => set({ water_table_not_found: e.target.checked, water_table_ft: e.target.checked ? null : g.water_table_ft, numbers_confirmed: false })} />
            Water was not found in the report&apos;s boreholes
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={g.numbers_confirmed} disabled={!g.soil_report_file_id}
              onChange={(e) => set({ numbers_confirmed: e.target.checked })} />
            I checked these numbers against the report
          </label>
          <p className={styles.notice}>1 tsf = 95.8 kPa = 0.98 kg/cm². These numbers only size the foundation later; they never change setbacks or floors.</p>
        </section>
      ) : (
        <section className={styles.card} aria-labelledby="soil-h">
          <h3 id="soil-h">Soil type</h3>
          <div className={styles.soils} role="radiogroup" aria-labelledby="soil-h">
            {(answer?.soil_types ?? []).map((s) => (
              <label key={s.key} className={`${styles.soil} ${g.soil_type === s.key ? styles.soilOn : ""}`}>
                <input type="radio" name="soil" checked={g.soil_type === s.key} onChange={() => set({ soil_type: s.key })} />
                <span>{s.label}<small>Typical: {s.typical_tsf}{/\d/.test(s.typical_tsf) ? " tsf" : ""}</small></span>
              </label>
            ))}
          </div>
          <div className={styles.grid}>
            <label className={styles.field}>Water table, ft below ground (if known)
              <input type="number" min={0} max={500} step={0.5} value={g.water_table_ft ?? ""}
                onChange={(e) => set({ water_table_ft: numOrNull(e.target.value), water_table_not_found: false })} />
            </label>
          </div>
          <p className={styles.notice}>Typical values are a rough guide only. A soil test decides the real bearing capacity.</p>
        </section>
      )}

      <section className={styles.card} aria-labelledby="zone-h">
        <h3 id="zone-h">Seismic zone</h3>
        <div className={styles.zone}>
          <strong>{answer?.seismic_zone ?? "—"}</strong>
          <span className={styles.muted}>from the city ({answer?.city ?? "karachi"})</span>
        </div>
        <p className={styles.notice}>{answer?.seismic_note}</p>
      </section>

      <div className={styles.row}>
        <button type="button" className={styles.save} disabled={!canSave || busy !== ""} onClick={save}>
          {busy === "save" ? "Saving…" : "Save ground"}
        </button>
        {status && <span className={styles.ok} role="status">{status}</span>}
        {!canSave && isReport && g.soil_report_file_id && !g.numbers_confirmed && (
          <span className={styles.muted}>Tick &quot;I checked these numbers&quot; to save.</span>
        )}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
