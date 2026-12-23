"use client";
// The "2D plans" and "3D model" steps as one full-screen canvas editor (21 Dec, after
// CANVAS_UI_SPEC.md, phases 1 and 2). The plan canvas fills the screen under the top bar and every
// control floats over it:
//   top left      2D | 3D
//   top centre    floor picker
//   top right     undo / redo, gear (what to show, reset doors and windows)
//   right         inspector card: the floor, or the selected room, wall, door or window
//   bottom centre dock: Rooms ▾, Objects ▾ (doors, windows), Select, Door, Window, Pan
//   bottom right  zoom + / −, fit
//   bottom left   help and shortcuts
//   left edge     tab that slides in the AI helper panel (not connected yet)
// Edits work as before: every change is sent to the server, the rooms and the city rules are
// worked out again, and Ctrl+Z undoes on the server. Redo re-sends the edit that was undone.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

import { type Insets } from "@/lib/editor/camera";
import { afterEdit, afterRedo, afterUndo, emptyRedo, nextRedo, type RedoState } from "@/lib/editor/redo";
import {
  editError, fmtFt, loadDrawing, moveWallEdit, rebuildDrawing, sendEdit, wallPieces,
  type DrawingResponse, type Edit,
} from "@/lib/phase9/drawing";
import { roomSideFor, tagOpenings } from "@/lib/phase10b/plan2d";
import { loadExtras, type Extras } from "@/lib/phase10/view3d";
import Inspector from "./Inspector";
import PlanEditor, { wallKey, type Layers, type Selection, type Tool } from "./PlanEditor";
import {
  ChatPanel, FloorMenu, HelpMenu, I, Ico, IconBtn, ObjectsMenu, RoomsMenu, SettingsMenu, ToolBtn, type Popover,
} from "./parts";
import { ScreenButton, useCanvasScreen } from "../useCanvasScreen";
import styles from "./editor.module.css";

const Model3D = dynamic(() => import("../model3d/Model3D"), {
  ssr: false,
  loading: () => <div className={styles.loading}>Loading the 3D viewer…</div>,
});

type ViewMode = "2d" | "3d";
export type EditorStatus = { text: string; busy: boolean; error?: boolean };

// canvas px covered by floating things, so Fit puts the plan where nothing hides it
const WIDE: Insets = { l: 24, t: 64, r: 300 + 12 * 2 + 12, b: 76 };
const NARROW: Insets = { l: 16, t: 116, r: 16, b: 260 + 12 * 2 + 64 };

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 1023px)");
    const f = () => setNarrow(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return narrow;
}

