"use client";
// Phase 5: the City rules step. Place rooms on the plot, floor by floor; every change is
// checked against the rule pack (no AI). Flags are listed on the right; click one to see
// the room or wall. "Print report" saves a stamped report and opens the print page.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import { checkEnvelope, loadEnvelope, outlines, type Envelope } from "@/lib/phase4/envelope";
import { checkPlan, flagKey, flaggedRooms, loadPlan, redWalls, savePlan, type Report, type Result } from "@/lib/phase5/check";
import {
  addFloor, addRoom, emptyPlan, FLOOR_LABEL, fromServer, newRoom, removeRoom, removeTopFloor, ROOM_LABEL,
  ROOM_TYPES, roomCount, updateRoom, type Plan, type PlanRoom, type RoomType,
} from "@/lib/phase5/plan";
import { gridDrawing, runStructure, type Structure } from "@/lib/phase7/structure";
import { fromAnswer, loadSite } from "@/lib/plot/site";
import { bbox, type Pt } from "@/lib/plot/geometry";
import RulesPanel from "./RulesPanel";
import styles from "./rules.module.css";

const PlanCanvas = dynamic(() => import("./PlanCanvas"), {
  ssr: false,
  loading: () => <div className={styles.canvasLoading}>Loading the plan board…</div>,
});

