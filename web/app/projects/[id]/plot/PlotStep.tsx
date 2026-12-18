"use client";
import { ScreenButton, useCanvasScreen } from "../useCanvasScreen";
// Phase 3: the plot editor. Draw the plot (corners, typed sides, or a template), tag what is
// on each side, place trees and poles, turn north, then save. Scores come from the server.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import { areaSqft, fmt, insideAngles, lShape, nearestSide, problem, rect, sideLengths, SQFT_PER_SQYD, type Pt } from "@/lib/plot/geometry";
import { push, redo, start, undo, type History } from "@/lib/plot/history";
import {
  checkSite, emptyState, fitEdges, fromAnswer, loadSite, saveSite,
  type EditorState, type Edge, type SiteAnswer,
} from "@/lib/plot/site";
import { checkEnvelope, floorsLabel, LIMIT_LABEL, outlines, saveEnvelope, type Envelope } from "@/lib/phase4/envelope";
import {
  alignToSide, gapToPlot, featureCorners, isFeatureKind, magnet, newId, placeFeature, setGap, setPointGap,
  syncEdges, type Feature,
} from "@/lib/plot/surroundings";
import Palette from "./Palette";
import type { FieldEdit, PaletteItem } from "./PlotCanvas";
import SidePanel from "./SidePanel";
import SidesTable from "./SidesTable";
import styles from "./plot.module.css";

// Konva needs the browser, so the canvas is never rendered on the server.
const PlotCanvas = dynamic(() => import("./PlotCanvas"), {
  ssr: false,
  loading: () => <div className={styles.canvasLoading}>Loading the drawing board…</div>,
});

export type Selection =
  | { kind: "side"; index: number }
  | { kind: "corner"; index: number }
  | { kind: "object"; id: string }
  | { kind: "feature"; id: string }
  | null;

type Tool = "draw" | "sides" | "rect" | "l";

