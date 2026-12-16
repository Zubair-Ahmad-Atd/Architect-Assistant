"use client";
// Right-hand panel: the selected side (what it faces, road width, neighbour, level, noise),
// the selected corner or object, or else a list of all sides with their scores.

import { useEffect, useState } from "react";

import { bearing, compass, fmt, outwardNormal } from "@/lib/plot/geometry";
import { TAG_COLOUR, TAG_LABEL, TAGS, edgeWithTag, type EditorState, type Edge, type SiteAnswer, type Tag } from "@/lib/plot/site";
import {
  FEATURE_INFO, FEATURE_KINDS, hasHeight, readFeature, readPoint, type Feature, type FeatureKind,
} from "@/lib/plot/surroundings";
import type { Selection } from "./PlotStep";
import { SymbolSwatch } from "./Symbols";
import styles from "./plot.module.css";

type Props = {
  state: EditorState;
  selection: Selection;
  scores: SiteAnswer["scores"];
  sides: number[];
  angles: number[];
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

export default function SidePanel(p: Props) {
  const { state, selection } = p;

  if (!state.closed) {
    return (
      <div className={styles.panel}>
        <h3>Sides</h3>
        <p className={styles.muted}>Draw and close the plot to tag its sides.</p>
      </div>
    );
  }

  if (selection?.kind === "corner") {
    const i = selection.index;
    return (
      <div className={styles.panel}>
        <h3>Corner {i + 1}</h3>
        <p>Inside angle {fmt(p.angles[i] ?? 0)}°</p>
        <button type="button" className={styles.tool} disabled={state.corners.length <= 3}
          onClick={() => p.onRemoveCorner(i)}>Remove corner</button>
        <BackLink onSelect={p.onSelect} />
      </div>
    );
  }

  if (selection?.kind === "object") {
    const o = state.objects.find((x) => x.id === selection.id);
    if (!o) return null;
    return (
      <div className={styles.panel}>
        <h3 className={styles.panelHead}><SymbolSwatch kind={o.kind} /> {o.kind === "tree" ? "Tree" : "Electric pole"}</h3>
        {(() => {
          const g = readPoint({ x: o.x_ft, y: o.y_ft }, state.corners);
          return (
            <>
              <p className={styles.muted}>
                {g ? `${g.state === "inside" ? "Inside the plot" : "Outside the plot"}, near side ${g.side + 1}.` : ""} Drag it to move.
              </p>
              {g && (
                <NumField label={`Distance from wall (side ${g.side + 1}), ft`} value={g.gap} min={0} max={500}
                  onChange={(v) => p.onObjectField(o.id, "gap", v)} />
              )}
            </>
          );
        })()}
        {o.kind === "tree" && (
          <NumField label="Canopy across, ft" value={o.size_ft ?? 15} min={0.5} max={150}
            onChange={(v) => p.onObjectField(o.id, "size", v)} />
        )}
        <div className={styles.radio} role="radiogroup" aria-label="Keep or remove">
          {(["keep", "remove"] as const).map((a) => (
            <label key={a}>
              <input type="radio" name="action" checked={o.action === a} onChange={() => p.onObject(o.id, a)} />
              {a === "keep" ? "Keep" : "Remove"}
            </label>
          ))}
        </div>
        <button type="button" className={styles.tool} onClick={() => p.onRemoveObject(o.id)}>Delete from drawing</button>
        <BackLink onSelect={p.onSelect} />
      </div>
    );
  }

  if (selection?.kind === "feature") {
    const f = state.features.find((x) => x.id === selection.id);
    if (!f) return null;
    return <FeaturePanel {...p} f={f} />;
  }

  if (selection?.kind === "side") {
    const i = selection.index;
    const e = state.edges[i];
    if (!e) return null;
    const sc = p.scores?.sides[i];
    const faces = sc?.faces ?? compass(bearing(outwardNormal(state.corners, i), state.north_deg));
    const set = (patch: Partial<Edge>) => p.onEdge(i, { ...e, ...patch });
    const num = (v: number) => (Number.isFinite(v) ? v : undefined);
    const hasNeighbour = e.tag === "building" || e.tag === "mosque" || e.tag === "school";
    return (
      <div className={styles.panel}>
        <h3>Side {i + 1}</h3>
        <p className={styles.muted}>{fmt(p.sides[i] ?? 0)} ft · faces {faces}</p>
        <label className={styles.field}>Faces
          <select value={e.tag} onChange={(ev) => p.onEdge(i, edgeWithTag(e, ev.target.value as Tag))}>
            {TAGS.map((t) => <option key={t} value={t}>{TAG_LABEL[t]}</option>)}
          </select>
        </label>
        {e.tag === "road" && (
          <label className={styles.field}>Road width, ft
            <input type="number" min={5} max={300} step={1} value={e.road_width_ft ?? 30}
              onChange={(ev) => set({ road_width_ft: Math.min(300, Math.max(5, num(ev.target.valueAsNumber) ?? 30)) })} />
          </label>
        )}
        {hasNeighbour && (
          <>
            <label className={styles.field}>Neighbour height, ft
              <input type="number" min={0} max={500} step={1} value={e.neighbour_height_ft ?? ""}
                placeholder={e.tag === "building" ? "20" : "15"}
                onChange={(ev) => set({ neighbour_height_ft: num(ev.target.valueAsNumber) })} />
            </label>
            <label className={styles.field}>Gap to their wall, ft
              <input type="number" min={0} max={500} step={0.5} value={e.gap_ft ?? ""}
                placeholder={e.tag === "building" ? "0" : "10"}
                onChange={(ev) => set({ gap_ft: num(ev.target.valueAsNumber) })} />
            </label>
          </>
        )}
        <label className={styles.field}>Their ground level vs ours, ft
          <input type="number" min={-20} max={20} step={0.5} value={e.level_diff_ft}
            onChange={(ev) => set({ level_diff_ft: Math.min(20, Math.max(-20, num(ev.target.valueAsNumber) ?? 0)) })} />
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={e.noisy} onChange={(ev) => set({ noisy: ev.target.checked })} /> Noisy
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={e.privacy} onChange={(ev) => set({ privacy: ev.target.checked })} /> People can look in
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={e.is_front} onChange={(ev) => set({ is_front: ev.target.checked })} /> Front of the plot
        </label>

        {sc && (
          <div className={styles.scores} aria-label={`Scores for side ${i + 1}`}>
            {SCORE_LABELS.map(([k, label]) => (
              <div key={k} className={styles.scoreRow}>
                <span>{label}</span>
                <span className={styles.bar}><span style={{ width: `${sc[k] * 10}%` }} /></span>
                <span className={styles.scoreNum}>{fmt(sc[k])}</span>
              </div>
            ))}
            {sc.reasons.length > 0 && <p className={styles.muted}>{sc.reasons.join("; ")}</p>}
          </div>
        )}
        <BackLink onSelect={p.onSelect} />
      </div>
    );
  }

  // nothing selected: all sides
  const best = p.scores?.best;
  return (
    <div className={styles.panel}>
      <h3>Sides</h3>
      <p className={styles.muted}>Click a side (here or on the plot) to edit it.</p>
      <ul className={styles.sideList}>
        {state.edges.map((e, i) => {
          const sc = p.scores?.sides[i];
          return (
            <li key={i}>
              <button type="button" onClick={() => p.onSelect({ kind: "side", index: i })}>
                <span className={styles.swatch} style={{ background: TAG_COLOUR[e.tag] }} aria-hidden />
                <span className={styles.sideName}>Side {i + 1} · {TAG_LABEL[e.tag].replace(" / empty plot", "")}</span>
                <span className={styles.muted}>{sc ? `${sc.faces} · ${fmt(sc.total)}/10` : `${fmt(p.sides[i] ?? 0)} ft`}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <h3 style={{ marginTop: 6 }}>Surroundings</h3>
      {state.features.length === 0 && state.objects.length === 0
        ? <p className={styles.muted}>Nothing yet. Drag a road, school, park… from the left onto the drawing.</p>
        : (
          <ul className={styles.sideList}>
            {state.features.map((f) => {
              const r = readFeature(f, state.corners, state.north_deg);
              const g = r.gap;
              return (
                <li key={f.id}>
                  <button type="button" onClick={() => p.onSelect({ kind: "feature", id: f.id })}>
                    <SymbolSwatch kind={f.kind} size={18} />
                    <span className={styles.sideName}>{f.name?.trim() || FEATURE_INFO[f.kind].label}</span>
                    <span className={styles.muted}>
                      {!g ? "" : g.state === "overlap" || g.state === "inside" ? "overlaps!" : `${fmt(g.gap)} ft · side ${g.side + 1}`}
                    </span>
                  </button>
                </li>
              );
            })}
            {state.objects.map((o) => {
              const g = readPoint({ x: o.x_ft, y: o.y_ft }, state.corners);
              return (
                <li key={o.id}>
                  <button type="button" onClick={() => p.onSelect({ kind: "object", id: o.id })}>
                    <SymbolSwatch kind={o.kind} size={18} />
                    <span className={styles.sideName}>{o.kind === "tree" ? "Tree" : "Electric pole"}{o.action === "remove" ? " (remove)" : ""}</span>
                    <span className={styles.muted}>{g ? `${fmt(g.gap)} ft ${g.state === "inside" ? "in" : "out"}` : ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      {best && (
        <div className={styles.best}>
          <h4>Best side for</h4>
          <ul>
            {SCORE_LABELS.map(([k, label]) => (
              <li key={k}>{label}: side {best[k] + 1} ({p.scores!.sides[best[k]].faces})</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function BackLink({ onSelect }: { onSelect: (s: Selection) => void }) {
  return <button type="button" className={styles.link} onClick={() => onSelect(null)}>← All sides</button>;
}

/** The selected surrounding: what it is, its size and turn, how far it is from the plot wall,
 *  and what the side it faces scores. Every number here can be typed. */
function FeaturePanel(p: Props & { f: Feature }) {
  const { f, state } = p;
  const info = FEATURE_INFO[f.kind];
  const r = readFeature(f, state.corners, state.north_deg);
  const g = r.gap;
  const sc = g ? p.scores?.sides[g.side] : undefined;
  const overl = g && (g.state === "overlap" || g.state === "inside");
  return (
    <div className={styles.panel}>
      <h3 className={styles.panelHead}><SymbolSwatch kind={f.kind} /> {f.name?.trim() || info.label}</h3>
      <label className={styles.field}>What is it
        <select value={f.kind} onChange={(ev) => {
          const kind = ev.target.value as FeatureKind;
          const h = FEATURE_INFO[kind].height;
          p.onFeature(f.id, { kind, height_ft: h === undefined ? undefined : f.height_ft ?? h });
        }}>
          {FEATURE_KINDS.map((k) => <option key={k} value={k}>{FEATURE_INFO[k].label}</option>)}
        </select>
      </label>
      <label className={styles.field}>Name (optional)
        <input type="text" maxLength={60} value={f.name ?? ""} placeholder={f.kind === "road" ? "e.g. Main Shahrah" : "e.g. City School"}
          onChange={(ev) => p.onFeature(f.id, { name: ev.target.value || undefined })} />
      </label>

      <div className={styles.pair}>
        <NumField label={f.kind === "road" || f.kind === "nala" ? "Length, ft" : "Length (along), ft"} value={f.length_ft}
          min={1} max={3000} onChange={(v) => p.onFeatureSize(f.id, { length_ft: v })} />
        <NumField label={f.kind === "road" ? "Road width, ft" : f.kind === "nala" ? "Nala width, ft" : "Width (deep), ft"}
          value={f.width_ft} min={1} max={1000} onChange={(v) => p.onFeatureSize(f.id, { width_ft: v })} />
      </div>

      {g && (
        <NumField label={`Distance from plot wall (side ${g.side + 1}), ft`} value={g.gap} min={0} max={2000}
          onChange={(v) => p.onFeatureGap(f.id, v)} />
      )}
      {overl && <p className={styles.errText}>It overlaps the plot. Type a distance above (0 puts it against the wall).</p>}

      <div className={styles.pair}>
        <NumField label="Turn, °" value={f.angle_deg} min={-360} max={360} step={1}
          onChange={(v) => p.onFeature(f.id, { angle_deg: v })} />
        {g && (
          <button type="button" className={styles.tool} style={{ alignSelf: "flex-end" }}
            onClick={() => p.onAlignFeature(f.id, g.side)} title="Turn it to run along the wall it faces">
            Line up with side {g.side + 1}
          </button>
        )}
      </div>

      {hasHeight(f.kind) && (
        <NumField label="Height, ft" value={f.height_ft ?? info.height ?? 0} min={0} max={500}
          onChange={(v) => p.onFeature(f.id, { height_ft: v })} />
      )}

      <div className={styles.readings} aria-label="Readings">
        <h4>Readings</h4>
        <dl>
          <dt>Size</dt><dd>{fmt(f.length_ft)} × {fmt(f.width_ft)} ft</dd>
          <dt>Area</dt><dd>{fmt(r.area_sqft, 0)} sq ft ({fmt(r.area_sqft / 9, 0)} sq yd)</dd>
          {g && <><dt>From wall</dt><dd>{overl ? "overlaps" : g.gap < 0.05 ? "0 ft (touching)" : `${fmt(g.gap)} ft`}</dd></>}
          {g && <><dt>Faces</dt><dd>Side {g.side + 1} ({fmt(p.sides[g.side] ?? 0)} ft){r.faces ? `, ${r.faces} side` : ""}</dd></>}
          {r.direction && <><dt>Lies</dt><dd>{r.direction} of the plot</dd></>}
          {f.height_ft !== undefined && hasHeight(f.kind) && <><dt>Height</dt><dd>{fmt(f.height_ft)} ft (~{Math.max(1, Math.round(f.height_ft / 10))} floor{f.height_ft >= 20 ? "s" : ""})</dd></>}
          {g && g.gap <= 100 && <><dt>Side {g.side + 1} set to</dt><dd>{info.tag === "open" ? "Open / empty plot" : info.label}</dd></>}
        </dl>
        {g && g.gap > 100 && <p className={styles.muted}>More than 100 ft away, so it does not change the side scores.</p>}
      </div>

      {sc && g && g.gap <= 100 && (
        <div className={styles.scores} aria-label={`Scores for side ${g.side + 1}`}>
          <span className={styles.muted}>Side {g.side + 1} scores</span>
          {SCORE_LABELS.map(([k, label]) => (
            <div key={k} className={styles.scoreRow}>
              <span>{label}</span>
              <span className={styles.bar}><span style={{ width: `${sc[k] * 10}%` }} /></span>
              <span className={styles.scoreNum}>{fmt(sc[k])}</span>
            </div>
          ))}
          {sc.reasons.length > 0 && <p className={styles.muted}>{sc.reasons.join("; ")}</p>}
        </div>
      )}

      <div className={styles.pair}>
        <button type="button" className={styles.tool} onClick={() => p.onDuplicateFeature(f.id)}>Duplicate</button>
        <button type="button" className={styles.tool} onClick={() => p.onRemoveFeature(f.id)}>Delete</button>
      </div>
      <BackLink onSelect={p.onSelect} />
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