export default function PlansStep({ projectId, initialView = "2d", onStatus, onGoStep }: {
  projectId: string;
  initialView?: ViewMode | "split";
  onStatus?: (s: EditorStatus) => void;
  onGoStep?: (step: "floors-uses" | "spaces" | "generate") => void;
}) {
  const screen = useCanvasScreen();
  const { ref: canvasRef, full, toggle } = screen;
  const [details, setDetails] = useState(false);
  const [mode, setMode] = useState<ViewMode>(initialView === "3d" ? "3d" : "2d");
  const [editAt, setEditAt] = useState<number | null>(null);
  const [data, setData] = useState<DrawingResponse | null>(null);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [layers, setLayers] = useState<Layers>({ dims: true, furniture: true, grid: true, tags: false, labels: true, paper: true });
  const [newDoorW, setNewDoorW] = useState(3);
  const [newWindowW, setNewWindowW] = useState(4);
  const [fitKey, setFitKey] = useState(0);
  const [zoomKey, setZoomKey] = useState<{ n: number; k: number }>({ n: 0, k: 1 });
  const [last, setLast] = useState<{ ms: number; warnings: string[] } | null>(null);
  const [pop, setPop] = useState<Popover>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [redo, setRedo] = useState<RedoState<Edit>>(emptyRedo);
  const narrow = useNarrow();
  const inspector = !full || details || !!sel;
  const insets = inspector ? (narrow ? NARROW : WIDE) : { ...WIDE, t: narrow ? NARROW.t : WIDE.t, r: 24 };

  useEffect(() => {
    loadDrawing(projectId)
      .then((d) => { setData(d); setLevel(d.levels[0] ?? 0); })
      .catch((e) => setError(editError(e)));
    loadExtras(projectId).then(setExtras).catch(() => setExtras({ structure: null, services: null, site: null }));
  }, [projectId]);

  // the save state shown in the top bar
  useEffect(() => {
    onStatus?.(busy ? { text: "Saving and checking…", busy: true }
      : error && data ? { text: "Not saved", busy: false, error: true }
      : last ? { text: `Saved · re-checked in ${last.ms} ms`, busy: false }
      : data ? { text: "Saved", busy: false } : { text: "", busy: false });
  }, [busy, error, last, data, onStatus]);

  const edit = useCallback(async (e: Edit, how: "new" | "redo" = "new") => {
    setBusy(true);
    setError(null);
    setHint(null);
    const t = performance.now();
    setEditAt(t);
    try {
      const d = await sendEdit(projectId, e);
      setData(d);
      setLast({ ms: Math.round(performance.now() - t), warnings: d.warnings ?? [] });
      setRedo((r) => (e.op === "undo" ? afterUndo(r) : how === "redo" ? afterRedo(r) : afterEdit(r, e)));
      if (e.op === "delete_door" || e.op === "delete_window") setSel(null);
      if (e.op === "add_door" || e.op === "add_window") {
        // select what was just added (the newest user door / window on this floor)
        const list = e.op === "add_door" ? d.drawing.doors : d.drawing.windows;
        const added = list.filter((o) => o.level === e.level && o.user).pop();
        if (added) setSel({ kind: e.op === "add_door" ? "door" : "window", id: added.id });
        setTool("select");
      }
    } catch (err) {
      setError(editError(err));
    } finally {
      setBusy(false);
    }
  }, [projectId]);
  const doUndo = useCallback(() => { if (!busy && data?.can_undo) void edit({ op: "undo" }); }, [busy, data, edit]);
  const redoEdit = nextRedo(redo);
  const doRedo = useCallback(() => { if (!busy && redoEdit) void edit(redoEdit, "redo"); }, [busy, redoEdit, edit]);

  async function rebuild() {
    if (!window.confirm("Put every door and window back where the program places them? Your added, moved and deleted doors and windows are forgotten (walls stay).")) return;
    setBusy(true);
    try { setData(await rebuildDrawing(projectId)); setLast(null); setSel(null); setRedo(emptyRedo()); }
    catch (err) { setError(editError(err)); }
    finally { setBusy(false); }
  }

  const plan = data?.plan, drawing = data?.drawing;
  const floor = plan?.floors.find((f) => f.level === level);
  const rooms = useMemo(() => floor?.rooms ?? [], [floor]);
  const pieces = useMemo(() => wallPieces(rooms), [rooms]);
  const tags = useMemo(() => (drawing ? tagOpenings(drawing, level) : { doors: [], windows: [] }), [drawing, level]);
  const door = sel?.kind === "door" ? tags.doors.find((d) => d.id === sel.id) ?? null : null;
  const win = sel?.kind === "window" ? tags.windows.find((w) => w.id === sel.id) ?? null : null;
  const wall = sel?.kind === "wall" ? pieces.find((p) => wallKey(p) === sel.id) ?? null : null;
  const room = sel?.kind === "room" ? rooms.find((r) => r.id === sel.id) ?? null : null;
  const names = useMemo(() => {
    const n: Record<string, string> = { outside: "Outside" };
    for (const f of plan?.floors ?? []) for (const r of f.rooms) n[r.id] = r.name ?? r.type;
    return n;
  }, [plan]);

  const pickTool = (t: Tool) => { setTool(t); if (t === "door" || t === "window") setSel(null); setPop(null); };
  const zoom = (k: number) => setZoomKey((z) => ({ n: z.n + 1, k }));
  const fit = () => setFitKey((k) => k + 1);

  // keyboard: on the whole page while the 2D plan is showing, never while typing in a field
  const handleKey = useEffectEvent((ev: KeyboardEvent) => {
    if (mode === "3d") return;
    if ((ev.target as HTMLElement)?.closest?.("input, select, textarea, [contenteditable]")) return;
    const k = ev.key, ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && k.toLowerCase() === "z") { ev.preventDefault(); if (ev.shiftKey) doRedo(); else doUndo(); return; }
    if (ctrl && k.toLowerCase() === "y") { ev.preventDefault(); doRedo(); return; }
    if (ctrl || ev.altKey) return;
    if (k === "Escape" && !full) { setTool("select"); setSel(null); return; }
    if (k === "v" || k === "V") { pickTool("select"); return; }
    if (k === "h" || k === "H") { pickTool("pan"); return; }
    if (k === "d" || k === "D") { pickTool("door"); return; }
    if (k === "w" || k === "W") { pickTool("window"); return; }
    if (k === "f" || k === "F" || (ev.shiftKey && (k === "!" || ev.code === "Digit1"))) { ev.preventDefault(); fit(); return; }
    if (k === "+" || k === "=") { zoom(1.25); return; }
    if (k === "-" || k === "_") { zoom(0.8); return; }
    if (k === "?") { setPop((p) => (p === "help" ? null : "help")); return; }
    if ((k === "Delete" || k === "Backspace") && !busy) {
      if (door && door.kind !== "main") { ev.preventDefault(); edit({ op: "delete_door", door_id: door.id }); }
      else if (win) { ev.preventDefault(); edit({ op: "delete_window", window_id: win.id }); }
      return;
    }
    if (!k.startsWith("Arrow") || busy) return;
    const step = ev.shiftKey ? 1 : 0.25;
    if (wall) {
      const dir = wall.axis === "x" ? ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[k] : ({ ArrowUp: 1, ArrowDown: -1 } as Record<string, number>)[k];
      const rs = roomSideFor(rooms, wall);
      if (dir && rs) { ev.preventDefault(); edit(moveWallEdit(level, rs.room, rs.side, wall.line + dir * step)); }
      return;
    }
    const o = door ?? win;
    if (!o) return;
    const dir = o.axis === "x" ? ({ ArrowUp: 1, ArrowDown: -1 } as Record<string, number>)[k] : ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[k];
    if (!dir) return;
    ev.preventDefault();
    if (door) edit({ op: "move_door", door_id: door.id, at_ft: door.at_ft + dir * step });
    else if (win) edit({ op: "edit_window", window_id: win.id, at_ft: win.at_ft + dir * step });
  });
  useEffect(() => {
    const h = (ev: KeyboardEvent) => handleKey(ev);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const shell = (inner: React.ReactNode) => (
    <div className={styles.editor} data-chat={false}><div className={styles.chat} /><div className={styles.stage}>{inner}</div></div>
  );
  if (error && !data) return shell(<div className={styles.loading} role="alert">{error}</div>);
  if (!data || !plan || !drawing) return shell(<div className={styles.loading}>Loading the plan…</div>);
  const { check } = data;
  const toolHint = tool === "door" ? `Click on a wall to add a ${fmtFt(newDoorW)} door. Esc to stop.`
    : tool === "window" ? `Click on an outside wall to add a ${fmtFt(newWindowW)} window. Esc to stop.` : null;
  const toast = error ?? hint ?? toolHint;
  const setOpen = (k: Exclude<Popover, null>) => (o: boolean) => setPop(o ? k : null);

  return (
    <div className={`${styles.editor} ${mode === "3d" ? styles.only3d : ""}`} data-chat={chatOpen} ref={canvasRef}
      data-expanded={full} data-inspector={inspector}>
      <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} />

      <div className={styles.stage}>
        {mode === "2d" ? (
          <PlanEditor plan={plan} drawing={drawing} level={level} busy={busy} tool={tool} layers={layers}
            site={extras?.site ?? null} selection={sel} newDoorW={newDoorW} newWindowW={newWindowW}
            onSelect={(s) => { setSel(s); setHint(null); }} onEdit={(e) => void edit(e)} onTool={setTool} onHint={setHint}
            fitKey={fitKey} zoomKey={zoomKey} insets={insets} />
        ) : extras ? (
          <div className={styles.view3d}>
            <Model3D projectId={projectId} plan={plan} drawing={drawing} level={level} editStartedAt={editAt} extras={extras} fill />
          </div>
        ) : <div className={styles.loading}>Loading the 3D viewer…</div>}

        {!chatOpen && (
          <button type="button" className={styles.edgeTab} aria-label="Open the AI helper" title="AI helper" onClick={() => setChatOpen(true)}>
            <Ico d={I.chevR} size={16} />
          </button>
        )}

        {/* top left: 2D | 3D */}
        <div className={`${styles.float} ${styles.topLeft}`} style={!chatOpen ? { left: 34 } : undefined}>
          <div className={styles.seg} role="group" aria-label="2D or 3D">
            {(["2d", "3d"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={mode === k} className={`${styles.segBtn} ${mode === k ? styles.segOn : ""}`}
                onClick={() => { if (full && k === "3d") void toggle(); setMode(k); setPop(null); }}>{k.toUpperCase()}</button>
            ))}
          </div>
        </div>

        {mode === "2d" && (
          <>
            {/* top centre: floor picker */}
            <div className={`${styles.float} ${styles.topCenter}`}>
              <FloorMenu open={pop === "floors"} onOpen={setOpen("floors")} levels={data.levels} level={level}
                onLevel={(lv) => { setLevel(lv); setSel(null); }} onAddFloor={() => onGoStep?.("floors-uses")} />
            </div>

            {/* top right: history, then settings */}
            <div className={`${styles.float} ${styles.topRight}`}>
              <div className={styles.pill} role="group" aria-label="History">
                <IconBtn label="Undo (Ctrl+Z)" d={I.undo} onClick={doUndo} disabled={busy || !data.can_undo} />
                <IconBtn label="Redo (Ctrl+Shift+Z)" d={I.redo} onClick={doRedo} disabled={busy || !redoEdit} />
              </div>
              <div className={styles.pill}>
                {full && <button type="button" className={styles.pillBtn} aria-pressed={inspector}
                  title={inspector ? "Hide details" : "Plan details"} aria-label={inspector ? "Hide details" : "Plan details"}
                  onClick={() => { setDetails(!inspector); if (sel) setSel(null); }}>
                  <Ico d="M3 4h18v16H3zM15 4v16" size={18} />
                </button>}
                <ScreenButton screen={screen} label="Full screen plan" className={styles.pillBtn} compact />
              </div>
              <SettingsMenu open={pop === "settings"} onOpen={setOpen("settings")} layers={layers} onLayers={setLayers}
                onReset={rebuild} busy={busy} />
            </div>

            {toast && (
              <div className={`${styles.toast} ${error ? styles.toastErr : ""}`} role={error ? "alert" : "status"}>
                <span>{toast}</span>
                {(error || hint) && <button type="button" onClick={() => { setError(null); setHint(null); }}>OK</button>}
                {!error && !hint && toolHint && <button type="button" onClick={() => setTool("select")}>Stop</button>}
              </div>
            )}

            {/* bottom centre: the dock */}
            <div className={styles.dock} role="toolbar" aria-label="Plan tools">
              <RoomsMenu open={pop === "rooms"} onOpen={setOpen("rooms")} rooms={rooms} selected={room?.id ?? null}
                onPick={(id) => { setSel({ kind: "room", id }); setTool("select"); }} onAddRooms={() => onGoStep?.("spaces")} />
              <ObjectsMenu open={pop === "objects"} onOpen={setOpen("objects")} doorW={newDoorW} windowW={newWindowW}
                onDoor={(w) => { setNewDoorW(w); pickTool("door"); }} onWindow={(w) => { setNewWindowW(w); pickTool("window"); }} />
              <span className={styles.dockSep} />
              <div role="radiogroup" aria-label="Tool" style={{ display: "inline-flex", gap: 2 }}>
                <ToolBtn on={tool === "select"} label="Select" keyHint="V" d={I.select} onClick={() => pickTool("select")} />
                <ToolBtn on={tool === "door"} label="Door" keyHint="D" d={I.door} onClick={() => pickTool("door")} />
                <ToolBtn on={tool === "window"} label="Window" keyHint="W" d={I.window} onClick={() => pickTool("window")} />
                <ToolBtn on={tool === "pan"} label="Pan" keyHint="H" d={I.pan} onClick={() => pickTool("pan")} />
              </div>
            </div>

            {/* bottom right: zoom, then fit */}
            <div className={`${styles.float} ${styles.bottomRight}`}>
              <div className={styles.pillCol} role="group" aria-label="Zoom">
                <IconBtn label="Zoom in (+)" d={I.plus} onClick={() => zoom(1.25)} />
                <IconBtn label="Zoom out (−)" d={I.minus} onClick={() => zoom(0.8)} />
              </div>
              <button type="button" className={styles.round} aria-label="Fit the plan" title="Fit the plan (Shift+1 or F)" onClick={fit}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                  <circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
                </svg>
              </button>
            </div>

            <Inspector level={level} floor={floor} rooms={rooms} drawing={drawing} check={check} tags={tags} names={names}
              selection={sel} door={door} win={win} wall={wall} room={room} warnings={last?.warnings ?? []} busy={busy}
              onEdit={(e) => void edit(e)} onSelect={(s) => { setSel(s); setTool("select"); }} />
          </>
        )}

        {/* bottom left: help */}
        {mode === "2d" && (
          <div className={`${styles.float} ${styles.bottomLeft}`} style={!chatOpen ? { left: 34 } : undefined}>
            <HelpMenu open={pop === "help"} onOpen={setOpen("help")} />
          </div>
        )}
      </div>
    </div>
  );
}