export default function PlotStep({ projectId, focus }: { projectId: string; focus: "plot" | "surroundings" }) {
  const [hist, setHist] = useState<History<EditorState>>(() => start(emptyState()));
  const [live, setLive] = useState<EditorState | null>(null);       // while dragging, not in history
  const [selection, setSelection] = useState<Selection>(null);
  const screen = useCanvasScreen();
  const [showTools, setShowTools] = useState(false);
  const [tool, setTool] = useState<Tool>("draw");
  const [fitKey, setFitKey] = useState(0);
  const [answer, setAnswer] = useState<SiteAnswer | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [rectIn, setRectIn] = useState({ w: 45, d: 54, cw: 15, cd: 18 });
  const [envelope, setEnvelope] = useState<Envelope | null>(null);      // Phase 4

  const state = live ?? hist.present;
  const localProblem = state.closed ? problem(state.corners) : null;
  const area = state.closed && !localProblem ? areaSqft(state.corners) : null;

  // ---------------------------------------------------------------- load the saved site
  useEffect(() => {
    loadSite(projectId)
      .then((a) => {
        const s = fromAnswer(a);
        if (s) {
          setHist(start(s));
          setAnswer(a);
          setFitKey((k) => k + 1);
        }
      })
      .catch((e) => setServerError(e.message));
  }, [projectId]);

  // ---------------------------------------------------------------- history helpers
  const commit = useCallback((next: EditorState) => {
    setLive(null);
    setHist((h) => push(h, next));
    setDirty(true);
    setSaveStatus("");
  }, []);
  const edit = (fn: (s: EditorState) => EditorState) => commit(fn(hist.present));
  const doUndo = useCallback(() => { setLive(null); setHist(undo); setDirty(true); }, []);
  const doRedo = useCallback(() => { setLive(null); setHist(redo); setDirty(true); }, []);

  // keyboard: Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Delete removes the selected corner or object
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) { doRedo(); } else { doUndo(); } }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); }
    else if (e.key === "Delete" || e.key === "Backspace") {
      if (selection?.kind === "corner") { removeCorner(selection.index); e.preventDefault(); }
      else if (selection?.kind === "object") { removeObject(selection.id); e.preventDefault(); }
      else if (selection?.kind === "feature") { removeFeature(selection.id); e.preventDefault(); }
      else if (!hist.present.closed && hist.present.corners.length) {
        edit((s) => ({ ...s, corners: s.corners.slice(0, -1) }));
        e.preventDefault();
      }
    } else if (e.key === "Escape" && !screen.full) setSelection(null);
    else if (e.key.startsWith("Arrow") && (selection?.kind === "feature" || selection?.kind === "object")) {
      // nudge: 0.5 ft, or 5 ft with Shift
      const step = e.shiftKey ? 5 : 0.5;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
      e.preventDefault();
      const s = hist.present;
      if (selection.kind === "feature") {
        const f = s.features.find((x) => x.id === selection.id);
        if (f) commit(withFeatures(s, s.features.map((x) => (x.id === f.id ? { ...x, x_ft: x.x_ft + dx, y_ft: x.y_ft + dy } : x))));
      } else {
        commit({ ...s, objects: s.objects.map((o) => (o.id === selection.id ? { ...o, x_ft: o.x_ft + dx, y_ft: o.y_ft + dy } : o)) });
      }
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // ---------------------------------------------------------------- live scores from the server
  useEffect(() => {
    if (!state.closed || localProblem || live) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      checkSite(state, ctrl.signal)
        .then((a) => { setAnswer(a); setServerError(null); })
        .catch((e) => { if (e.name !== "AbortError") { setAnswer(null); setServerError(e.message); } });
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [state, localProblem, live]);

  // ---------------------------------------------------------------- Phase 4: buildable envelope
  useEffect(() => {
    if (!state.closed || localProblem || live) { if (!state.closed) setEnvelope(null); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      checkEnvelope(state, ctrl.signal)
        .then((a) => setEnvelope(a.envelope))
        .catch((e) => { if (e.name !== "AbortError") setEnvelope(null); });
    }, 400);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [state, localProblem, live]);

  // ---------------------------------------------------------------- shape actions
  function newShape(corners: Pt[], source: EditorState["source"] = { mode: "corners" }) {
    const s = hist.present;
    commit({ ...s, corners, closed: true, source, edges: fitEdges(s.edges, corners.length) });
    setSelection(null);
    setFitKey((k) => k + 1);
  }

  function addCorner(p: Pt) {
    edit((s) => ({ ...s, corners: [...s.corners, p], source: { mode: "corners" } }));
  }
  function closeShape() {
    edit((s) => ({ ...s, closed: true, edges: fitEdges(s.edges, s.corners.length) }));
    setFitKey((k) => k + 1);
  }
  function moveCorner(i: number, p: Pt, done: boolean) {
    const s = hist.present;
    const next = { ...s, source: { mode: "corners" as const }, corners: s.corners.map((c, j) => (j === i ? p : c)) };
    if (done) commit(next); else setLive(next);
  }
  function insertCorner(side: number, p: Pt) {
    edit((s) => {
      if (s.corners.length >= 50) return s;
      const corners = [...s.corners.slice(0, side + 1), p, ...s.corners.slice(side + 1)];
      const edges = [...s.edges.slice(0, side + 1), { ...s.edges[side] }, ...s.edges.slice(side + 1)];
      return { ...s, corners, edges, source: { mode: "corners" } };
    });
  }
  function removeCorner(i: number) {
    const s = hist.present;
    if (s.corners.length <= 3) return;
    commit({
      ...s, source: { mode: "corners" },
      corners: s.corners.filter((_, j) => j !== i),
      edges: s.edges.filter((_, j) => j !== i),
    });
    setSelection(null);
  }
  function moveObject(id: string, p: Pt, done: boolean) {
    const s = hist.present;
    const next = { ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, x_ft: p.x, y_ft: p.y } : o)) };
    if (done) commit(next); else setLive(next);
  }
  function removeObject(id: string) {
    edit((s) => ({ ...s, objects: s.objects.filter((o) => o.id !== id) }));
    setSelection(null);
  }
  // ---------------------------------------------------------------- surroundings (features)
  /** New list of features; the sides they face are re-tagged to match. */
  function withFeatures(s: EditorState, features: Feature[]): EditorState {
    return { ...s, features, edges: s.closed ? syncEdges(s.edges, s.corners, s.features, features) : s.edges };
  }
  function moveFeature(id: string, c: Pt, done: boolean) {
    const s = hist.present;
    let fs = s.features.map((f) => (f.id === id ? { ...f, x_ft: c.x, y_ft: c.y } : f));
    if (done && s.closed) fs = fs.map((f) => (f.id === id ? magnet(f, s.corners) : f));
    const next = withFeatures(s, fs);
    if (done) commit(next); else setLive(next);
  }
  function patchFeature(id: string, patch: Partial<Feature>) {
    const s = hist.present;
    commit(withFeatures(s, s.features.map((f) => (f.id === id ? { ...f, ...patch } : f))));
  }
  /** Change the size but keep the gap to the wall, so it grows away from the plot. */
  function resizeFeature(id: string, patch: Partial<Pick<Feature, "length_ft" | "width_ft">>) {
    const s = hist.present;
    commit(withFeatures(s, s.features.map((f) => {
      if (f.id !== id) return f;
      const next = { ...f, ...patch };
      if (!s.closed) return next;
      const g = gapToPlot(featureCorners(f), s.corners);
      return g && (g.state === "outside" || g.state === "touching") ? setGap(next, s.corners, g.gap) : next;
    })));
  }
  function featureGap(id: string, gap: number) {
    const s = hist.present;
    if (!s.closed) return;
    commit(withFeatures(s, s.features.map((f) => (f.id === id ? setGap(f, s.corners, gap) : f))));
  }
  function alignFeature(id: string, side: number) {
    const s = hist.present;
    if (!s.closed) return;
    commit(withFeatures(s, s.features.map((f) => (f.id === id ? alignToSide(f, s.corners, side) : f))));
  }
  function duplicateFeature(id: string) {
    const s = hist.present;
    const f = s.features.find((x) => x.id === id);
    if (!f) return;
    const u = { x: Math.cos((f.angle_deg * Math.PI) / 180), y: Math.sin((f.angle_deg * Math.PI) / 180) };
    const copy = { ...f, id: newId(), x_ft: f.x_ft + u.x * f.length_ft, y_ft: f.y_ft + u.y * f.length_ft };
    commit(withFeatures(s, [...s.features, copy]));
    setSelection({ kind: "feature", id: copy.id });
  }
  function removeFeature(id: string) {
    const s = hist.present;
    commit(withFeatures(s, s.features.filter((f) => f.id !== id)));
    setSelection(null);
  }
  function onField(e: FieldEdit) {
    const v = Math.max(0, e.value);
    if (e.target === "feature") {
      if (e.field === "gap") featureGap(e.id, Math.min(2000, v));
      else if (e.field === "length") resizeFeature(e.id, { length_ft: Math.min(3000, Math.max(1, v)) });
      else resizeFeature(e.id, { width_ft: Math.min(1000, Math.max(1, v)) });
    } else {
      const s = hist.present;
      edit((st) => ({
        ...st,
        objects: st.objects.map((o) => {
          if (o.id !== e.id) return o;
          if (e.field === "size") return { ...o, size_ft: Math.min(150, Math.max(0.5, v)) };
          if (!s.closed) return o;
          const q = setPointGap({ x: o.x_ft, y: o.y_ft }, s.corners, v);
          return { ...o, x_ft: q.x, y_ft: q.y };
        }),
      }));
    }
  }

  function setNorth(deg: number, done: boolean) {
    const next = { ...hist.present, north_deg: deg };
    if (done) commit(next); else setLive(next);
  }
  function setEdge(i: number, e: Edge) {
    edit((s) => ({ ...s, edges: s.edges.map((x, j) => (j === i ? e : x)) }));
  }

  /** Palette drop (or click with a side selected). */
  function applyItem(item: PaletteItem, at?: Pt) {
    const s = hist.present;
    if (item === "tree" || item === "electric_pole") {
      const c = at ?? centre(s.corners);
      const id = newId("o");
      commit({ ...s, objects: [...s.objects, { id, kind: item, x_ft: c.x, y_ft: c.y, action: "keep", ...(item === "tree" ? { size_ft: 15 } : {}) }] });
      setSelection({ kind: "object", id });
      return;
    }
    if (!s.closed) return;
    if (isFeatureKind(item)) {
      // dropped where it was let go; clicked: in front of the selected side (or side 1)
      const side = at ? nearestSide(s.corners, at) : selection?.kind === "side" ? selection.index : 0;
      const a = s.corners[side], b = s.corners[(side + 1) % s.corners.length];
      const where = at ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const f = placeFeature(item, where, s.corners, side, s.features);
      commit(withFeatures(s, [...s.features, f]));
      setSelection({ kind: "feature", id: f.id });
      return;
    }
    const i = at ? nearestSide(s.corners, at) : selection?.kind === "side" ? selection.index : -1;
    if (i < 0) return;
    // "Noisy side": mark the side the item was dropped on (or the selected side)
    const edges = s.edges.map((e, j) => (j === i ? { ...e, noisy: !e.noisy } : e));
    commit({ ...s, edges });
    setSelection({ kind: "side", index: i });
  }

  async function save() {
    setSaveStatus("Saving…");
    try {
      const a = await saveSite(projectId, hist.present);
      setAnswer(a);
      setEnvelope((await saveEnvelope(projectId)).envelope);     // Phase 4: store it in PostGIS
      setDirty(false);
      setServerError(null);
      setSaveStatus("Saved");
    } catch (e) {
      setSaveStatus("");
      setServerError(e instanceof ApiError ? e.message : String(e));
    }
  }

  const scores = answer?.scores ?? null;
  const angles = useMemo(() => (state.closed ? insideAngles(state.corners) : []), [state]);
  const sides = useMemo(() => (state.closed ? sideLengths(state.corners) : []), [state]);

  const hint = !state.closed
    ? state.corners.length === 0
      ? "Click on the grid to place the first corner, or pick Rectangle, L-shape or Type sides above."
      : state.corners.length < 3
        ? "Keep clicking to add corners. Backspace removes the last one."
        : "Click the first corner (red ring) to close the plot."
    : focus === "surroundings"
      ? "Drag Road, School, Park… next to the plot: it lines up with the nearest wall. Drag it to move, pull the handles to resize or turn, click a measurement to type it. Arrow keys nudge (Shift = 5 ft)."
      : "Drag corners to adjust (snaps to 0.5 ft). Double-click a side to add a corner.";

  return (
    <div className={styles.wrap} ref={screen.ref} data-full={screen.full} data-tools={showTools}>
      <div className={styles.toolbar} role="toolbar" aria-label="Plot tools">
        <div className={styles.group}>
          {([["draw", "Draw corners"], ["sides", "Type sides"], ["rect", "Rectangle"], ["l", "L-shape"]] as const).map(([k, label]) => (
            <button key={k} type="button" className={`${styles.tool} ${tool === k ? styles.toolOn : ""}`}
              aria-pressed={tool === k} onClick={() => setTool(k)}>{label}</button>
          ))}
        </div>
        <div className={styles.group}>
          {screen.full && <button type="button" className={styles.tool} aria-pressed={showTools} onClick={() => setShowTools(v => !v)}>
            {showTools ? "Hide panels" : "Site tools"}
          </button>}
          <button type="button" className={styles.tool} onClick={doUndo} disabled={!hist.past.length} title="Ctrl+Z">Undo</button>
          <button type="button" className={styles.tool} onClick={doRedo} disabled={!hist.future.length} title="Ctrl+Y">Redo</button>
          <button type="button" className={styles.tool} onClick={() => setFitKey((k) => k + 1)}>Fit</button>
          <button type="button" className={styles.tool}
            onClick={() => { commit({ ...emptyState(), north_deg: hist.present.north_deg }); setSelection(null); setTool("draw"); }}>
            Clear
          </button>
        </div>
        <div className={styles.area} aria-live="polite">
          {area !== null ? (
            <>
              <strong>{fmt(area / SQFT_PER_SQYD)} sq yd</strong>
              <span>{fmt(area, 0)} sq ft</span>
            </>
          ) : <span className={styles.muted}>Area shows when the plot is closed</span>}
        </div>
        <div className={styles.group}>
          <span className={styles.muted}>{saveStatus || (dirty ? "Not saved" : "")}</span>
          <button type="button" className={styles.save} onClick={save} disabled={!state.closed || !!localProblem}>Save</button>
        </div>
      </div>

      {(tool === "rect" || tool === "l") && (
        <form className={styles.template}
          onSubmit={(e) => {
            e.preventDefault();
            newShape(tool === "rect" ? rect(rectIn.w, rectIn.d) : lShape(rectIn.w, rectIn.d, rectIn.cw, rectIn.cd));
          }}>
          <Num label="Width (front), ft" value={rectIn.w} onChange={(w) => setRectIn({ ...rectIn, w })} />
          <Num label="Depth, ft" value={rectIn.d} onChange={(d) => setRectIn({ ...rectIn, d })} />
          {tool === "l" && (
            <>
              <Num label="Cut-out width, ft" value={rectIn.cw} onChange={(cw) => setRectIn({ ...rectIn, cw })} />
              <Num label="Cut-out depth, ft" value={rectIn.cd} onChange={(cd) => setRectIn({ ...rectIn, cd })} />
            </>
          )}
          <span className={styles.muted}>
            = {fmt((tool === "rect" ? rectIn.w * rectIn.d : rectIn.w * rectIn.d - rectIn.cw * rectIn.cd) / 9)} sq yd
          </span>
          <button type="submit" className={styles.save}>Make plot</button>
        </form>
      )}
      {tool === "sides" && (
        <SidesTable
          fromDrawing={state.closed ? { lengths: sides, angles } : null}
          initial={state.source.mode === "sides" ? state.source : null}
          onApply={(pts, lengths, anglesAt) => newShape(pts, { mode: "sides", lengths, angles: anglesAt })}
        />
      )}

      <div className={styles.body}>
        <aside className={styles.left}>
          <Palette closed={state.closed} sideSelected={selection?.kind === "side"} onPick={(item) => applyItem(item)} />
          <fieldset className={styles.fields}>
            <legend>Site</legend>
            <label>North (° clockwise from up)
              <input type="number" min={0} max={359} step={5} value={state.north_deg}
                onChange={(e) => setNorth(clampNum(e.target.valueAsNumber, 0, 359.9), true)} />
            </label>
            <input type="range" min={0} max={355} step={5} value={state.north_deg} aria-label="Turn north"
              onChange={(e) => setNorth(Number(e.target.value), false)}
              onPointerUp={(e) => setNorth(Number((e.target as HTMLInputElement).value), true)}
              onKeyUp={(e) => setNorth(Number((e.target as HTMLInputElement).value), true)} />
            <label>Slope, %
              <input type="number" min={0} max={100} step={0.5} value={state.slope_pct}
                onChange={(e) => edit((s) => ({ ...s, slope_pct: clampNum(e.target.valueAsNumber, 0, 100) }))} />
            </label>
            <label>Plot level above road, ft
              <input type="number" min={-20} max={20} step={0.5} value={state.level_above_road_ft}
                onChange={(e) => edit((s) => ({ ...s, level_above_road_ft: clampNum(e.target.valueAsNumber, -20, 20) }))} />
            </label>
          </fieldset>
        </aside>

        <div className={styles.centre}>
          <div className={styles.canvas}>
            <div className={styles.expand}>
              <ScreenButton screen={screen} label="Full screen plot" />
            </div>
            <PlotCanvas
              state={state}
              selection={selection}
              fitKey={fitKey}
              onSelect={setSelection}
              onAddCorner={addCorner}
              onClose={closeShape}
              onMoveCorner={moveCorner}
              onInsertCorner={insertCorner}
              onMoveObject={moveObject}
              onNorth={setNorth}
              onDropItem={applyItem}
              onMoveFeature={moveFeature}
              onFeatureBox={(id, box) => patchFeature(id, box)}
              onField={onField}
              envelope={outlines(envelope)}
            />
          </div>
          <p className={styles.hint}>{hint}</p>
          {(localProblem || serverError) && <p className={styles.error} role="alert">{localProblem ?? serverError}</p>}
          {envelope && <EnvelopeSummary env={envelope} />}
        </div>

        <aside className={styles.right}>
          <SidePanel
            state={state}
            selection={selection}
            scores={scores}
            sides={sides}
            angles={angles}
            onSelect={setSelection}
            onEdge={setEdge}
            onObject={(id, action) => edit((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, action } : o)) }))}
            onRemoveObject={removeObject}
            onRemoveCorner={removeCorner}
            onFeature={patchFeature}
            onFeatureSize={resizeFeature}
            onFeatureGap={featureGap}
            onAlignFeature={alignFeature}
            onDuplicateFeature={duplicateFeature}
            onRemoveFeature={removeFeature}
            onObjectField={(id, field, value) => onField({ target: "object", id, field, value })}
          />
        </aside>
      </div>
    </div>
  );
}

