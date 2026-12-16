"use client";
// Phase 5: the rules panel. Lists every flag (rule broken) with its reason and clause.
// Clicking a flag highlights the room or wall on the board. Passing rules and rules the
// checker does not test are listed below, folded.

import { clauseShort, flagKey, flags, fmtValue, type Report, type Result } from "@/lib/phase5/check";
import styles from "./rules.module.css";

type Props = {
  report: Report | null;
  checking: boolean;
  error: string | null;
  picked: string | null;
  onPick: (r: Result) => void;
};

export default function RulesPanel({ report, checking, error, picked, onPick }: Props) {
  const list = flags(report);
  return (
    <aside className={styles.rules} aria-label="Rules check" aria-busy={checking}>
      <div className={styles.rulesHead}>
        <h3>Rules check</h3>
        {checking && <span className={styles.muted}>checking…</span>}
      </div>
      {error && <p className={styles.error}>{error}</p>}
      {!report && !error && <p className={styles.muted}>Add a room to start checking.</p>}
      {report && (
        <>
          <p className={report.passed ? styles.allPass : styles.someFail} role="status">
            {report.passed
              ? `All ${report.counts.checks} checks pass (${report.counts.rules} rules).`
              : `${list.length} flag${list.length === 1 ? "" : "s"} on ${report.counts.rules_failed} rule${report.counts.rules_failed === 1 ? "" : "s"}.`}
          </p>
          <ul className={styles.flags}>
            {list.map((x) => {
              const key = flagKey(x);
              return (
                <li key={key}>
                  <button type="button" className={`${styles.flag} ${picked === key ? styles.flagOn : ""}`}
                    onClick={() => onPick(x)} aria-pressed={picked === key}>
                    <span className={styles.flagTop}>
                      <strong>{x.title}</strong>
                      <span className={styles.clause}>{clauseShort(x)}{x.page && x.page !== "n/a" ? `, p. ${x.page}` : ""}</span>
                    </span>
                    <span className={styles.flagWhere}>{x.element.label}</span>
                    <span className={styles.flagNums}>
                      {fmtValue(x.measured, x.unit)} {x.compare === "min" ? "<" : ">"} {x.compare === "min" ? "min" : "max"} {fmtValue(x.limit, x.unit)}
                    </span>
                    {(x.assumed || x.needs_check) && (
                      <span className={styles.warn}>{x.assumed ? "Assumed limit, not in KBTPR 2002" : "Needs the architect's check"}</span>
                    )}
                    <span className={styles.rid}>{x.rule_id}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <details className={styles.more}>
            <summary>Rules that pass ({report.rules.filter((r) => r.status === "pass").length})</summary>
            <ul>
              {report.rules.filter((r) => r.status === "pass").map((r) => (
                <li key={r.rule_id}>
                  <span>{r.title}</span> <span className={styles.rid}>{r.rule_id}</span>
                  {r.assumed && <span className={styles.warnSmall}> assumed</span>}
                </li>
              ))}
            </ul>
          </details>
          <details className={styles.more}>
            <summary>Not checked ({report.not_checked.length})</summary>
            <ul>
              {report.not_checked.map((r) => (
                <li key={r.rule_id} title={r.reason}><span className={styles.rid}>{r.rule_id}</span></li>
              ))}
            </ul>
          </details>
          <p className={styles.stamp}>Rule pack: {report.rule_pack.label}</p>
        </>
      )}
    </aside>
  );
}
