"use client";
// Right-hand inspector. A fixed header (step name, save state, Save) and, under it, grouped
// sections with small upper-case labels: Dimensions, Configuration, Sides, Around the plot,
// Best side for. Selecting a side, corner, tree/pole or surrounding swaps the body for its own
// sections; "Back" returns to the overview.

import { useEffect, useState, type ReactNode } from "react";

import { bearing, compass, fmt, outwardNormal, SQFT_PER_SQYD } from "@/lib/plot/geometry";
import { TAG_COLOUR, TAG_LABEL, TAGS, edgeWithTag, type EditorState, type Edge, type SiteAnswer, type Tag } from "@/lib/plot/site";
import {
  FEATURE_INFO, FEATURE_KINDS, hasHeight, readFeature, readPoint, type Feature, type FeatureKind,
} from "@/lib/plot/surroundings";
import { area as areaText, inputUnit, len, toFt, toM, UNIT_LABEL, type Units } from "@/lib/plot/units";
import LenInput from "./LenInput";
import type { PaletteItem } from "./PlotCanvas";
import type { Selection } from "./PlotStep";
import { SymbolSwatch } from "./Symbols";
import styles from "./plot.module.css";

export type ShapeKind = "rect" | "l" | "sides";

type Props = {
  state: EditorState;
  selection: Selection;
  scores: SiteAnswer["scores"];
  sides: number[];
  angles: number[];
  units: Units;
  focus: "plot" | "surroundings" | "site";   // "site" = both on one screen (21 Dec)
  /** Plot area in sq ft (null while the plot is open or has a problem). */
  area: number | null;
  /** Buildable area inside the setbacks, sq ft, when known. */
  buildable: number | null;
  save: { label: string; canSave: boolean; onSave: () => void };
  onUnits: (u: Units) => void;
  onNorth: (deg: number, done: boolean) => void;
  onSlope: (v: number) => void;
  onLevel: (v: number) => void;
  onPick: (item: PaletteItem) => void;
  onShape: (k: ShapeKind) => void;
  onClear: () => void;
  onSelect: (s: Selection) => void;
  onEdge: (i: number, e: Edge) => void;
  onObject: (id: string, action: "keep" | "remove") => void;
  onRemoveObject: (id: string) => void;
  onRemoveCorner: (i: number) => void;
  onFeature: (id: string, patch: Partial<Feature>) => void;
  onFeatureSize: (id: string, patch: Partial<Pick<Feature, "length_ft" | "width_ft">>) => void;
  onFeatureGap: (id: string, gap: number) => void;
  onAlignFeature: (id: string, side: number) => void;
  onDuplicateFeature: (id: string) => void;
  onRemoveFeature: (id: string) => void;
  onObjectField: (id: string, field: "gap" | "size", value: number) => void;
};

const SCORE_LABELS: [keyof Omit<NonNullable<SiteAnswer["scores"]>["sides"][number], "index" | "tag" | "faces" | "bearing_deg" | "length_ft" | "reasons" | "total">, string][] = [
  ["access", "Access"], ["view", "View"], ["privacy", "Privacy"], ["noise", "Quiet"], ["sun", "Sun"],
];

const AROUND: FeatureKind[] = ["road", "nala", "building", "school", "mosque", "park", "hospital", "market", "open_plot"];
const SHORT: Partial<Record<FeatureKind, string>> = { nala: "Nala (drain)", market: "Shops / market", open_plot: "Empty plot" };

export default function SidePanel(p: Props) {
  const title = p.focus === "plot" ? "Plot" : p.focus === "site" ? "Plot and surroundings" : "Surroundings";
  return (
    <div className={styles.insp}>
      <header className={styles.inspHead}>
        <div className={styles.inspTitle}>
          <h3>{title}</h3>
          <span className={styles.inspSub} aria-live="polite">{p.save.label}</span>
        </div>
        <button type="button" className={styles.save} onClick={p.save.onSave} disabled={!p.save.canSave} title="Save (Ctrl+S)">Save</button>
      </header>
      <div className={styles.inspBody}>
        <Body {...p} />
      </div>
    </div>
  );
}

