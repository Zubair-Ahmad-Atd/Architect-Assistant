"use client";
import { ScreenButton, useCanvasScreen } from "../useCanvasScreen";
// Phase 9: the "2D plans" step. Phase 10: a 2D / 2D + 3D / 3D switch (three.js loads only when
// 3D is opened). Phase 10B: an architect-style editor with a real toolbar:
//   Select (V)  click a wall, door or window; drag to move; drag a door/window end to resize
//   Door (D)    click on a wall to add a door there (between two rooms, or to the outside)
//   Window (W)  click on an outside wall to add a window there
//   Delete      deletes the selected door or window       Ctrl+Z  undo
//   Arrows      move the selected wall / door / window 3 in (Shift: 1 ft)       Esc  back to Select
// The side panel shows what is selected (size, kind, flip, delete), the door and window
// schedule (click a row to select it) and the rules check, re-run after every change.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FLOOR_LABEL } from "@/lib/phase5/plan";
import {
  editError, fmtFt, loadDrawing, moveWallEdit, rebuildDrawing, sendEdit, wallPieces, WINDOW_LABEL,
  type DrawingResponse, type Edit, type Win,
} from "@/lib/phase9/drawing";
import { DOOR_KIND_LABEL, roomSideFor, tagOpenings } from "@/lib/phase10b/plan2d";
import { loadExtras, type Extras } from "@/lib/phase10/view3d";
import PlanEditor, { wallKey, type Layers, type Selection, type Tool } from "./PlanEditor";
import styles from "./plans.module.css";

const Model3D = dynamic(() => import("../model3d/Model3D"), {
  ssr: false,
  loading: () => <div className={styles.empty}>Loading the 3D viewer…</div>,
});

type ViewMode = "2d" | "split" | "3d";
const DOOR_WIDTHS = [2.5, 3, 3.5, 4];
const WINDOW_WIDTHS = [2, 3, 4, 5, 6];