function centre(pts: Pt[]): Pt {
  if (!pts.length) return { x: 10, y: 10 };
  const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 };
}

const clampNum = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className={styles.num}>
      {label}
      <input type="number" min={1} max={1000} step={0.5} value={value}
        onChange={(e) => onChange(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0)} />
    </label>
  );
}

/** Phase 4: what the rules allow on this plot, under the drawing. */
function EnvelopeSummary({ env }: { env: Envelope }) {
  return (
    <div className={styles.envelope} aria-live="polite">
      <div className={styles.envelopeHead}>
        <strong>Buildable {fmt(env.buildable.area_sqft, 0)} sq ft</strong>
        <span>inside the dashed setback line</span>
        <strong>{floorsLabel(env.allowed_floors)}</strong>
        {env.height_max_ft != null && <span>max height {env.height_max_ft} ft</span>}
      </div>
      <table className={styles.envelopeTable}>
        <thead><tr><th>Floor</th><th>Most covered area</th><th>Limited by</th></tr></thead>
        <tbody>
          {env.floors.map((f) => (
            <tr key={f.level}><td>{f.name}</td><td>{fmt(f.max_covered_sqft, 0)} sq ft</td><td>{LIMIT_LABEL[f.limited_by]}</td></tr>
          ))}
        </tbody>
      </table>
      <p className={styles.muted}>
        Setbacks: {env.sides.map((s) => `side ${s.index + 1} ${s.role} ${fmt(s.setback_ft)} ft`).join(" · ")}
        {env.chamfers.length > 0 && ` · corner cut ${env.chamfers.map((c) => `${c.length_ft} ft`).join(", ")}`}
        {env.coverage_pct != null && ` · coverage ${env.coverage_pct}%`}{env.far != null && ` · FAR 1:${env.far}`}
      </p>
      {env.notes.map((n, i) => <p key={i} className={styles.muted}>{n}</p>)}
      {(env.needs_check.length > 0 || env.assumed.length > 0) && (
        <p className={styles.envelopeWarn}>
          Not confirmed yet: {[...new Set([...env.assumed, ...env.needs_check])].join(", ")}. {env.signoff}
        </p>
      )}
    </div>
  );
}
