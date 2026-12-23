"use client";
// Phase 3: the plot editor. Draw the plot (corners, typed sides, or a template), tag what is
// on each side, place trees and poles, turn north, then save. Scores come from the server.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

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
import { area as areaText, len, SQFT_TO_SQM, useUnits, type Units } from "@/lib/plot/units";
import LenInput from "./LenInput";
import Palette from "./Palette";
import type { CanvasTool, FieldEdit, PaletteItem } from "./PlotCanvas";
import SidePanel, { type ShapeKind } from "./SidePanel";
import SidesTable from "./SidesTable";
import { ScreenButton, useCanvasScreen } from "../useCanvasScreen";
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


export default function PlotStep({ projectId, focus }: { projectId: string; focus: "plot" | "surroundings" | "site" }) {
  const screen = useCanvasScreen();
  const [showTools, setShowTools] = useState(false);
  const [hist, setHist] = useState<History<EditorState>>(() => start(emptyState()));
  const [live, setLive] = useState<EditorState | null>(null);       // while dragging, not in history
  const [selection, setSelection] = useState<Selection>(null);
  const [tool, setTool] = useState<CanvasTool>("draw");
  const [shapeOpen, setShapeOpen] = useState<ShapeKind | null>(null);     // the Shape pop-up, and which tab
  const [show, setShow] = useState({ envelope: true, dims: true, grid: true });
  const [fitKey, setFitKey] = useState(0);
  const [answer, setAnswer] = useState<SiteAnswer | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [rectIn, setRectIn] = useState({ w: 45, d: 54, cw: 15, cd: 18 });
  const [envelope, setEnvelope] = useState<Envelope | null>(null);      // Phase 4
  const [units, setUnits] = useUnits();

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
          setTool("select");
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
  const handleKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (canSave) void save(); return; }
    if (!mod && !e.altKey && !e.repeat) {
      const k = e.key.toLowerCase();
      if (k === "v") { setTool("select"); return; }
      if (k === "d") { setTool("draw"); return; }
      if (k === "h") { setTool("pan"); return; }
    }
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
    } else if (e.key === "Escape" && !screen.full) { setSelection(null); setShapeOpen(null); }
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
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => handleKey(e);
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
  // Discard the previous outline before painting an open plot.
  if (!state.closed && envelope !== null) setEnvelope(null);
  useEffect(() => {
    if (!state.closed || localProblem || live) return;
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
    setTool("select");
    setShapeOpen(null);
    setFitKey((k) => k + 1);
  }

  function addCorner(p: Pt) {
    // with Draw picked on a finished plot, the first click starts a new outline (Ctrl+Z undoes it)
    if (hist.present.closed) setSelection(null);
    edit((s) => (s.closed
      ? { ...s, corners: [p], closed: false, source: { mode: "corners" } }
      : { ...s, corners: [...s.corners, p], source: { mode: "corners" } }));
  }
  function closeShape() {
    edit((s) => ({ ...s, closed: true, edges: fitEdges(s.edges, s.corners.length) }));
    setTool("select");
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

  const canSave = state.closed && !localProblem;
  const clearPlot = () => { commit({ ...emptyState(), north_deg: hist.present.north_deg }); setSelection(null); setTool("draw"); };

  // a hint only where it teaches something; the rest lives under the gear (Shortcuts)
  const hint = tool === "pan"
    ? "Drag to move the view · press V to go back to Select"
    : !state.closed
      ? tool !== "draw"
        ? "Pick Draw (D) and click the grid to place corners, or use Shape"
        : state.corners.length === 0
          ? "Click the grid to place the first corner, or pick a Shape below"
          : state.corners.length < 3
            ? "Keep clicking to add corners · Backspace removes the last one"
            : "Click the first corner (blue ring) to close the plot"
      : tool === "draw"
        ? "Click the grid to start a new outline · Ctrl+Z brings the old one back"
        : undefined;

  const saveLabel = saveStatus || (dirty ? "Unsaved changes" : answer ? "All changes saved" : "Not saved yet");

  return (
    <div ref={screen.ref} className={`${styles.wrap} ${styles.full}`} data-expanded={screen.full} data-tools={showTools}>
      <div className={styles.studio}>
        <div className={styles.stage}>
          <PlotCanvas
            state={state}
            selection={selection}
            fitKey={fitKey}
            units={units}
            hint={hint}
            tool={tool}
            show={show}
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

          {/* top left: plot area, like the floor picker in the reference */}
          <div className={`${styles.float} ${styles.topLeft}`} aria-live="polite">
            <div className={styles.areaPill}>
              {area !== null ? (
                <><strong>{fmt(area / SQFT_PER_SQYD)} sq yd</strong><span>{areaText(area, units)}</span></>
              ) : <span>{state.corners.length ? `${state.corners.length} corner${state.corners.length > 1 ? "s" : ""}` : "No plot yet"}</span>}
            </div>
            {envelope && <RulesPill env={envelope} units={units} />}
          </div>

          {(localProblem || serverError) && <p className={styles.errorToast} role="alert">{localProblem ?? serverError}</p>}

          {/* top right: undo / redo, then view settings */}
          <div className={`${styles.float} ${styles.topRight}`}>
            <div className={styles.pillGroup} role="group" aria-label="History">
              <IconBtn label="Undo (Ctrl+Z)" onClick={doUndo} disabled={!hist.past.length} d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
              <IconBtn label="Redo (Ctrl+Y)" onClick={doRedo} disabled={!hist.future.length} d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
            </div>
            <div className={styles.pillGroup}>
              {screen.full && <button type="button" className={styles.pillBtn} aria-pressed={showTools}
                aria-label={showTools ? "Hide panels" : "Site tools"} title={showTools ? "Hide panels" : "Site tools"}
                onClick={() => setShowTools(v => !v)}>
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                  <rect x="2" y="3" width="16" height="14" rx="2" /><path d="M12 3v14" />
                </svg>
              </button>}
              <ScreenButton screen={screen} label="Full screen plot" className={styles.pillBtn} compact />
            </div>
            <ViewMenu show={show} onShow={setShow} onClear={clearPlot} canClear={state.corners.length > 0 || state.features.length > 0} />
          </div>

          {/* bottom: shape and library pop-ups, then the three tools */}
          <div className={styles.dock} role="toolbar" aria-label="Drawing tools">
            <ShapeMenu open={shapeOpen} onOpen={setShapeOpen} units={units} rectIn={rectIn} setRectIn={setRectIn}
              onMake={(pts, source) => newShape(pts, source)}
              fromDrawing={state.closed ? { lengths: sides, angles } : null}
              initialSides={state.source.mode === "sides" ? state.source : null} />
            <span className={styles.dockSep} />
            <Palette closed={state.closed} sideSelected={selection?.kind === "side"} onPick={(item) => applyItem(item)} />
            <span className={styles.dockSep} />
            <div className={styles.tools} role="radiogroup" aria-label="Tool">
              <ToolBtn on={tool === "select"} label="Select" keyHint="V" onClick={() => setTool("select")}
                d="M5.5 4.5 18 11l-5.6 1.6L10 18.5z" />
              <ToolBtn on={tool === "draw"} label="Draw" keyHint="D" onClick={() => setTool("draw")}
                d="M4.5 19.5 5.5 15 15.5 5a2.1 2.1 0 0 1 3 3l-10 10zM13.5 7l3 3" />
              <ToolBtn on={tool === "pan"} label="Pan" keyHint="H" onClick={() => setTool("pan")}
                d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />
            </div>
          </div>
        </div>

        <aside className={styles.inspector}>
          <SidePanel
            state={state}
            selection={selection}
            scores={scores}
            sides={sides}
            angles={angles}
            units={units}
            focus={focus}
            area={area}
            buildable={envelope ? envelope.buildable.area_sqft : null}
            save={{ label: saveLabel, canSave, onSave: () => void save() }}
            onUnits={setUnits}
            onNorth={setNorth}
            onSlope={(v) => edit((s) => ({ ...s, slope_pct: v }))}
            onLevel={(v) => edit((s) => ({ ...s, level_above_road_ft: clampNum(v, -20, 20) }))}
            onPick={(item) => applyItem(item)}
            onShape={(k) => setShapeOpen(k)}
            onClear={clearPlot}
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

function Num({ label, units, value, onChange }: { label: string; units: Units; value: number; onChange: (v: number) => void }) {
  return (
    <div className={styles.num}>
      <LenInput label={label} units={units} value={value} min={1} max={1000} onChange={(v) => onChange(v ?? 0)} />
    </div>
  );
}

function IconBtn({ label, d, onClick, disabled, danger }: { label: string; d: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" className={`${styles.pillBtn} ${danger ? styles.iconDanger : ""}`} onClick={onClick} disabled={disabled}
      title={label} aria-label={label}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
    </button>
  );
}

/** Close a pop-up on Escape or a click outside it. */
function useDismiss(open: boolean, ref: React.RefObject<HTMLDivElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); };
  }, [open, ref, close]);
}