export default function PlansStep({ projectId, initialView = "2d" }: { projectId: string; initialView?: ViewMode }) {
  const [mode, setMode] = useState<ViewMode>(initialView);
  const [editAt, setEditAt] = useState<number | null>(null);
  const [data, setData] = useState<DrawingResponse | null>(null);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection>(null);
  const screen = useCanvasScreen();
  const [sidebar, setSidebar] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [layers, setLayers] = useState<Layers>({ dims: true, furniture: true, grid: true, tags: false });
  const [newDoorW, setNewDoorW] = useState(3);
  const [newWindowW, setNewWindowW] = useState(4);
  const [fitKey, setFitKey] = useState(0);
  const [zoomKey, setZoomKey] = useState<{ n: number; k: number }>({ n: 0, k: 1 });
  const [last, setLast] = useState<{ ms: number; warnings: string[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadDrawing(projectId)
      .then((d) => { setData(d); setLevel(d.levels[0] ?? 0); })
      .catch((e) => setError(editError(e)));
    loadExtras(projectId).then(setExtras).catch(() => setExtras({ structure: null, services: null, site: null }));
  }, [projectId]);

  const edit = useCallback(async (e: Edit) => {
    setBusy(true);
    setError(null);
    setHint(null);
    const t = performance.now();
    setEditAt(t);
    try {
      const d = await sendEdit(projectId, e);
      setData(d);
      setLast({ ms: Math.round(performance.now() - t), warnings: d.warnings ?? [] });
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

  async function rebuild() {
    if (!window.confirm("Put every door and window back where the program places them? Your added, moved and deleted doors and windows are forgotten (walls stay).")) return;
    setBusy(true);
    try { setData(await rebuildDrawing(projectId)); setLast(null); setSel(null); }
    catch (err) { setError(editError(err)); }
    finally { setBusy(false); }
  }

  const plan = data?.plan, drawing = data?.drawing;
  const rooms = useMemo(() => plan?.floors.find((f) => f.level === level)?.rooms ?? [], [plan, level]);
  const pieces = useMemo(() => wallPieces(rooms), [rooms]);
  const tags = useMemo(() => (drawing ? tagOpenings(drawing, level) : { doors: [], windows: [] }), [drawing, level]);
  const door = sel?.kind === "door" ? tags.doors.find((d) => d.id === sel.id) ?? null : null;
  const win = sel?.kind === "window" ? tags.windows.find((w) => w.id === sel.id) ?? null : null;
  const wall = sel?.kind === "wall" ? pieces.find((p) => wallKey(p) === sel.id) ?? null : null;
  const names = useMemo(() => {
    const n: Record<string, string> = { outside: "Outside" };
    for (const f of plan?.floors ?? []) for (const r of f.rooms) n[r.id] = r.name ?? r.type;
    return n;
  }, [plan]);

  // keyboard: on the whole page while you last clicked in the 2D plan or its toolbar (not while
  // walking in 3D, where W/A/S/D walk), and never while typing in a field
  const area = useRef<"2d" | "3d">("2d");
  const keyRef = useRef<(ev: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (ev) => onKey(ev);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => keyRef.current(ev);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  function onKey(ev: KeyboardEvent) {
    if (mode === "3d" || area.current === "3d") return;
    if ((ev.target as HTMLElement)?.closest?.("input, select, textarea")) return;
    const k = ev.key;
    if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "z") { ev.preventDefault(); if (!busy && data?.can_undo) edit({ op: "undo" }); return; }
    if (k === "Escape") { setTool("select"); setSel(null); return; }
    if (k === "v" || k === "V") { setTool("select"); return; }
    if (k === "d" || k === "D") { setTool("door"); setSel(null); return; }
    if (k === "w" || k === "W") { setTool("window"); setSel(null); return; }
    if ((k === "Delete" || k === "Backspace") && !busy) {
      if (door) { ev.preventDefault(); edit({ op: "delete_door", door_id: door.id }); }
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
  }

  if (error && !data) return <div className={styles.empty} role="alert">{error}</div>;
  if (!data || !plan || !drawing) return <div className={styles.empty}>Loading the plan…</div>;
  const { check } = data;
  const toolHint = tool === "door" ? `Click on a wall to add a ${fmtFt(newDoorW)} door. Esc to stop.`
    : tool === "window" ? `Click on an outside wall to add a ${fmtFt(newWindowW)} window. Esc to stop.` : null;

  return (
    <div className={styles.wrap} ref={screen.ref} data-full={screen.full} data-sidebar={sidebar || !!sel}>
      <div className={styles.toolbar} role="toolbar" aria-label="Plan tools" onPointerDown={() => { area.current = "2d"; }}>
        {mode !== "3d" && (                       /* in 3D the Floor menu of the 3D toolbar picks the floor */
        <div className={styles.seg} role="group" aria-label="Floor">
          {data.levels.map((lv) => (
            <button key={lv} type="button" aria-pressed={lv === level} onClick={() => { setLevel(lv); setSel(null); }}>
              {FLOOR_LABEL(lv)} floor
            </button>
          ))}
        </div>
        )}
        {mode !== "3d" && (
          <>
            <span className={styles.sep} />
            <div className={styles.seg} role="group" aria-label="Tool">
              <button type="button" aria-pressed={tool === "select"} onClick={() => setTool("select")} title="Select and move (V)">
                <Icon d="M4 2l10 6-4.5 1.2L12 14l-2 1-2.4-4.8L4 13z" /> Select <span className={styles.kbd}>V</span>
              </button>
              <button type="button" aria-pressed={tool === "door"} onClick={() => { setTool("door"); setSel(null); }} title="Add a door (D)">
                <Icon d="M3 14h10M3 14V3h1v11M4 3a10 10 0 0 1 9 11" /> Door <span className={styles.kbd}>D</span>
              </button>
              <button type="button" aria-pressed={tool === "window"} onClick={() => { setTool("window"); setSel(null); }} title="Add a window (W)">
                <Icon d="M2 6h12v4H2zM2 7.5h12M2 8.5h12" /> Window <span className={styles.kbd}>W</span>
              </button>
            </div>
            <span className={styles.sep} />
            <div className={styles.seg} role="group" aria-label="Edit">
              <button type="button" disabled={busy || !data.can_undo} onClick={() => edit({ op: "undo" })} title="Undo (Ctrl+Z)">
                <Icon d="M5 4L2 7l3 3M2 7h8a4 4 0 0 1 0 8H7" /> Undo
              </button>
              <button type="button" disabled={busy || !(door || win) || door?.kind === "main"} title="Delete the selected door or window (Delete)"
                onClick={() => door ? edit({ op: "delete_door", door_id: door.id }) : win && edit({ op: "delete_window", window_id: win.id })}>
                <Icon d="M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10" /> Delete
              </button>
            </div>
            <details className={styles.layers}>
              <summary>Layers</summary>
              <div className={styles.layerMenu}>
                {([["dims", "Dimensions"], ["furniture", "Furniture"], ["grid", "Column grid"], ["tags", "Door and window tags"]] as const).map(([k, label]) => (
                  <label key={k}><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />{label}</label>
                ))}
              </div>
            </details>
            <button type="button" className={styles.btnQuiet} disabled={busy} onClick={rebuild}
              title="Work out every door and window again (your changes to doors and windows are forgotten)">Reset doors and windows</button>
          </>
        )}
        <span className={styles.sep} />
        <div className={styles.seg} role="group" aria-label="2D or 3D">
          {([["2d", "2D"], ["split", "2D + 3D"], ["3d", "3D"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{label}</button>
          ))}
        </div>
        {screen.full && mode === "2d" && <button type="button" className={styles.btnQuiet}
          aria-pressed={sidebar || !!sel} onClick={() => { if (sel) setSel(null); setSidebar(!sidebar && !sel); }}>
          {sidebar || sel ? "Hide details" : "Plan details"}
        </button>}
        {(mode !== "3d" || screen.full) && <ScreenButton screen={screen} label="Full screen plan" />}
        <span className={`${styles.status} ${busy ? styles.statusBusy : ""}`} role="status" aria-live="polite">
          {busy ? "Checking…" : last ? `Saved and re-checked in ${last.ms} ms` : ""}
        </span>
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {(hint || toolHint) && !error && (
        <div className={styles.hintBar}>
          <span>{hint ?? toolHint}</span>
            {tool === "door" && (
              <div className={styles.chips} aria-label="New door width">
                {DOOR_WIDTHS.map((w) => (
                  <button key={w} type="button" className={`${styles.chip} ${newDoorW === w ? styles.chipOn : ""}`} onClick={() => setNewDoorW(w)}>{fmtFt(w)}</button>
                ))}
              </div>
            )}
            {tool === "window" && (
              <div className={styles.chips} aria-label="New window width">
                {WINDOW_WIDTHS.map((w) => (
                  <button key={w} type="button" className={`${styles.chip} ${newWindowW === w ? styles.chipOn : ""}`} onClick={() => setNewWindowW(w)}>{fmtFt(w)}</button>
                ))}
              </div>
            )}
        </div>
      )}

      <div className={mode === "split" ? styles.mainSplit : mode === "3d" ? styles.main3d : styles.main}>
        {mode !== "3d" && (
          <div className={styles.canvasBox} ref={box} tabIndex={0} onPointerDown={() => { area.current = "2d"; box.current?.focus({ preventScroll: true }); }}
            aria-label="2D plan editor. V select, D add door, W add window, Delete, Ctrl+Z undo, arrows move.">
            <PlanEditor plan={plan} drawing={drawing} level={level} busy={busy} tool={tool} layers={layers}
              site={extras?.site ?? null} selection={sel} newDoorW={newDoorW} newWindowW={newWindowW}
              onSelect={(s) => { setSel(s); setHint(null); }} onEdit={edit} onTool={setTool} onHint={setHint}
              fitKey={fitKey} zoomKey={zoomKey} />
            <div className={styles.zoomBox}>
              <button type="button" aria-label="Zoom in" onClick={() => setZoomKey((z) => ({ n: z.n + 1, k: 1.25 }))}>+</button>
              <button type="button" aria-label="Zoom out" onClick={() => setZoomKey((z) => ({ n: z.n + 1, k: 0.8 }))}>−</button>
              <button type="button" aria-label="Fit the plan" title="Fit" onClick={() => setFitKey((k) => k + 1)}>⤢</button>
            </div>
            <div className={styles.legend}>
              <span><i className={styles.sw} style={{ background: "#1f2023" }} />9 in outer wall</span>
              <span><i className={styles.sw} style={{ background: "#45474c" }} />4½ in inner wall</span>
              <span><i className={styles.sw} style={{ background: "#000" }} />column (fixed)</span>
              <span><i className={styles.sw} style={{ background: "#fff", borderColor: "#2a7fc4" }} />window</span>
              <span>Drag empty space to pan · wheel to zoom</span>
            </div>
          </div>
        )}
        {mode !== "2d" && extras && (
          <div onPointerDown={() => { area.current = "3d"; }} style={{ minWidth: 0 }}>
          <Model3D projectId={projectId} plan={plan} drawing={drawing} level={mode === "split" ? level : undefined} editStartedAt={editAt} extras={extras} />
          </div>
        )}

        <aside className={mode === "2d" ? styles.side : styles.sideBelow}>{/* 3D only: the rules sit below the model, not beside it */}
          {mode !== "3d" && inspector()}

          <section className={check.passed ? styles.ok : styles.bad} aria-label="Rules check">
            <h3 className={styles.h3}>{check.passed ? "Passes the city rules check" : "Does not pass yet"}</h3>
            <p className={styles.small}>{check.rule_pack} · {check.counts.rules} rules, {check.counts.checks} checks</p>
            {!check.reachable && <p className={styles.small}>Cannot reach: {check.unreached.map((r) => names[r] ?? r).join(", ")}</p>}
            {check.fails.length > 0 && (
              <ul className={styles.fails}>
                {check.fails.slice(0, 8).map((f, i) => <li key={i}>{f.message}</li>)}
              </ul>
            )}
          </section>

          {last?.warnings.length ? (
            <section className={styles.warnBox}>{last.warnings.map((w, i) => <p key={i}>{w}</p>)}</section>
          ) : null}

          <section className={styles.card} aria-label="Door and window schedule">
            <h3 className={styles.h3}>Doors and windows, {FLOOR_LABEL(level).toLowerCase()} floor</h3>
            <table className={styles.sched}>
              <thead><tr><th>Tag</th><th>Type</th><th>Width</th><th>Room</th></tr></thead>
              <tbody>
                {tags.doors.map((d) => (
                  <tr key={d.id} data-on={sel?.id === d.id} onClick={() => { setSel({ kind: "door", id: d.id }); setTool("select"); }}>
                    <td>{d.tag}</td><td>{DOOR_KIND_LABEL[d.kind]}{d.user ? " (yours)" : ""}</td><td>{fmtFt(d.width_ft)}</td>
                    <td>{names[d.from] ?? d.from} → {names[d.to] ?? d.to}</td>
                  </tr>
                ))}
                {tags.windows.map((w) => (
                  <tr key={w.id} data-on={sel?.id === w.id} onClick={() => { setSel({ kind: "window", id: w.id }); setTool("select"); }}>
                    <td>{w.tag}</td><td>{WINDOW_LABEL[w.kind]}</td><td>{fmtFt(w.width_ft)}</td><td>{names[w.room] ?? w.room}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {drawing.ramp && (
            <section className={styles.card}><h3 className={styles.h3}>Ramp</h3><p className={styles.small}>{drawing.ramp.note}</p></section>
          )}
          {drawing.notes.length > 0 && (
            <section className={styles.warnBox}>{drawing.notes.map((n, i) => <p key={i}>{n}</p>)}</section>
          )}
          <details className={styles.small}>
            <summary>Assumptions</summary>
            <ul className={styles.list}>{drawing.assumed.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </details>
        </aside>
      </div>
    </div>
  );

  // ------------------------------------------------------------------ the selected item
  function inspector() {
    if (door) {
      const hasLeaf = door.hinge !== undefined;
      return (
        <section className={styles.inspector} aria-label="Selected door">
          <h3 className={styles.h3}><span className={styles.tagChip}>{door.tag}</span>{DOOR_KIND_LABEL[door.kind]}{door.user ? " (added by you)" : ""}</h3>
          <p className={styles.small}>{names[door.from] ?? door.from} → {names[door.to] ?? door.to}, {fmtFt(door.width_ft)} wide, 7&apos;-0&quot; high</p>
          <div className={styles.field}>Width
            <div className={styles.chips}>
              {DOOR_WIDTHS.map((w) => (
                <button key={w} type="button" disabled={busy} className={`${styles.chip} ${Math.abs(door.width_ft - w) < 1e-6 ? styles.chipOn : ""}`}
                  onClick={() => edit({ op: "edit_door", door_id: door.id, width_ft: w })}>{fmtFt(w)}</button>
              ))}
            </div>
          </div>
          {hasLeaf && (
            <div className={styles.row}>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => edit({ op: "flip_door", door_id: door.id, what: "hinge" })}>Flip hinge</button>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => edit({ op: "flip_door", door_id: door.id, what: "swing" })}>Swing other way</button>
            </div>
          )}
          <div className={styles.row}>
            <button type="button" className={styles.btnDanger} disabled={busy || door.kind === "main"}
              title={door.kind === "main" ? "Every house needs its main door: move it instead" : "Delete (Delete key)"}
              onClick={() => edit({ op: "delete_door", door_id: door.id })}>Delete door</button>
          </div>
          <p className={styles.small} style={{ marginTop: 6 }}>Drag it along the wall, or drag a blue end square to resize. Arrow keys move it 3 in.</p>
        </section>
      );
    }
    if (win) {
      return (
        <section className={styles.inspector} aria-label="Selected window">
          <h3 className={styles.h3}><span className={styles.tagChip}>{win.tag}</span>{WINDOW_LABEL[win.kind]}{win.user ? " (added by you)" : ""}</h3>
          <p className={styles.small}>{names[win.room] ?? win.room}: {fmtFt(win.width_ft)} wide, sill {fmtFt(win.sill_ft)}, top {fmtFt(win.head_ft)}, {win.area_sqft} sq ft. {win.why}</p>
          <label className={styles.field}>Type
            <select value={win.kind} disabled={busy} onChange={(e) => edit({ op: "edit_window", window_id: win.id, kind: e.target.value as Win["kind"] })}>
              <option value="window">Window (sill 3 ft)</option>
              <option value="high">High window (sill 6 ft)</option>
              <option value="vent">Ventilator (sill 6 ft)</option>
            </select>
          </label>
          <div className={styles.field}>Width
            <div className={styles.chips}>
              {(win.kind === "vent" ? [1.5, 2, 2.5] : WINDOW_WIDTHS).map((w) => (
                <button key={w} type="button" disabled={busy} className={`${styles.chip} ${Math.abs(win.width_ft - w) < 1e-6 ? styles.chipOn : ""}`}
                  onClick={() => edit({ op: "edit_window", window_id: win.id, width_ft: w })}>{fmtFt(w)}</button>
              ))}
            </div>
          </div>
          <div className={styles.row}>
            <button type="button" className={styles.btnDanger} disabled={busy} onClick={() => edit({ op: "delete_window", window_id: win.id })}>Delete window</button>
          </div>
          <p className={styles.small} style={{ marginTop: 6 }}>Drag it along the wall, or drag a blue end square to resize.</p>
        </section>
      );
    }
    if (wall) {
      const rs = roomSideFor(rooms, wall);
      const across = rooms.filter((r) => {
        const [x0, y0, x1, y1] = [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft];
        const [lo, hi, s, e] = wall.axis === "x" ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
        return (Math.abs(lo - wall.line) < 1e-4 || Math.abs(hi - wall.line) < 1e-4) && Math.min(e, wall.e) - Math.max(s, wall.s) > 1e-3;
      });
      return (
        <section className={styles.inspector} aria-label="Selected wall">
          <h3 className={styles.h3}>{wall.outer ? "Outside wall, 9 in" : "Inside wall, 4½ in"}</h3>
          <p className={styles.small}>{fmtFt(wall.e - wall.s)} long, between {across.map((r) => r.name ?? r.type).join(" and ") || "rooms"}{wall.outer ? " and the outside" : ""}.</p>
          <p className={styles.small} style={{ marginTop: 6 }}>
            {rs ? `Drag it ${wall.axis === "x" ? "left or right" : "up or down"} (or use the arrow keys: 3 in a step, Shift for 1 ft). The rooms on both sides change size; columns never move.` : "This wall cannot be moved."}
          </p>
        </section>
      );
    }
    return (
      <section className={styles.card} aria-label="How to edit">
        <h3 className={styles.h3}>Edit the plan</h3>
        <ul className={styles.list}>
          <li><b>Select</b>: click a wall, door or window. Drag to move it.</li>
          <li><b>Door</b> / <b>Window</b>: pick a width, then click on a wall.</li>
          <li>Resize a door or window by dragging its blue end square.</li>
          <li><b>Delete</b> key removes the selected door or window. <b>Ctrl+Z</b> undoes.</li>
          <li>Every change is saved and the city rules are checked again.</li>
        </ul>
      </section>
    );
  }
}

function Icon({ d }: { d: string }) {
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