function Body(p: Props) {
  const { state, selection } = p;
  const u = p.units;

  if (state.closed && selection?.kind === "corner") {
    const i = selection.index;
    return (
      <>
        <BackRow onSelect={p.onSelect} title={`Corner ${i + 1}`} />
        <Section label="Dimensions">
          <Kv k="Inside angle" v={`${fmt(p.angles[i] ?? 0)}°`} />
          <Kv k="Sides meeting here" v={`${((i - 1 + state.corners.length) % state.corners.length) + 1} and ${i + 1}`} />
        </Section>
        <p className={styles.note}>Drag the corner on the drawing to move it. It snaps to 0.5 ft.</p>
        <div className={styles.footer}>
          <button type="button" className={styles.ghostBtn} disabled={state.corners.length <= 3}
            onClick={() => p.onRemoveCorner(i)}>Remove corner</button>
        </div>
      </>
    );
  }

  if (selection?.kind === "object") {
    const o = state.objects.find((x) => x.id === selection.id);
    if (!o) return null;
    const g = state.closed ? readPoint({ x: o.x_ft, y: o.y_ft }, state.corners) : null;
    return (
      <>
        <BackRow onSelect={p.onSelect} title={o.kind === "tree" ? "Tree" : "Electric pole"} icon={<SymbolSwatch kind={o.kind} size={20} />} />
        <Section label="Position">
          {g && <p className={styles.note}>{g.state === "inside" ? "Inside the plot" : "Outside the plot"}, near side {g.side + 1}. Drag it to move.</p>}
          {g && (
            <LenInput label={`Distance from wall (side ${g.side + 1})`} units={u} value={g.gap} min={0} max={500}
              onChange={(v) => v !== undefined && p.onObjectField(o.id, "gap", v)} />
          )}
          {o.kind === "tree" && (
            <LenInput label="Canopy across" units={u} value={o.size_ft ?? 15} min={0.5} max={150}
              onChange={(v) => v !== undefined && p.onObjectField(o.id, "size", v)} />
          )}
        </Section>
        <Section label="Plan">
          <div className={styles.segFull} role="radiogroup" aria-label="Keep or remove">
            {(["keep", "remove"] as const).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={o.action === a}
                className={`${styles.segBtn} ${o.action === a ? styles.segBtnOn : ""}`} onClick={() => p.onObject(o.id, a)}>
                {a === "keep" ? "Keep it" : "Remove it"}
              </button>
            ))}
          </div>
        </Section>
        <div className={styles.footer}>
          <button type="button" className={styles.ghostBtn} onClick={() => p.onRemoveObject(o.id)}>Delete from drawing</button>
        </div>
      </>
    );
  }

  if (state.closed && selection?.kind === "feature") {
    const f = state.features.find((x) => x.id === selection.id);
    if (!f) return null;
    return <FeatureBody {...p} f={f} />;
  }

  if (state.closed && selection?.kind === "side") {
    const i = selection.index;
    const e = state.edges[i];
    if (!e) return null;
    const sc = p.scores?.sides[i];
    const faces = sc?.faces ?? compass(bearing(outwardNormal(state.corners, i), state.north_deg));
    const set = (patch: Partial<Edge>) => p.onEdge(i, { ...e, ...patch });
    const hasNeighbour = e.tag === "building" || e.tag === "mosque" || e.tag === "school";
    return (
      <>
        <BackRow onSelect={p.onSelect} title={`Side ${i + 1}`}
          icon={<span className={styles.sideBadge} style={{ borderColor: TAG_COLOUR[e.tag] }}>{i + 1}</span>} />
        <Section label="Dimensions">
          <Kv k="Length" v={len(p.sides[i] ?? 0, u)} />
          <Kv k="Faces" v={faces} />
        </Section>
        <Section label="What is on this side">
          <label className={styles.field}>Faces
            <select value={e.tag} onChange={(ev) => p.onEdge(i, edgeWithTag(e, ev.target.value as Tag))}>
              {TAGS.map((t) => <option key={t} value={t}>{TAG_LABEL[t]}</option>)}
            </select>
          </label>
          {e.tag === "road" && (
            <LenInput label="Road width" units={u} value={e.road_width_ft ?? 30} min={5} max={300}
              onChange={(v) => set({ road_width_ft: v ?? 30 })} />
          )}
          {hasNeighbour && (
            <div className={styles.pair}>
              <LenInput label="Their height" units={u} value={e.neighbour_height_ft} min={0} max={500}
                placeholder={e.tag === "building" ? 20 : 15} onChange={(v) => set({ neighbour_height_ft: v })} />
              <LenInput label="Gap to their wall" units={u} value={e.gap_ft} min={0} max={500}
                placeholder={e.tag === "building" ? 0 : 10} onChange={(v) => set({ gap_ft: v })} />
            </div>
          )}
          <LenInput label="Their ground level vs ours" units={u} value={e.level_diff_ft} min={-20} max={20}
            onChange={(v) => set({ level_diff_ft: v ?? 0 })} />
        </Section>
        <Section label="Configuration">
          <Toggle label="Front of the plot" on={e.is_front} onChange={(v) => set({ is_front: v })} />
          <Toggle label="Noisy" on={e.noisy} onChange={(v) => set({ noisy: v })} />
          <Toggle label="People can look in" on={e.privacy} onChange={(v) => set({ privacy: v })} />
        </Section>
        {sc && (
          <Section label="Scores" aside={<span className={styles.secAside}>out of 10</span>}>
            <ScoreBars sc={sc} />
          </Section>
        )}
      </>
    );
  }

  return <Overview {...p} />;
}