function ToolBtn({ on, label, keyHint, d, onClick }: { on: boolean; label: string; keyHint: string; d: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} title={`${label} (${keyHint})`}
      className={`${styles.toolBtn} ${on ? styles.toolBtnOn : ""}`} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
      {on && <span>{label}</span>}
    </button>
  );
}

const SHAPE_TABS: [ShapeKind, string][] = [["rect", "Rectangle"], ["l", "L-shape"], ["sides", "Type sides"]];

/** "Shape": start the plot from a rectangle, an L-shape or typed sides. Opens upwards from the dock. */
function ShapeMenu({ open, onOpen, units, rectIn, setRectIn, onMake, fromDrawing, initialSides }: {
  open: ShapeKind | null; onOpen: (k: ShapeKind | null) => void; units: Units;
  rectIn: { w: number; d: number; cw: number; cd: number }; setRectIn: (v: { w: number; d: number; cw: number; cd: number }) => void;
  onMake: (pts: Pt[], source?: EditorState["source"]) => void;
  fromDrawing: { lengths: number[]; angles: number[] } | null;
  initialSides: { lengths: number[]; angles: number[] } | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onOpen(null), [onOpen]);
  useDismiss(open !== null, ref, close);
  const sq = open === "l" ? rectIn.w * rectIn.d - rectIn.cw * rectIn.cd : rectIn.w * rectIn.d;
  return (
    <div className={styles.addWrap} ref={ref}>
      <button type="button" className={`${styles.dockBtn} ${open ? styles.dockBtnOn : ""}`} aria-expanded={open !== null}
        aria-haspopup="dialog" onClick={() => onOpen(open ? null : "rect")} title="Start from a rectangle, an L-shape or typed sides">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <rect x="4.5" y="4.5" width="15" height="15" rx="1" /><circle cx="4.5" cy="4.5" r="1.6" fill="#fff" /><circle cx="19.5" cy="4.5" r="1.6" fill="#fff" />
          <circle cx="4.5" cy="19.5" r="1.6" fill="#fff" /><circle cx="19.5" cy="19.5" r="1.6" fill="#fff" />
        </svg>
        <span>Shape</span>
        <svg className={styles.caret} width="14" height="14" viewBox="0 0 24 24" aria-hidden><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className={`${styles.library} ${open === "sides" ? styles.libraryWide : ""}`} role="dialog" aria-label="Plot shape">
          <div className={styles.segFull} role="tablist">
            {SHAPE_TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={open === k}
                className={`${styles.segBtn} ${open === k ? styles.segBtnOn : ""}`} onClick={() => onOpen(k)}>{label}</button>
            ))}
          </div>
          {open === "sides" ? (
            <SidesTable fromDrawing={fromDrawing} initial={initialSides}
              onApply={(pts, lengths, anglesAt) => onMake(pts, { mode: "sides", lengths, angles: anglesAt })} />
          ) : (
            <form className={styles.shapeForm}
              onSubmit={(e) => {
                e.preventDefault();
                onMake(open === "rect" ? rect(rectIn.w, rectIn.d) : lShape(rectIn.w, rectIn.d, rectIn.cw, rectIn.cd));
              }}>
              <div className={styles.pair}>
                <Num label="Width (front)" units={units} value={rectIn.w} onChange={(w) => setRectIn({ ...rectIn, w })} />
                <Num label="Depth" units={units} value={rectIn.d} onChange={(d) => setRectIn({ ...rectIn, d })} />
              </div>
              {open === "l" && (
                <div className={styles.pair}>
                  <Num label="Cut-out width" units={units} value={rectIn.cw} onChange={(cw) => setRectIn({ ...rectIn, cw })} />
                  <Num label="Cut-out depth" units={units} value={rectIn.cd} onChange={(cd) => setRectIn({ ...rectIn, cd })} />
                </div>
              )}
              <div className={styles.shapeFoot}>
                <span className={styles.muted}><strong>{fmt(sq / 9)} sq yd</strong> · {areaText(sq, units === "ft" ? "ft" : "m")}</span>
                <button type="submit" className={styles.save}>Make plot</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/** Gear: what to show on the drawing, keyboard shortcuts, and Clear plot. */
function ViewMenu({ show, onShow, onClear, canClear }: {
  show: { envelope: boolean; dims: boolean; grid: boolean };
  onShow: (v: { envelope: boolean; dims: boolean; grid: boolean }) => void;
  onClear: () => void; canClear: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  const row = (k: keyof typeof show, label: string) => (
    <label className={styles.toggleRow}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className={styles.switch} checked={show[k]} onChange={(e) => onShow({ ...show, [k]: e.target.checked })} />
    </label>
  );
  return (
    <div className={styles.menuWrap} ref={ref}>
      <button type="button" className={`${styles.roundBtn} ${open ? styles.roundBtnOn : ""}`} aria-expanded={open} aria-label="View settings"
        title="View settings" onClick={() => setOpen((o) => !o)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </button>
      {open && (
        <div className={styles.menu} role="dialog" aria-label="View settings">
          <div className={styles.secLabel}><span>Show on the drawing</span></div>
          {row("envelope", "Buildable area (blue dashed)")}
          {row("dims", "Distances to the plot")}
          {row("grid", "Grid")}
          <div className={styles.secLabel}><span>Shortcuts</span></div>
          <dl className={styles.keys}>
            <dt>V · D · H</dt><dd>Select, Draw, Pan</dd>
            <dt>Space</dt><dd>Hold to pan</dd>
            <dt>F</dt><dd>Fit in view</dd>
            <dt>Ctrl Z · Ctrl Y</dt><dd>Undo, redo</dd>
            <dt>Ctrl S</dt><dd>Save</dd>
            <dt>Delete</dt><dd>Remove selected</dd>
            <dt>Arrows</dt><dd>Nudge (Shift = 5 ft)</dd>
            <dt>Double-click</dt><dd>On a side: add a corner</dd>
            <dt>Click a value</dt><dd>On the drawing: type it</dd>
          </dl>
          <button type="button" className={`${styles.ghostBtn} ${styles.ghostDanger}`} disabled={!canClear}
            onClick={() => { onClear(); setOpen(false); }}>Clear plot</button>
        </div>
      )}
    </div>
  );
}

const ROLE: Record<string, string> = { front: "Front", rear: "Rear", side: "Side" };

/** 21 Dec full screen: what the rules allow sits in a pill on the canvas and opens as a card,
 *  so nothing is left under the drawing to scroll down to. */
function RulesPill({ env, units }: { env: Envelope; units: Units }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  return (
    <div className={styles.menuWrap} ref={ref}>
      <button type="button" className={`${styles.areaPill} ${styles.rulesPill}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        title="What the city rules allow on this plot">
        <strong>{fmt(env.buildable.area_sqft, 0)} sq ft</strong><span>buildable · {env.allowed_floors <= 1 ? floorsLabel(env.allowed_floors) : `G + ${env.allowed_floors - 1}`}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden style={{ alignSelf: "center", transform: open ? "rotate(180deg)" : undefined }}><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {open && <div className={styles.rulesCard}><EnvelopeSummary env={env} units={units} /></div>}
    </div>
  );
}

/** Phase 4: what the rules allow on this plot, under the drawing. */
function EnvelopeSummary({ env, units }: { env: Envelope; units: Units }) {
  const unconfirmed = [...new Set([...env.assumed, ...env.needs_check])];
  const u2 = units === "both" ? "both" : units;
  return (
    <section className={styles.envelope} aria-live="polite" aria-label="What the rules allow">
      <div className={styles.envHead}>
        <h3>What the rules allow on this plot</h3>
        <span className={styles.muted}>Blue dashed line on the drawing = where you can build</span>
      </div>
      <div className={styles.stats}>
        <Stat label="Buildable area" value={`${fmt(env.buildable.area_sqft, 0)} sq ft`}
          sub={units === "ft" ? "inside the setbacks" : `${fmt(env.buildable.area_sqft * SQFT_TO_SQM, 1)} m² · inside the setbacks`} />
        <Stat label="Floors allowed" value={env.allowed_floors <= 1 ? floorsLabel(env.allowed_floors) : `Ground + ${env.allowed_floors - 1}`}
          sub={env.allowed_floors > 1 ? `${env.allowed_floors} floors` : undefined} />
        <Stat label="Max height" value={env.height_max_ft != null ? len(env.height_max_ft, units === "m" ? "m" : "ft", 0) : "—"}
          sub={env.height_max_ft != null && units === "both" ? len(env.height_max_ft, "m") : undefined} />
        <Stat label="Ground coverage" value={env.coverage_pct != null ? `${env.coverage_pct}%` : "—"}
          sub={env.coverage_cap_sqft != null ? `up to ${fmt(env.coverage_cap_sqft, 0)} sq ft` : undefined} />
        <Stat label="FAR" value={env.far != null ? `1 : ${env.far}` : "—"}
          sub={env.far_total_sqft != null ? `${fmt(env.far_total_sqft, 0)} sq ft in total` : undefined} />
      </div>
      <div className={styles.envCols}>
        <div>
          <h4>Most covered area per floor</h4>
          <table className={styles.envelopeTable}>
            <thead><tr><th>Floor</th><th>Area</th><th>Limited by</th></tr></thead>
            <tbody>
              {env.floors.map((f) => (
                <tr key={f.level}><td>{f.name}</td><td>{areaText(f.max_covered_sqft, u2)}</td><td><span className={styles.pill}>{LIMIT_LABEL[f.limited_by]}</span></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h4>Setbacks (empty space to leave)</h4>
          <ul className={styles.setbacks}>
            {env.sides.map((s) => (
              <li key={s.index}><span>Side {s.index + 1} <em>{ROLE[s.role] ?? s.role}</em></span><strong>{len(s.setback_ft, units)}</strong></li>
            ))}
            {env.chamfers.map((c) => (
              <li key={`c${c.corner}`}><span>Corner {c.corner + 1} <em>corner cut</em></span><strong>{len(c.length_ft, units)}</strong></li>
            ))}
          </ul>
        </div>
      </div>
      {env.notes.map((n, i) => <p key={i} className={styles.muted}>{n}</p>)}
      {unconfirmed.length > 0 && (
        <details className={styles.envelopeWarn}>
          <summary>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M12 4 2.5 20h19zM12 10v4.5M12 17.5h.01" /></svg>
            {unconfirmed.length} rule{unconfirmed.length > 1 ? "s" : ""} not confirmed yet. A licensed architect must check before use.
          </summary>
          <p>{env.signoff}</p>
          <div className={styles.codes}>{unconfirmed.map((c) => <code key={c}>{c}</code>)}</div>
        </details>
      )}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <strong>{value}</strong>
      {sub && <span className={styles.statSub}>{sub}</span>}
    </div>
  );
}