export default function RulesStep({ projectId }: { projectId: string }) {
  const [corners, setCorners] = useState<Pt[] | null>(null);
  const [envelope, setEnvelope] = useState<Envelope | null>(null);
  const [plan, setPlan] = useState<Plan>(emptyPlan);
  const [level, setLevel] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Result | null>(null);
  const [newType, setNewType] = useState<RoomType>("bedroom");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [showGrid, setShowGrid] = useState(false);            // Phase 7: column grid layer
  const [gridS, setGridS] = useState<Structure | null>(null);
  const [gridError, setGridError] = useState<string | null>(null);
  const loaded = useRef(false);

  // ---------------------------------------------------------------- load site, envelope, plan
  useEffect(() => {
    Promise.all([loadSite(projectId), loadEnvelope(projectId), loadPlan(projectId)])
      .then(async ([site, env, saved]) => {
        const s = fromAnswer(site);
        if (!s) { setLoadError("Draw and save the plot first (step 1), then come back here."); return; }
        setCorners(s.corners);
        setEnvelope(env.envelope ?? (await checkEnvelope(s)).envelope);
        const p = fromServer(saved.plan);
        if (p) setPlan(p);
        loaded.current = true;
      })
      .catch((e) => setLoadError(e.message));
  }, [projectId]);

  // ---------------------------------------------------------------- check after every change
  useEffect(() => {
    if (!corners) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setChecking(true);
      checkPlan(projectId, roomCount(plan) > 0 ? plan : null, ctrl.signal)
        .then((r) => { setReport(r); setCheckError(null); })
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          if (e instanceof ApiError && e.status === 409) { setReport(null); setCheckError(null); }
          else setCheckError(e.message);
        })
        .finally(() => { if (!ctrl.signal.aborted) setChecking(false); });
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [plan, corners, projectId]);

  // Phase 7: the column grid for the plan on the board (not saved), after every change
  useEffect(() => {
    if (!showGrid || roomCount(plan) === 0) { setGridS(null); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      runStructure(projectId, { plan }, ctrl.signal)
        .then((r) => { setGridS(r); setGridError(null); })
        .catch((e) => { if (!ctrl.signal.aborted) setGridError(e.message); });
    }, 400);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [showGrid, plan, projectId]);

  // a flag that went away is no longer highlighted
  useEffect(() => {
    if (picked && !report?.results.some((x) => x.status === "fail" && flagKey(x) === flagKey(picked))) setPicked(null);
  }, [report, picked]);

  const floor = plan.floors.find((f) => f.level === level) ?? plan.floors[0];
  const below = plan.floors.find((f) => f.level === level - 1);
  const room = floor.rooms.find((r) => r.id === selected) ?? null;
  const envRings = useMemo(() => outlines(envelope), [envelope]);
  const walls = useMemo(() => redWalls(report, level), [report, level]);
  const flagged = useMemo(() => flaggedRooms(report, level), [report, level]);
  const grid = useMemo(() => (showGrid && gridS ? gridDrawing(gridS, level) : null), [showGrid, gridS, level]);

  const change = (next: Plan) => { setPlan(next); setDirty(true); setStatus(""); };
  const edit = (id: string, c: Partial<PlanRoom>) => change(updateRoom(plan, level, id, c));

  function add() {
    const b = envRings.length ? bbox(envRings[0]) : corners ? bbox(corners) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const n = floor.rooms.length;
    const r = newRoom(newType, { x: b.minX + (n % 3) * 2, y: b.minY + (n % 3) * 2 });
    change(addRoom(plan, level, r));
    setSelected(r.id);
  }

  function pick(x: Result) {
    setPicked(x);
    if (x.element.floor !== undefined && plan.floors.some((f) => f.level === x.element.floor)) setLevel(x.element.floor);
    if (x.element.room) setSelected(x.element.room);
  }

  async function save(): Promise<boolean> {
    try {
      await savePlan(projectId, plan);
      setDirty(false);
      setStatus("Plan saved.");
      return true;
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not save.");
      return false;
    }
  }

  async function printReport() {
    if (roomCount(plan) > 0 && dirty && !(await save())) return;
    window.open(`/projects/${projectId}/report`, "_blank", "noopener");
  }

  if (loadError) return <div className={styles.empty}>{loadError}</div>;

  const pickedInfo = picked ? {
    room: picked.element.room, side: picked.element.kind === "side" ? picked.element.side : undefined,
    wallKey: picked.element.kind === "wall" ? flagKey(picked) : undefined,
  } : null;

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <div className={styles.group} role="tablist" aria-label="Floors">
          {[...plan.floors].sort((a, b) => a.level - b.level).map((f) => (
            <button key={f.level} type="button" role="tab" aria-selected={f.level === level}
              className={`${styles.tool} ${f.level === level ? styles.toolOn : ""}`}
              onClick={() => { setLevel(f.level); setSelected(null); }}>
              {FLOOR_LABEL(f.level)}
            </button>
          ))}
          <button type="button" className={styles.tool} onClick={() => { const n = addFloor(plan); change(n); setLevel(Math.max(...n.floors.map((f) => f.level))); }}>+ Floor</button>
          <button type="button" className={styles.tool} disabled={plan.floors.length <= 1}
            onClick={() => { change(removeTopFloor(plan)); setLevel(0); }}>− Top floor</button>
        </div>
        <div className={styles.group}>
          <select aria-label="Room type" value={newType} onChange={(e) => setNewType(e.target.value as RoomType)}>
            {ROOM_TYPES.map((t) => <option key={t} value={t}>{ROOM_LABEL[t]}</option>)}
          </select>
          <button type="button" className={styles.tool} onClick={add}>Add room</button>
          <button type="button" className={styles.save} onClick={save} disabled={!dirty}>Save plan</button>
          <button type="button" className={styles.tool} onClick={printReport}>Print report</button>
          <button type="button" aria-pressed={showGrid} className={`${styles.tool} ${showGrid ? styles.toolOn : ""}`}
            onClick={() => setShowGrid(!showGrid)}>Column grid</button>
        </div>
      </div>
      {status && <p className={styles.muted} role="status">{status}</p>}

      <div className={styles.body}>
        <div className={styles.centre}>
          <div className={styles.canvas}>
            {corners && (
              <PlanCanvas corners={corners} envelope={envRings} rooms={floor.rooms} ghost={below?.rooms ?? []}
                selected={selected} flagged={flagged} walls={walls} picked={pickedInfo}
                onSelect={(id) => { setSelected(id); if (!id) setPicked(null); }} onChange={edit} grid={grid} />
            )}
          </div>
          <p className={styles.hint}>
            Drag a room to move it; drag its handles to resize (0.5 ft steps). The dashed blue line is the
            buildable area from the setbacks. A red wall breaks a rule; its clause is written beside it.
            {showGrid && " Column grid: black squares are columns (the same on every floor); see the Structure step for loads and sizes."}
          </p>
          {showGrid && gridError && <p className={styles.error}>{gridError}</p>}
        </div>

        <div className={styles.side}>
          <RulesPanel report={report} checking={checking} error={checkError}
            picked={picked ? flagKey(picked) : null} onPick={pick} />

          {room ? (
            <section className={styles.box} aria-label="Selected room">
              <h3>{room.name || ROOM_LABEL[room.type]}</h3>
              <label className={styles.field}>Type
                <select value={room.type} onChange={(e) => edit(room.id, { type: e.target.value as RoomType })}>
                  {ROOM_TYPES.map((t) => <option key={t} value={t}>{ROOM_LABEL[t]}</option>)}
                </select>
              </label>
              <label className={styles.field}>Name
                <input value={room.name ?? ""} maxLength={60} onChange={(e) => edit(room.id, { name: e.target.value })} />
              </label>
              <div className={styles.pair}>
                <Num label="Width (ft)" value={room.width_ft} min={1} onChange={(v) => edit(room.id, { width_ft: v })} />
                <Num label="Length (ft)" value={room.length_ft} min={1} onChange={(v) => edit(room.id, { length_ft: v })} />
                <Num label="Left edge x (ft)" value={room.x_ft} onChange={(v) => edit(room.id, { x_ft: v })} />
                <Num label="Bottom edge y (ft)" value={room.y_ft} onChange={(v) => edit(room.id, { y_ft: v })} />
                <Num label="Window (sq ft)" value={room.window_sqft} min={0} step={0.5}
                  onChange={(v) => edit(room.id, { window_sqft: v })} />
                <Num label="Clear height (ft)" value={room.clear_height_ft ?? floor.clear_height_ft} min={1} step={0.25}
                  onChange={(v) => edit(room.id, { clear_height_ft: v === floor.clear_height_ft ? undefined : v })} />
              </div>
              <p className={styles.muted}>{room.windowAuto ? "Window follows the room size until you type one." : ""}</p>
              <button type="button" className={styles.tool}
                onClick={() => { change(removeRoom(plan, level, room.id)); setSelected(null); }}>Delete room</button>
            </section>
          ) : (
            <section className={styles.box} aria-label="Floor and stair">
              <h3>{FLOOR_LABEL(floor.level)} floor</h3>
              <div className={styles.pair}>
                <Num label="Floor to floor (ft)" value={floor.floor_height_ft} min={1} step={0.25}
                  onChange={(v) => change({ ...plan, floors: plan.floors.map((f) => f.level === level ? { ...f, floor_height_ft: v } : f) })} />
                <Num label="Clear height (ft)" value={floor.clear_height_ft} min={1} step={0.25}
                  onChange={(v) => change({ ...plan, floors: plan.floors.map((f) => f.level === level ? { ...f, clear_height_ft: v } : f) })} />
              </div>
              <h3>Stair and parking</h3>
              <div className={styles.pair}>
                <Num label="Stair width (ft)" value={plan.stair?.width_ft ?? 3.5} min={1} step={0.25}
                  onChange={(v) => change({ ...plan, stair: { ...(plan.stair ?? emptyPlan().stair!), width_ft: v } })} />
                <Num label="Riser (in)" value={plan.stair?.riser_in ?? 6.5} min={1} step={0.25}
                  onChange={(v) => change({ ...plan, stair: { ...(plan.stair ?? emptyPlan().stair!), riser_in: v } })} />
                <Num label="Tread (in)" value={plan.stair?.tread_in ?? 10} min={1} step={0.25}
                  onChange={(v) => change({ ...plan, stair: { ...(plan.stair ?? emptyPlan().stair!), tread_in: v } })} />
                <Num label="Car spaces" value={plan.parking_spaces} min={0} step={1}
                  onChange={(v) => change({ ...plan, parking_spaces: Math.round(v) })} />
              </div>
              <p className={styles.muted}>Click a room to edit it.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Num({ label, value, onChange, min, step = 0.5 }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; step?: number;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className={styles.field}>{label}
      <input type="number" inputMode="decimal" step={step} min={min} value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = Number(text);
          if (text.trim() === "" || !Number.isFinite(v) || (min !== undefined && v < min)) setText(String(value));
          else if (v !== value) onChange(v);
        }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
}
