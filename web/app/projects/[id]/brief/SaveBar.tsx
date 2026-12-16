"use client";
// Save button and messages, shared by the three brief steps.

import type { BriefState } from "./useBrief";
import styles from "./brief.module.css";

export default function SaveBar({ state, problems }: { state: BriefState; problems: string[] }) {
  const { busy, error, status, dirty, answer } = state;
  return (
    <div className={styles.saveBar}>
      {problems.map((p, i) => <p key={i} className={styles.warn}>{p}</p>)}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.row}>
        <button type="button" className={styles.save} disabled={busy === "save" || problems.length > 0}
          onClick={state.save}>
          {busy === "save" ? "Saving…" : "Save needs, floors, budget and style"}
        </button>
        {status && <span className={styles.ok} role="status">{status}</span>}
        {!status && dirty && <span className={styles.muted}>Not saved yet</span>}
        {!dirty && answer?.saved_at && !status && (
          <span className={styles.muted}>Saved {new Date(answer.saved_at).toLocaleString()}</span>
        )}
      </div>
    </div>
  );
}
