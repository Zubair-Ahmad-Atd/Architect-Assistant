"use client";

import { useMemo, useState } from "react";
import s from "./rules.module.css";

export type Rule = {
  id: string;
  category: string;
  value: string | number | boolean;
  unit: string;
  plot_band?: [number | null, number | null];
  source: { clause: string; page: number | string; pdf?: string };
  note?: string;
  needs_check: boolean;
  assumed: boolean;
};

export type RulePack = {
  pack: string;
  version: number;
  source_doc: string;
  amended_to: string;
  authority?: string;
  disclaimer?: string;
  known_gaps: { id: string; note: string; filled_by?: string[] }[];
  summary: { total: number; needs_check: number; assumed: number; categories: string[] };
  rules: Rule[];
};

type Flag = "all" | "needs_check" | "assumed" | "confirmed";

function band(b?: Rule["plot_band"]) {
  if (!b) return "all plots";
  const [lo, hi] = b;
  if (hi === null || hi === undefined) return `${lo}+ sq yd`;
  if (lo === hi) return `${lo} sq yd`;
  return `${lo}–${hi} sq yd`;
}

function value(r: Rule) {
  if (typeof r.value === "boolean") return r.value ? "yes" : "no";
  const unit: Record<string, string> = {
    percent: "%", far: "", sq_ft: " sq ft", sq_yd: " sq yd", ft: " ft", in: " in",
    hours: " h", count: "", storeys: " storeys", persons_per_acre: " /acre", ratio: "",
  };
  if (r.unit === "far") return `1 : ${r.value}`;
  if (r.unit === "ratio") return `1 : ${r.value}`;
  if (r.unit === "flag" || r.unit === "method") return String(r.value);
  return `${r.value}${unit[r.unit] ?? " " + r.unit}`;
}

export default function RulesTable({ pack }: { pack: RulePack }) {
  const [category, setCategory] = useState("all");
  const [flag, setFlag] = useState<Flag>("all");
  const [q, setQ] = useState("");

  const rules = useMemo(() => {
    const text = q.trim().toLowerCase();
    return pack.rules.filter((r) => {
      if (category !== "all" && r.category !== category) return false;
      if (flag === "needs_check" && !r.needs_check) return false;
      if (flag === "assumed" && !r.assumed) return false;
      if (flag === "confirmed" && r.needs_check) return false;
      if (text && !`${r.id} ${r.note ?? ""} ${r.source.clause}`.toLowerCase().includes(text)) return false;
      return true;
    });
  }, [pack.rules, category, flag, q]);

  const grouped = useMemo(() => {
    const m = new Map<string, Rule[]>();
    for (const r of rules) m.set(r.category, [...(m.get(r.category) ?? []), r]);
    return [...m.entries()];
  }, [rules]);

  return (
    <main className={s.page}>
      <header className={s.header}>
        <h1>Rules: {pack.pack} v{pack.version}</h1>
        <p className={s.meta}>
          Source: {pack.source_doc} · amended to {pack.amended_to}
          {pack.authority ? ` · ${pack.authority}` : ""}
        </p>
        {pack.disclaimer && <p className={s.disclaimer}>{pack.disclaimer}</p>}
        <div className={s.stats}>
          <span>{pack.summary.total} rules</span>
          <span className={s.badgeCheck}>{pack.summary.needs_check} need check</span>
          <span className={s.badgeAssumed}>{pack.summary.assumed} assumed (not in PDF)</span>
        </div>
      </header>

      <div className={s.filters}>
        <label>
          Category{" "}
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All</option>
            {pack.summary.categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Show{" "}
          <select value={flag} onChange={(e) => setFlag(e.target.value as Flag)}>
            <option value="all">All rules</option>
            <option value="needs_check">Needs check only</option>
            <option value="assumed">Assumed only</option>
            <option value="confirmed">Confirmed only</option>
          </select>
        </label>
        <input
          className={s.search}
          placeholder="Search id, clause or note"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className={s.count}>{rules.length} shown</span>
      </div>

      {grouped.map(([cat, list]) => (
        <section key={cat}>
          <h2 className={s.cat}>{cat} <small>({list.length})</small></h2>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Rule</th><th>Plot band</th><th>Value</th><th>Clause</th><th>Page</th><th>Note</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={r.assumed ? s.rowAssumed : r.needs_check ? s.rowCheck : undefined}>
                  <td>
                    <code>{r.id}</code>
                    {r.assumed && <span className={s.badgeAssumed}>assumed</span>}
                    {!r.assumed && r.needs_check && <span className={s.badgeCheck}>check</span>}
                  </td>
                  <td>{band(r.plot_band)}</td>
                  <td className={s.value}>{value(r)}</td>
                  <td>{r.source.clause}</td>
                  <td title={r.source.pdf}>{r.source.page}</td>
                  <td className={s.note}>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}

      {pack.known_gaps.length > 0 && (
        <section>
          <h2 className={s.cat}>Known gaps in the PDF</h2>
          <ul className={s.gaps}>
            {pack.known_gaps.map((g) => (
              <li key={g.id}>
                <code>{g.id}</code>: {g.note}
                {g.filled_by && <> Filled for now by: {g.filled_by.join(", ")}.</>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
