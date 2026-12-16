// Phase 7: the structure sheet itself (no data loading here, so it can be tested and printed).
// Five A4 pages. EVERY page starts with the engineer notice and ends with a short reminder.

import React from "react";
import { FLOOR_LABEL, type Plan } from "../../../../lib/phase5/plan";
import {
  flagsBySeverity, footingText, kips, SEVERITY_LABEL, sheetPages, sizeText, type Structure,
} from "../../../../lib/phase7/structure";
import GridSvg from "./GridSvg";
import styles from "./sheet.module.css";

type Props = { s: Structure; projectName: string; plan: Plan | null };

export default function StructureSheet({ s, projectName, plan }: Props) {
  const pages = sheetPages(s);
  const when = new Date(s.computed_at ?? Date.now()).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const base = s.grid.levels[0] ?? 0;
  const baseRooms = plan?.floors.find((f) => f.level === base)?.rooms ?? [];
  const flags = flagsBySeverity(s);
  const top = Math.max(...s.grid.levels);
  const short = s.columns.filter((c) => Math.max(...c.levels) < top);

  const body: Record<string, React.ReactNode> = {
    grid: (
      <>
        <table className={styles.meta}>
          <tbody>
            <tr><th>Project</th><td>{projectName}</td><th>Worked out</th><td>{when}</td></tr>
            <tr><th>Floors</th><td>{s.inputs.floors.join(", ")}{s.inputs.future_floor ? " (last one to be added later)" : ""}</td>
              <th>Seismic zone</th><td>{s.inputs.seismic_zone ?? "not known"} (not designed)</td></tr>
            <tr><th>Soil bearing</th><td>{s.inputs.bearing_tsf} tsf, {s.inputs.bearing_source}</td>
              <th>Water table</th><td>{s.inputs.water_table_ft == null ? "not known" : `${s.inputs.water_table_ft} ft below ground`}</td></tr>
            <tr><th>Materials</th><td>Concrete f&apos;c {s.inputs.fc_psi} psi, steel fy {s.inputs.fy_psi} psi</td>
              <th>Services</th><td>Tank {s.inputs.services.overhead_tank_gal || 0} gal, solar {s.inputs.services.solar_kw || 0} kW,
                generator {s.inputs.services.generator_kva || 0} kVA{s.inputs.services.generator_on_roof ? " (roof)" : ""}</td></tr>
          </tbody>
        </table>
        <h3>Column grid ({FLOOR_LABEL(base)} floor; the same grid on every floor)</h3>
        <GridSvg s={s} level={base} rooms={baseRooms} />
        <p className={styles.small}>
          Bays across: {s.grid.bays_x_ft.join(" + ")} ft. Bays deep: {s.grid.bays_y_ft.join(" + ")} ft.
          {short.length > 0 && ` Columns that stop below the top floor: ${short.map((c) => `${c.id} (up to ${FLOOR_LABEL(Math.max(...c.levels))})`).join(", ")}.`}
          {s.grid.core && ` ${s.grid.core.text}`}
        </p>
      </>
    ),
    columns: (
      <>
        <h3>Column schedule</h3>
        <table className={styles.table}>
          <thead><tr><th>Mark</th><th>Size</th><th>Main bars</th><th>Ties</th><th>Columns</th></tr></thead>
          <tbody>{s.column_schedule.map((c) => (
            <tr key={c.mark}><td><b>{c.mark}</b></td><td>{sizeText(c)}</td><td>{c.bars}</td><td>{c.ties}</td><td>{c.columns.join(", ")}</td></tr>
          ))}</tbody>
        </table>
        <h3>Load per column (factored 1.2D + 1.6L, kips)</h3>
        <table className={styles.table}>
          <thead><tr><th>Column</th><th>Mark</th><th>Type</th>
            {s.grid.levels.map((lv) => <th key={lv}>{FLOOR_LABEL(lv)}</th>)}
            <th>Service at footing</th><th>Capacity</th></tr></thead>
          <tbody>{s.columns.map((c) => (
            <tr key={c.id}><td><b>{c.id}</b></td><td>{c.mark}</td><td>{c.kind}</td>
              {s.grid.levels.map((lv) => <td key={lv}>{c.pu_by_storey.find((p) => p.level === lv)?.kips ?? "–"}</td>)}
              <td>{c.service_kips}</td><td>{c.size.capacity_kips} ≥ {c.size.design_kips}</td></tr>
          ))}</tbody>
        </table>
        <p className={styles.small}>Capacity is 0.65 × 0.80 × axial strength with 1% steel; it must be at least the load × 1.10 (inside),
          1.25 (edge) or 1.50 (corner) as a first allowance for bending.</p>
      </>
    ),
    loads: (
      <>
        <h3>Load per floor</h3>
        <table className={styles.table}>
          <thead><tr><th>Slab over</th><th>Floor part sq ft</th><th>Roof part sq ft</th><th>Dead psf (floor / roof)</th>
            <th>Inside walls psf</th><th>Outside wall</th><th>Parapet</th><th>Live psf</th><th>Beams</th><th>Factored total</th><th>Carried by the storey&apos;s columns</th></tr></thead>
          <tbody>{s.loads_per_floor.map((f) => (
            <tr key={f.over_level}><td><b>{f.storey_name}</b><br /><span className={styles.small}>{f.name}</span></td>
              <td>{f.floor_sqft}</td><td>{f.roof_sqft}</td><td>{f.floor_dead_psf} / {f.roof_dead_psf}</td><td>{f.walls_psf}</td>
              <td>{f.outside_wall_ft} ft × {f.outside_wall_lb_ft} lb/ft</td><td>{f.parapet_ft} ft</td>
              <td>{f.live_floor_psf} / {f.live_roof_psf}</td><td>{kips(f.beams_kips)}</td><td>{kips(f.factored_kips)}</td>
              <td>{kips(f.storey_total_kips)} on {f.columns} columns</td></tr>
          ))}</tbody>
        </table>
        {s.loads_per_floor.some((f) => f.point_loads.length > 0) && (
          <>
            <h3>Point loads on the roof</h3>
            <ul className={styles.list}>{s.loads_per_floor.flatMap((f) => f.point_loads).map((p, i) => (
              <li key={i}>{p.what}: {p.lb.toLocaleString()} lb at ({p.x_ft}, {p.y_ft}) ft</li>
            ))}</ul>
          </>
        )}
        <p className={styles.small}>Total at the base: {kips(s.totals.base_kips)}
          {s.inputs.future_floor ? `; without the later floor ${kips(s.totals.base_kips_without_later)}` : ""}.</p>
        <h3>Loads and rules used</h3>
        <ul className={styles.list}>{s.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
      </>
    ),
    foundation: (
      <>
        <h3>Beams (depth about span ÷ 12)</h3>
        <table className={styles.table}>
          <thead><tr><th>Mark</th><th>Width × depth</th><th>Longest span</th><th>How many</th></tr></thead>
          <tbody>{s.beam_schedule.map((b) => (
            <tr key={b.mark}><td><b>{b.mark}</b></td><td>{b.width_in} × {b.depth_in} in</td><td>{b.max_span_ft} ft</td><td>{b.count} per floor</td></tr>
          ))}</tbody>
        </table>
        <h3>Slab</h3>
        <p>{s.slab.thick_in} in thick on every floor and the roof ({s.slab.rule}{s.slab.panel ? `, panel ${s.slab.panel}` : ""}).</p>
        <h3>Foundation: {s.foundation.type}</h3>
        <p className={styles.small}>Footings {s.foundation.depth_ft} ft below ground. Allowable bearing {s.inputs.allowable_psf} psf.
          Footings cover {Math.round(s.foundation.ratio * 100)}% of the ground floor ({s.foundation.footing_area_sqft} of {s.foundation.ground_floor_sqft} sq ft).</p>
        <table className={styles.table}>
          <thead><tr><th>Column</th><th>Service load</th><th>Footing</th><th>Soil pressure</th><th>Bottom bars</th></tr></thead>
          <tbody>{s.columns.map((c) => (
            <tr key={c.id}><td><b>{c.id}</b></td><td>{kips(c.footing.service_kips)}</td><td>{footingText(c.footing)}</td>
              <td>{c.footing.soil_psf} psf</td><td>{c.footing.bars}</td></tr>
          ))}</tbody>
        </table>
      </>
    ),
    flags: (
      <>
        {(["engineer", "warning", "info"] as const).map((k) => flags[k].length > 0 && (
          <section key={k}>
            <h3>{SEVERITY_LABEL[k]}</h3>
            <ul className={styles.list}>{flags[k].map((f, i) => <li key={i}><b>{f.element}:</b> {f.text}</li>)}</ul>
          </section>
        ))}
        <h3>Engineer&apos;s review</h3>
        <table className={styles.sign}>
          <tbody>
            <tr><th>Engineer&apos;s name</th><td></td><th>PEC registration no.</th><td></td></tr>
            <tr><th>Verdict</th><td colSpan={3}>☐ Acceptable as preliminary &nbsp;&nbsp; ☐ Not acceptable (see notes)</td></tr>
            <tr><th>Notes</th><td colSpan={3} className={styles.tall}></td></tr>
            <tr><th>Signature</th><td></td><th>Date</th><td></td></tr>
          </tbody>
        </table>
      </>
    ),
  };

  return (
    <div className={styles.sheet}>
      {pages.map((p) => (
        <section key={p.key} className={styles.page} data-page={p.number} aria-label={`Page ${p.number}: ${p.title}`}>
          <p className={styles.notice} data-notice="top"><strong>ENGINEER NOTICE.</strong> {p.notice}</p>
          <header className={styles.head}>
            <h2>{p.title}</h2>
            <span>Structure sheet · page {p.number} of {p.of}</span>
          </header>
          <div className={styles.content}>{body[p.key]}</div>
          <footer className={styles.foot} data-notice="bottom">
            Preliminary only, not for construction. To be checked and designed by a licensed structural engineer. · {projectName} · page {p.number}/{p.of}
          </footer>
        </section>
      ))}
    </div>
  );
}