/** Nothing selected: the whole site at a glance, in the order the step needs it. */
function Overview(p: Props) {
  const { state } = p;
  const u = p.units;

  if (!state.closed) {
    return (
      <>
        <Section label="Start the plot">
          <p className={styles.note}>
            {state.corners.length ? `${state.corners.length} corner${state.corners.length > 1 ? "s" : ""} placed. Click the first corner to close the plot.`
              : "Pick Draw at the bottom and click the grid to place corners, or start from a shape."}
          </p>
          <AddRow icon={<ShapeIcon d="M5 5h14v14H5z" />} label="Rectangle" onClick={() => p.onShape("rect")} />
          <AddRow icon={<ShapeIcon d="M5 4h7v9h7v7H5z" />} label="L-shape" onClick={() => p.onShape("l")} />
          <AddRow icon={<ShapeIcon d="M4 18 8 5l11 3-2 11zM4 18l13 1" />} label="Type the sides" onClick={() => p.onShape("sides")} />
        </Section>
        <Configuration {...p} />
      </>
    );
  }

  const dims = (
    <Section label="Dimensions">
      {p.area !== null ? (
        <>
          <Kv k="Plot area" v={`${fmt(p.area / SQFT_PER_SQYD)} sq yd`} strong />
          <Kv k="" v={areaText(p.area, u)} sub />
        </>
      ) : <Kv k="Plot area" v="—" />}
      <Kv k="Perimeter" v={len(p.sides.reduce((a, b) => a + b, 0), u)} />
      <Kv k="Sides" v={String(state.corners.length)} />
      {p.buildable !== null && <Kv k="Buildable" v={areaText(p.buildable, u === "both" ? "ft" : u)} />}
    </Section>
  );

  const sidesList = (
    <Section label="Sides" aside={<span className={styles.secAside}>score / 10</span>}>
      <ul className={styles.cards}>
        {state.edges.map((e, i) => {
          const sc = p.scores?.sides[i];
          return (
            <li key={i}>
              <button type="button" className={styles.card} onClick={() => p.onSelect({ kind: "side", index: i })}
                title={`Side ${i + 1}: ${len(p.sides[i] ?? 0, u)}. Click to edit.`}>
                <span className={styles.sideBadge} style={{ borderColor: TAG_COLOUR[e.tag] }}>{i + 1}</span>
                <span className={styles.rowMain}>
                  <span className={styles.rowTitle}>{TAG_LABEL[e.tag].replace(" / empty plot", "")}{e.noisy ? " · noisy" : ""}</span>
                  <span className={styles.rowSub}>{len(p.sides[i] ?? 0, u)}</span>
                </span>
                {sc && <span className={styles.dir}>{sc.faces}</span>}
                {sc && <Score v={sc.total} />}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );

  const items = state.features.length + state.objects.length;
  const placed = items > 0 && (
    <ul className={styles.cards}>
      {state.features.map((f) => {
        const r = readFeature(f, state.corners, state.north_deg);
        const g = r.gap;
        const bad = g && (g.state === "overlap" || g.state === "inside");
        return (
          <li key={f.id}>
            <button type="button" className={styles.card} onClick={() => p.onSelect({ kind: "feature", id: f.id })}>
              <SymbolSwatch kind={f.kind} size={20} />
              <span className={styles.rowMain}>
                <span className={styles.rowTitle}>{f.name?.trim() || FEATURE_INFO[f.kind].label}</span>
                <span className={`${styles.rowSub} ${bad ? styles.errText : ""}`}>
                  {!g ? "" : bad ? "overlaps the plot" : g.gap < 0.05 ? `on side ${g.side + 1}` : `${len(g.gap, u)} from side ${g.side + 1}`}
                </span>
              </span>
              <Chevron />
            </button>
          </li>
        );
      })}
      {state.objects.map((o) => {
        const g = readPoint({ x: o.x_ft, y: o.y_ft }, state.corners);
        return (
          <li key={o.id}>
            <button type="button" className={styles.card} onClick={() => p.onSelect({ kind: "object", id: o.id })}>
              <SymbolSwatch kind={o.kind} size={20} />
              <span className={styles.rowMain}>
                <span className={styles.rowTitle}>{o.kind === "tree" ? "Tree" : "Electric pole"}{o.action === "remove" ? " (remove)" : ""}</span>
                <span className={styles.rowSub}>{g ? `${len(g.gap, u)} ${g.state === "inside" ? "inside" : "outside"}, side ${g.side + 1}` : ""}</span>
              </span>
              <Chevron />
            </button>
          </li>
        );
      })}
    </ul>
  );

  const addRows = (kinds: PaletteItem[]) => kinds.map((k) => (
    <AddRow key={k} item={k} icon={<SymbolSwatch kind={k} size={20} />}
      label={k === "tree" ? "Tree" : k === "electric_pole" ? "Electric pole" : k === "noisy" ? "Noisy side" : SHORT[k as FeatureKind] ?? FEATURE_INFO[k as FeatureKind].label}
      disabled={k !== "tree" && k !== "electric_pole" && !state.closed}
      onClick={() => p.onPick(k)} />
  ));

  const around = (
    <Section label="Around the plot" aside={items ? <span className={styles.secAside}>{items} placed</span> : undefined}>
      {placed || <p className={styles.note}>Nothing yet. Click + to put it by side 1, or drag it onto the drawing.</p>}
      {p.focus !== "plot" ? (
        <>
          <div className={styles.subLabel}>Add next to the plot</div>
          {addRows(AROUND)}
          <div className={styles.subLabel}>Add on or near the plot</div>
          {addRows(["tree", "electric_pole"])}
        </>
      ) : (
        <>
          <div className={styles.subLabel}>Quick add</div>
          {addRows(["road", "building", "tree"])}
        </>
      )}
    </Section>
  );

  const best = p.scores?.best;
  const bestList = best && (
    <Section label="Best side for">
      <ul className={styles.rows}>
        {SCORE_LABELS.map(([k, label]) => {
          const i = best[k];
          const sc = p.scores!.sides[i];
          if (!sc) return null;
          return (
            <li key={k}>
              <button type="button" className={styles.row} onClick={() => p.onSelect({ kind: "side", index: i })}
                title={`${label}: side ${i + 1} (${sc.faces}) scores ${fmt(sc[k])}/10`}>
                <span className={styles.rowMain}><span className={styles.rowTitle}>{label}</span></span>
                <span className={styles.bestVal}>Side {i + 1} <span className={styles.dir}>{sc.faces}</span></span>
                <Score v={sc[k]} />
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );

  const footer = (
    <div className={styles.footer}>
      <button type="button" className={styles.ghostBtn} onClick={p.onClear}>Clear plot</button>
    </div>
  );

  return p.focus === "plot" ? (
    <>{dims}<Configuration {...p} />{sidesList}{bestList}{around}{footer}</>
  ) : p.focus === "site" ? (
    <>{dims}<Configuration {...p} />{around}{sidesList}{bestList}{footer}</>
  ) : (
    <>{dims}{around}{sidesList}{bestList}<Configuration {...p} />{footer}</>
  );
}

/** Units, north, slope and level: the settings that apply to the whole site. */
function Configuration(p: Props) {
  const { state } = p;
  const iu = inputUnit(p.units);
  const lvl = iu === "m" ? toM(state.level_above_road_ft) : state.level_above_road_ft;
  return (
    <Section label="Configuration">
      <div className={styles.cfgLabel}>Units</div>
      <div className={styles.segFull} role="group" aria-label="Units">
        {(["ft", "m", "both"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={p.units === k}
            className={`${styles.segBtn} ${p.units === k ? styles.segBtnOn : ""}`}
            title={k === "both" ? "Show feet and metres" : k === "ft" ? "Show feet" : "Show metres"} onClick={() => p.onUnits(k)}>
            {UNIT_LABEL[k]}
          </button>
        ))}
      </div>
      <div className={styles.cfgLabel}>
        North <span className={styles.cfgHint}>clockwise from up · or drag the N arrow</span>
      </div>
      <Stepper label="North" value={state.north_deg} step={5} min={0} max={359.9} wrap suffix="°" digits={0}
        onChange={(v) => p.onNorth(v, true)}
        icon={<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden style={{ transform: `rotate(${state.north_deg}deg)` }}>
          <path d="M12 3 16 14H8z" fill="var(--pw-accent)" /><path d="M8 14h8l-4 7z" fill="var(--pw-line-strong)" /></svg>} />
      <div className={styles.cfgLabel}>Slope</div>
      <Stepper label="Slope" value={state.slope_pct} step={0.5} min={0} max={100} suffix="%" onChange={p.onSlope} />
      <div className={styles.cfgLabel}>Plot level above road</div>
      <Stepper label="Plot level above road" value={lvl} step={iu === "m" ? 0.1 : 0.5}
        min={iu === "m" ? toM(-20) : -20} max={iu === "m" ? toM(20) : 20} suffix={` ${iu}`} digits={iu === "m" ? 2 : 1}
        onChange={(v) => p.onLevel(iu === "m" ? toFt(v) : v)} />
    </Section>
  );
}

/** The selected surrounding: what it is, its size and turn, its distance from the plot wall,
 *  and what the side it faces scores. Every number here can be typed. */
function FeatureBody(p: Props & { f: Feature }) {
  const { f, state } = p;
  const u = p.units;
  const info = FEATURE_INFO[f.kind];
  const r = readFeature(f, state.corners, state.north_deg);
  const g = r.gap;
  const sc = g ? p.scores?.sides[g.side] : undefined;
  const overl = g && (g.state === "overlap" || g.state === "inside");
  return (
    <>
      <BackRow onSelect={p.onSelect} title={f.name?.trim() || info.label} icon={<SymbolSwatch kind={f.kind} size={20} />} />
      <Section label="Type">
        <label className={styles.field}>What is it
          <select value={f.kind} onChange={(ev) => {
            const kind = ev.target.value as FeatureKind;
            const h = FEATURE_INFO[kind].height;
            p.onFeature(f.id, { kind, height_ft: h === undefined ? undefined : f.height_ft ?? h });
          }}>
            {FEATURE_KINDS.map((k) => <option key={k} value={k}>{FEATURE_INFO[k].label}</option>)}
          </select>
        </label>
        <label className={styles.field}><span className={styles.fieldLabel}>Name <span className={styles.optional}>optional</span></span>
          <input type="text" maxLength={60} value={f.name ?? ""} placeholder={f.kind === "road" ? "e.g. Main Shahrah" : "e.g. City School"}
            onChange={(ev) => p.onFeature(f.id, { name: ev.target.value || undefined })} />
        </label>
      </Section>

      <Section label="Dimensions">
        <div className={styles.pair}>
          <LenInput label={f.kind === "road" || f.kind === "nala" ? "Length" : "Length (along)"} units={u} value={f.length_ft}
            min={1} max={3000} onChange={(v) => v !== undefined && p.onFeatureSize(f.id, { length_ft: v })} />
          <LenInput label={f.kind === "road" ? "Road width" : f.kind === "nala" ? "Nala width" : "Width (deep)"} units={u}
            value={f.width_ft} min={1} max={1000} onChange={(v) => v !== undefined && p.onFeatureSize(f.id, { width_ft: v })} />
        </div>
        {hasHeight(f.kind) && (
          <LenInput label="Height" units={u} value={f.height_ft ?? info.height ?? 0} min={0} max={500}
            onChange={(v) => v !== undefined && p.onFeature(f.id, { height_ft: v })} />
        )}
      </Section>

      <Section label="Position">
        {g && (
          <LenInput label={`Distance from plot wall (side ${g.side + 1})`} units={u} value={g.gap} min={0} max={2000}
            onChange={(v) => v !== undefined && p.onFeatureGap(f.id, v)} />
        )}
        {overl && <p className={styles.errText}>It overlaps the plot. Type a distance above (0 puts it against the wall).</p>}
        <div className={styles.pair}>
          <NumField label="Turn, °" value={f.angle_deg} min={-360} max={360} step={1}
            onChange={(v) => p.onFeature(f.id, { angle_deg: v })} />
          {g && (
            <button type="button" className={styles.ghostBtn} style={{ alignSelf: "flex-end" }}
              onClick={() => p.onAlignFeature(f.id, g.side)} title="Turn it to run along the wall it faces">
              Line up with side {g.side + 1}
            </button>
          )}
        </div>
      </Section>

      <Section label="Readings">
        <Kv k="Size" v={`${len(f.length_ft, u)} × ${len(f.width_ft, u)}`} />
        <Kv k="Area" v={`${areaText(r.area_sqft, u === "both" ? "ft" : u)} · ${fmt(r.area_sqft / 9, 0)} sq yd`} />
        {g && <Kv k="From wall" v={overl ? "overlaps" : g.gap < 0.05 ? "0 (touching)" : len(g.gap, u)} />}
        {g && <Kv k="Faces" v={`Side ${g.side + 1}${r.faces ? `, ${r.faces}` : ""}`} />}
        {r.direction && <Kv k="Lies" v={`${r.direction} of the plot`} />}
        {f.height_ft !== undefined && hasHeight(f.kind) && (
          <Kv k="Height" v={`${len(f.height_ft, u)} (~${Math.max(1, Math.round(f.height_ft / 10))} floor${f.height_ft >= 20 ? "s" : ""})`} />
        )}
        {g && g.gap <= 100 && <Kv k={`Side ${g.side + 1} set to`} v={info.tag === "open" ? "Open / empty plot" : info.label} />}
        {g && g.gap > 100 && <p className={styles.note}>More than {len(100, u, 0)} away, so it does not change the side scores.</p>}
      </Section>

      {sc && g && g.gap <= 100 && (
        <Section label={`Side ${g.side + 1} scores`} aside={<span className={styles.secAside}>out of 10</span>}>
          <ScoreBars sc={sc} />
        </Section>
      )}

      <div className={`${styles.footer} ${styles.pair}`}>
        <button type="button" className={styles.ghostBtn} onClick={() => p.onDuplicateFeature(f.id)}>Duplicate</button>
        <button type="button" className={`${styles.ghostBtn} ${styles.ghostDanger}`} onClick={() => p.onRemoveFeature(f.id)}>Delete</button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// small building blocks

function Section({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.sec}>
      <div className={styles.secLabel}><span>{label}</span>{aside}</div>
      <div className={styles.secBody}>{children}</div>
    </section>
  );
}

function Kv({ k, v, strong, sub }: { k: string; v: string; strong?: boolean; sub?: boolean }) {
  return (
    <div className={`${styles.kv} ${sub ? styles.kvSub : ""}`}>
      <span>{k}</span>
      <strong className={strong ? styles.kvStrong : undefined}>{v}</strong>
    </div>
  );
}

/** A row like "Flooring  +": icon, name, plus. Click to add; drag onto the drawing to drop it there. */
function AddRow({ icon, label, onClick, item, disabled }: {
  icon: ReactNode; label: string; onClick: () => void; item?: PaletteItem; disabled?: boolean;
}) {
  return (
    <button type="button" className={styles.addRow} onClick={onClick} disabled={disabled} draggable={!!item && !disabled}
      onDragStart={(e) => { if (!item) return; e.dataTransfer.setData("application/x-naqsha", item); e.dataTransfer.effectAllowed = "copy"; }}
      title={item ? `Add ${label.toLowerCase()} (or drag it onto the drawing)` : label}>
      <span className={styles.addIcon}>{icon}</span>
      <span className={styles.addLabel}>{label}</span>
      <svg className={styles.addPlus} width="16" height="16" viewBox="0 0 24 24" aria-hidden>
        <path d="M12 5.5v13M5.5 12h13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

function ShapeIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
  );
}

function Chevron() {
  return (
    <svg className={styles.chev} width="14" height="14" viewBox="0 0 24 24" aria-hidden>
      <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.toggleRow}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className={styles.switch} />
    </label>
  );
}

/** − value + : the box can be typed in; the buttons step it. */
function Stepper({ label, value, step, min, max, suffix = "", digits = 1, wrap, icon, onChange }: {
  label: string; value: number; step: number; min: number; max: number; suffix?: string; digits?: number;
  wrap?: boolean; icon?: ReactNode; onChange: (v: number) => void;
}) {
  const round = (v: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  const shown = String(round(value));
  const [text, setText] = useState(shown);
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setText(shown); }, [shown, focus]);
  const clamp = (v: number) => (wrap ? ((round(v) % 360) + 360) % 360 : Math.min(max, Math.max(min, round(v))));
  const send = (t: string) => { const v = Number(t); if (t.trim() !== "" && Number.isFinite(v)) onChange(clamp(v)); };
  return (
    <div className={styles.stepper}>
      <button type="button" aria-label={`Less ${label.toLowerCase()}`} onClick={() => onChange(clamp(value - step))}
        disabled={!wrap && value <= min}>−</button>
      <span className={styles.stepVal}>
        {icon}
        <input type="number" aria-label={label} step={step} value={focus ? text : shown}
          onFocus={() => { setFocus(true); setText(shown); }}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => { setFocus(false); send(text); }}
          onKeyDown={(e) => { if (e.key === "Enter") { send(text); (e.target as HTMLInputElement).blur(); } }} />
        <span className={styles.stepUnit}>{suffix.trim()}</span>
      </span>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => onChange(clamp(value + step))}
        disabled={!wrap && value >= max}>+</button>
    </div>
  );
}

function ScoreBars({ sc }: { sc: NonNullable<SiteAnswer["scores"]>["sides"][number] }) {
  return (
    <div className={styles.scores}>
      {SCORE_LABELS.map(([k, label]) => (
        <div key={k} className={styles.scoreRow}>
          <span>{label}</span>
          <span className={styles.bar}><span style={{ width: `${sc[k] * 10}%`, background: sc[k] >= 7 ? "var(--pw-ok)" : sc[k] >= 5 ? "#d4a017" : "var(--pw-danger)" }} /></span>
          <span className={styles.scoreNum}>{fmt(sc[k])}</span>
        </div>
      ))}
      {sc.reasons.length > 0 && <p className={styles.note}>{sc.reasons.join("; ")}</p>}
    </div>
  );
}

/** A score out of 10 as a small coloured pill: green good, amber middling, red weak. */
function Score({ v }: { v: number }) {
  const tone = v >= 7 ? styles.scoreGood : v >= 5 ? styles.scoreMid : styles.scoreLow;
  return <span className={`${styles.score} ${tone}`}>{fmt(v)}</span>;
}

function BackRow({ onSelect, title, icon }: { onSelect: (s: Selection) => void; title: string; icon?: ReactNode }) {
  return (
    <div className={styles.backRow}>
      <button type="button" className={styles.backBtn} onClick={() => onSelect(null)} aria-label="Back to the overview" title="Back (Esc)">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden><path d="m15 6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {icon}
      <h4>{title}</h4>
    </div>
  );
}

/** A number box that only sends a value when it is a real number (typing "-" or "" is allowed
 *  while editing and is not sent). */
function NumField({ label, value, min, max, step = 0.5, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
}) {
  const shown = Math.round(value * 100) / 100;
  const [text, setText] = useState(String(shown));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setText(String(shown)); }, [shown, focus]);
  const send = (t: string) => {
    const v = Number(t);
    if (t.trim() !== "" && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
  };
  return (
    <label className={styles.field}>{label}
      <input type="number" min={min} max={max} step={step} value={focus ? text : String(shown)}
        onFocus={() => { setFocus(true); setText(String(shown)); }}
        onChange={(ev) => setText(ev.target.value)}
        onBlur={() => { setFocus(false); send(text); }}
        onKeyDown={(ev) => { if (ev.key === "Enter") { send(text); (ev.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}
