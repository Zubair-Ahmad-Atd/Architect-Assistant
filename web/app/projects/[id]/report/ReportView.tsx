"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, type Project } from "@/lib/api";
import { byCategory, CATEGORY_LABEL, fmtValue, loadCheck, saveCheck, type Report } from "@/lib/phase5/check";
import { useUser } from "@/lib/useUser";
import styles from "./report.module.css";

export default function ReportView() {
  const { id } = useParams<{ id: string }>();
  const checkId = useSearchParams().get("check");
  const user = useUser();
  const [project, setProject] = useState<Project | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api<Project>(`/api/projects/${id}`).then(setProject).catch(() => {});
    (checkId ? loadCheck(id, checkId) : saveCheck(id))
      .then((r) => {
        setReport(r);
        // keep the address of this exact report, so a reload shows the same one
        if (!checkId && r.check_id) window.history.replaceState(null, "", `?check=${r.check_id}`);
      })
      .catch((e) => setError(e.message));
  }, [user, id, checkId]);

  if (error) return <main className={styles.page}><p className={styles.error}>{error}</p><Link href={`/projects/${id}`}>Back</Link></main>;
  if (!report) return <main className={styles.page}><p>Preparing the report…</p></main>;

  const when = new Date(report.saved_at ?? report.checked_at);
  const fails = report.results.filter((r) => r.status === "fail");
  const s = report.summary;

  return (
    <main className={styles.page}>
      <div className={styles.noPrint}>
        <Link href={`/projects/${id}`}>← Back to the project</Link>
        <button type="button" className={styles.print} onClick={() => window.print()}>Print</button>
      </div>

      <header className={styles.head}>
        <div>
          <h1>Rules report</h1>
          <p className={styles.sub}>{project?.name ?? ""}</p>
        </div>
        <div className={report.passed ? styles.pass : styles.fail}>
          {report.passed ? "PASS" : `FAIL · ${fails.length} flag${fails.length === 1 ? "" : "s"}`}
        </div>
      </header>

      <table className={styles.meta}>
        <tbody>
          <tr><th>Checked</th><td>{when.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</td>
            <th>Report id</th><td className={styles.mono}>{report.check_id ?? "not saved"}</td></tr>
          <tr><th>Rule pack</th><td className={styles.mono}>{report.rule_pack.label}</td>
            <th>Book</th><td>KBTPR 2002 (amended to {report.rule_pack.amended_to?.slice(0, 7) ?? "?"})</td></tr>
          <tr><th>Pack SHA-256</th><td colSpan={3} className={styles.mono}>{report.rule_pack.sha256}</td></tr>
          <tr><th>Plot</th><td>{fmtValue(s.plot_area_sqyd, "")} sq yd ({fmtValue(s.plot_area_sqft, "sq_ft")}), frontage {fmtValue(s.frontage_ft, "ft")}</td>
            <th>Building</th><td>{s.storeys} storey{s.storeys === 1 ? "" : "s"}{s.basement ? " + basement" : ""}, {fmtValue(s.height_ft, "ft")} high</td></tr>
          <tr><th>Ground coverage</th><td>{fmtValue(s.footprint_sqft, "sq_ft")}</td>
            <th>Total floor area</th><td>{fmtValue(s.total_floor_sqft, "sq_ft")}</td></tr>
        </tbody>
      </table>

      <section>
        <h2>Flags</h2>
        {fails.length === 0 ? <p>No rule is broken.</p> : (
          <ol className={styles.flagList}>
            {fails.map((r, i) => (
              <li key={i}>
                <strong>{r.title}</strong> <span className={styles.clause}>{r.assumed ? "assumed" : `clause ${r.clause}${r.page && r.page !== "n/a" ? `, p. ${r.page}` : ""}`}</span>
                <div>{r.message}</div>
                <div className={styles.mono}>{r.rule_id}</div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <h2>Every check</h2>
        {byCategory(report).map(([cat, rows]) => (
          <div key={cat} className={styles.cat}>
            <h3>{CATEGORY_LABEL[cat] ?? cat}</h3>
            <table className={styles.rows}>
              <thead><tr><th>Result</th><th>Rule</th><th>Where</th><th>Measured</th><th>Limit</th><th>Clause</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.status === "fail" ? styles.rowFail : undefined}>
                    <td>{r.status === "fail" ? "FAIL" : "pass"}</td>
                    <td>{r.title}<div className={styles.mono}>{r.rule_id}</div></td>
                    <td>{r.element.label}</td>
                    <td>{fmtValue(r.measured, r.unit)}</td>
                    <td>{r.compare === "min" ? "min " : "max "}{fmtValue(r.limit, r.unit)}</td>
                    <td>{r.assumed ? <em>assumed</em> : `${r.clause ?? ""}${r.page && r.page !== "n/a" ? `, p. ${r.page}` : ""}`}{r.needs_check && !r.assumed ? " *" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <p className={styles.small}>* needs the architect&apos;s check. &quot;assumed&quot; = a placeholder limit that is not in KBTPR 2002.</p>
      </section>

      {report.notes.length > 0 && (
        <section><h2>Notes</h2><ul>{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></section>
      )}

      <section className={styles.small}>
        <h2>Not checked by this tool ({report.not_checked.length})</h2>
        <p>{report.not_checked.map((n) => n.rule_id).join(", ")}</p>
      </section>

      <section className={styles.sign}>
        <p>{report.signoff}</p>
        <div className={styles.signRow}>
          <div>Architect name<span /></div>
          <div>PCATP / registration no.<span /></div>
          <div>Signature and date<span /></div>
        </div>
      </section>
    </main>
  );
}
