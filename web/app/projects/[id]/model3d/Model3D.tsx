"use client";
// Phase 10: the 3D panel, built from the same plan and drawing as the 2D editor, so every 2D
// edit is redrawn here as soon as the server answers. Loaded only when 3D is opened.
// Phase 10B: real materials, sky, frames, furniture, boundary wall, labels, a smooth walk with
// stairs and a minimap you can click to jump.
// Phase 10c: see the house from every side (corner, front, back, left, right, top, turn 45
// degrees, slow spin); one floor at a time (only that floor, set on the ground, with room names),
// or with the floors below, or all floors lifted apart; a guided tour that walks you through the
// whole house floor by floor and room by room; jump to any room while walking; brighter colours.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Drawing, Plan } from "@/lib/phase9/drawing";
import { buildScene, floorName } from "@/lib/phase10/scene3d";
import { loadExtras, type Extras } from "@/lib/phase10/view3d";
import {
  dress, frames, furniture3d, outwardOf, roomAt, roomLabels, siteParts, wallThickness, type XPart,
} from "@/lib/phase10b/scene3dx";
import { buildTour, roomName, roomSpots, type TourPose, type TourShow } from "@/lib/phase10c/tour";
import { DIRS, levelsOf, recolour, showLabels, showParts, trees, type Dir, type Show } from "@/lib/phase10c/views";
import styles from "./model3d.module.css";
import Viewer3D, { type Mode, type TourCtl, type WalkCmd, type WalkPos } from "./Viewer3D";

type Props = {
  projectId: string;
  plan: Plan;
  drawing: Drawing;
  level?: number;
  editStartedAt?: number | null;
  extras?: Extras;
};

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Model3D({ projectId, plan, drawing, level: level2d, editStartedAt, extras: given }: Props) {
  const [extras, setExtras] = useState<Extras | null>(given ?? null);
  const [mode, setMode] = useState<Mode>("orbit");
  const [dir, setDir] = useState<Dir>("corner");
  const [turn, setTurn] = useState(0);
  const [spin, setSpin] = useState(false);
  const [level, setLevel] = useState<number | null>(null);
  const [below, setBelow] = useState(false);
  const [apart, setApart] = useState(false);
  const [names, setNames] = useState(true);
  const [shadows, setShadows] = useState(true);
  const [furnished, setFurnished] = useState(true);
  const [camKey, setCamKey] = useState(0);
  const [shown, setShown] = useState<string>("");
  const [walkCmd, setWalkCmd] = useState<WalkCmd | undefined>(undefined);
  const [pos, setPos] = useState<WalkPos | null>(null);
  const [tourCtl, setTourCtl] = useState<TourCtl>({ playing: true, speed: 1 });
  const [tourPose, setTourPose] = useState<{ p: TourPose; t: number } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const listRef = useRef<HTMLOListElement>(null);
  const curStop = tourPose?.p.stop;
  useEffect(() => { listRef.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }); }, [curStop, listOpen]);

  useEffect(() => {
    if (given) { setExtras(given); return; }
    let live = true;
    loadExtras(projectId).then((x) => live && setExtras(x)).catch(() => live && setExtras({ structure: null, services: null, site: null }));
    return () => { live = false; };
  }, [projectId, given]);

  useEffect(() => { if (level2d !== undefined && level !== null) setLevel(level2d); }, [level2d]); // eslint-disable-line react-hooks/exhaustive-deps

  const built = useMemo(() => {
    if (!extras) return null;
    const t = performance.now();
    const input = { plan, drawing, ...extras };
    const scene = buildScene(input);
    const thick = wallThickness(scene);
    const fr = frames(scene, thick, outwardOf(drawing));
    const furn = furniture3d(input, scene);
    const site = siteParts(input, scene);
    const labels = roomLabels(scene, plan);
    const base = recolour(dress(scene.parts, plan));
    const extra = recolour(fr);
    const siteP = recolour(site.parts);
    const tr = trees(scene.ground, site.road);
    return { scene, base, extra, furn, site, siteP, labels, trees: tr, levels: levelsOf(scene), ms: performance.now() - t };
  }, [plan, drawing, extras]);

  const tour = useMemo(() => (built ? buildTour(built.scene, plan) : null), [built, plan]);

  const show: Show = useMemo(() => ({ level, below, apart: apart && level === null }), [level, below, apart]);
  const tshow: TourShow | null = mode === "tour" ? tourPose?.p.show ?? { level: null, mode: "all" } : null;

  const parts = useMemo<XPart[]>(() => {
    if (!built) return [];
    const all = [...built.base, ...built.extra, ...(furnished ? built.furn : []), ...built.siteP];
    if (mode === "walk") return all;
    if (mode === "tour" && tshow) {
      const L = tshow.level;
      if (tshow.mode === "all" || L === null) return all;
      return all.filter((p) => p.level === -9 || p.level <= L || (tshow.mode === "inside" && p.level === L + 1 && p.kind === "slab"));
    }
    return showParts(built.scene, all, show);
  }, [built, furnished, mode, show, tshow?.level, tshow?.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = useMemo(() => {
    if (!built) return [];
    if (mode === "tour") return tshow?.mode === "upto" && tshow.level !== null ? built.labels.filter((l) => l.level === tshow.level) : [];
    if (mode === "walk" || !names) return [];
    return showLabels(built.scene, built.labels, show);
  }, [built, mode, names, show, tshow?.level, tshow?.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = useRef<number | null | undefined>(editStartedAt);
  edit.current = editStartedAt;
  const reported = useRef<unknown>(null);
  const onDrawn = useCallback(() => {
    if (!built || reported.current === built) return;
    const first = reported.current === null;
    reported.current = built;
    const since = edit.current;
    setShown(!first && since ? `2D edit shown in 3D ${Math.round(performance.now() - since)} ms after it was sent`
      : `Built in ${built.ms.toFixed(0)} ms`);
  }, [built]);

  const onTour = useCallback((p: TourPose, t: number) => {
    setTourPose({ p, t });
    if (p.done) setTourCtl((c) => (c.playing ? { ...c, playing: false } : c));
  }, []);

  // PageUp / PageDown: stairs while walking; space / arrows during the tour
  useEffect(() => {
    if (mode === "orbit") return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      if (mode === "walk") {
        if (e.key === "PageUp") { e.preventDefault(); setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "up" })); }
        if (e.key === "PageDown") { e.preventDefault(); setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "down" })); }
      } else {
        if (e.key === " ") { e.preventDefault(); togglePlay(); }
        if (e.key === "ArrowRight") { e.preventDefault(); jump(1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); jump(-1); }
        if (e.key === "Escape") { e.preventDefault(); orbit(); }
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!built || !tour) return <div className={styles.empty}>Loading the 3D model…</div>;
  const { scene } = built;
  const walkLevel = pos?.level ?? level ?? scene.start.level;
  const lvls = scene.storeys.map((s) => s.level);
  const here = pos ? roomAt(plan, pos.level, pos.x, pos.y) : null;

  function orbit(next?: Partial<{ dir: Dir; turn: number; level: number | null }>) {
    setMode("orbit");
    if (next?.dir !== undefined) setDir(next.dir);
    if (next?.turn !== undefined) setTurn(next.turn);
    if (next?.level !== undefined) setLevel(next.level);
    setCamKey((k) => k + 1);
  }
  function startTour() {
    setTourPose(null);
    setTourCtl({ playing: true, speed: tourCtl.speed });
    setMode("tour");
    setCamKey((k) => k + 1);
  }
  function togglePlay() {
    setTourCtl((c) => {
      // pressing play at the end starts again
      if (!c.playing && tourPose?.p.done) return { ...c, playing: true, seek: { n: (c.seek?.n ?? 0) + 1, t: 0 } };
      return { ...c, playing: !c.playing };
    });
  }
  function seek(t: number) { setTourCtl((c) => ({ ...c, seek: { n: (c.seek?.n ?? 0) + 1, t } })); }
  function jump(d: number) {
    const st = tourPose?.p.stop ?? 0;
    const i = Math.max(0, Math.min(tour!.stops.length - 1, st + d));
    // "back" within a few seconds of a stop goes to the one before; otherwise to the start of this one
    const back = d < 0 && tourPose && tourPose.t - tour!.stops[st].t > 2 ? st : i;
    seek(tour!.stops[d < 0 ? back : i].t + 0.01);
  }

  const floorLabel = level === null ? null : built.levels.find((l) => l.level === level)?.name;
  const tp = tourPose?.p;
  const tourTag = tp && tp.label.includes(":") ? tp.label.split(":")[0] : null;
  const tourName = tp ? (tp.label.includes(":") ? tp.label.slice(tp.label.indexOf(":") + 1).trim() : tp.label) : "Starting the tour…";

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <button type="button" className={`${styles.tourBtn} ${mode === "tour" ? styles.tourOn : ""}`}
          onClick={() => (mode === "tour" ? orbit() : startTour())} title="The camera walks you through the whole house, floor by floor and room by room">
          {mode === "tour" ? "■ Stop tour" : "▶ Guided tour"}
        </button>
        <div className={styles.seg} role="group" aria-label="View">
          {DIRS.map((v) => (
            <button key={v.key} type="button" title={v.hint} aria-pressed={mode === "orbit" && dir === v.key && turn === 0}
              onClick={() => orbit({ dir: v.key, turn: 0 })}>{v.label}</button>
          ))}
          <button type="button" title="Walk inside yourself, at eye height" aria-pressed={mode === "walk"}
            onClick={() => { setMode("walk"); setCamKey((k) => k + 1); }}>Walkthrough</button>
        </div>
        <div className={styles.seg} role="group" aria-label="Turn">
          <button type="button" title="Turn the house left (45°)" aria-label="Turn left" onClick={() => orbit({ turn: turn - 1 })}>⟲</button>
          <button type="button" title="Turn the house right (45°)" aria-label="Turn right" onClick={() => orbit({ turn: turn + 1 })}>⟳</button>
        </div>
        <label className={styles.check}><input type="checkbox" checked={spin} onChange={(e) => { setSpin(e.target.checked); if (mode !== "orbit") orbit(); }} />Spin</label>
      </div>
      <div className={styles.bar}>
        <span className={styles.barLabel}>Show</span>
        <div className={styles.seg} role="group" aria-label="Floor in 3D">
          <button type="button" aria-pressed={level === null} onClick={() => orbit({ level: null })}>Whole house</button>
          {built.levels.map((s) => (
            <button key={s.level} type="button" aria-pressed={level === s.level} title={`Only the ${s.name.toLowerCase()}${s.name === "Roof" ? "" : " floor"}, with room names`}
              onClick={() => orbit({ level: s.level })}>{s.name}</button>
          ))}
        </div>
        {level === null
          ? <label className={styles.check}><input type="checkbox" checked={apart} onChange={(e) => { setApart(e.target.checked); orbit(); }} />Floors apart</label>
          : <label className={styles.check}><input type="checkbox" checked={below} onChange={(e) => { setBelow(e.target.checked); orbit(); }} />With floors below</label>}
        <label className={styles.check}><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />Room names</label>
        <label className={styles.check}><input type="checkbox" checked={furnished} onChange={(e) => setFurnished(e.target.checked)} />Furniture</label>
        <label className={styles.check}><input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />Shadows</label>
      </div>
      <div className={styles.canvas} tabIndex={0} aria-label={`3D model, ${mode === "orbit" ? dir : mode} view`}>
        <Viewer3D scene={scene} plan={plan} parts={parts} labels={labels} trees={built.trees}
          ground={{ plot: scene.ground, road: built.site.road }} mode={mode} dir={dir} turn={turn} spin={spin} show={show}
          level={mode === "walk" ? (level !== null && level !== scene.roofLevel ? level : scene.start.level) : level} camKey={camKey}
          shadows={shadows} walkCmd={walkCmd} onWalk={setPos} onDrawn={onDrawn}
          tour={tour} tourCtl={tourCtl} onTour={onTour} />
        {mode === "orbit" && floorLabel && (
          <div className={styles.floorTag}>{floorLabel === "Roof" ? "Roof" : `${floorLabel} floor`}{below ? " and below" : " only"}</div>
        )}
        {mode === "walk" && (
          <>
            <div className={styles.walkHint}>
              <b>{floorName(walkLevel)} floor{here ? ` · ${here}` : ""}</b>
              <span>W/S walk · A/D side · ←/→ turn · drag to look · Shift run</span>
            </div>
            <div className={styles.walkBtns}>
              <button type="button" disabled={lvls.indexOf(walkLevel) >= lvls.length - 1}
                onClick={() => setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "up" }))}>▲ Upstairs</button>
              <button type="button" disabled={lvls.indexOf(walkLevel) <= 0}
                onClick={() => setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "down" }))}>▼ Downstairs</button>
              <button type="button" onClick={() => setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "reset" }))}>Main door</button>
              <select aria-label="Go to a room" value="" onChange={(e) => {
                const [lv, id] = e.target.value.split("|");
                const r = plan.floors.find((f) => f.level === Number(lv))?.rooms.find((q) => q.id === id);
                if (r) {
                  // stand just inside the room's door, facing in
                  const sp = roomSpots(scene, Number(lv), r)[0];
                  setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "teleport", x: sp.x, y: sp.y, yaw: sp.yaw, level: Number(lv) }));
                }
                (e.target as HTMLSelectElement).blur();
              }}>
                <option value="">Go to a room…</option>
                {plan.floors.map((f) => (
                  <optgroup key={f.level} label={`${floorName(f.level)} floor`}>
                    {f.rooms.filter((r) => r.width_ft * r.length_ft >= 12 && !(r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup")))
                      .map((r) => <option key={r.id} value={`${f.level}|${r.id}`}>{roomName(r)}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <MiniMap plan={plan} level={walkLevel} pos={pos}
              onJump={(x, y) => setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "teleport", x, y }))} />
          </>
        )}
        {mode === "tour" && (
          <>
            <div className={styles.tourTitle} aria-live="polite">
              {tourTag && <span>{tourTag}</span>}
              <b>{tourName.charAt(0).toUpperCase() + tourName.slice(1)}</b>
              {tp && <small>Stop {tp.stop + 1} of {tour.stops.length}</small>}
            </div>
            <div className={styles.tourBar}>
              <button type="button" onClick={() => jump(-1)} title="Back (←)" aria-label="Previous stop">⏮</button>
              <button type="button" onClick={togglePlay} title="Pause / play (space)" aria-label={tourCtl.playing ? "Pause" : "Play"} className={styles.play}>
                {tourCtl.playing ? "❚❚" : "▶"}
              </button>
              <button type="button" onClick={() => jump(1)} title="Next (→)" aria-label="Next stop">⏭</button>
              <div className={styles.track} role="slider" aria-label="Tour position" aria-valuemin={0} aria-valuemax={Math.round(tour.total)}
                aria-valuenow={Math.round(tourPose?.t ?? 0)} tabIndex={0}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * tour.total); }}>
                <div className={styles.fill} style={{ width: `${((tourPose?.t ?? 0) / tour.total) * 100}%` }} />
                {tour.stops.map((s, i) => <i key={i} style={{ left: `${(s.t / tour.total) * 100}%` }} className={s.room ? "" : styles.major} />)}
              </div>
              <span className={styles.time}>{fmtTime(tourPose?.t ?? 0)} / {fmtTime(tour.total)}</span>
              <button type="button" onClick={() => setTourCtl((c) => ({ ...c, speed: c.speed === 1 ? 2 : c.speed === 2 ? 0.5 : 1 }))}
                title="Speed" aria-label="Speed">{tourCtl.speed === 0.5 ? "½×" : `${tourCtl.speed}×`}</button>
              <button type="button" onClick={() => setListOpen((v) => !v)} aria-pressed={listOpen} aria-label="List of stops" title="Show / hide the list of rooms">☰</button>
              <button type="button" onClick={() => orbit()} aria-label="Exit tour" title="Exit (Esc)">✕</button>
            </div>
            {listOpen && <ol ref={listRef} className={styles.stops} aria-label="Tour stops">
              {tour.stops.map((s, i) => (
                <li key={i} aria-current={tp?.stop === i ? "step" : undefined}>
                  <button type="button" onClick={() => seek(s.t + 0.01)}>{s.label}</button>
                </li>
              ))}
            </ol>}
            {tp && tp.level !== null && tp.level !== scene.roofLevel && tp.show.mode === "inside" && (
              <MiniMap plan={plan} level={tp.level} pos={{ x: tp.pos[0], y: tp.pos[1], yaw: Math.atan2(tp.look[1] - tp.pos[1], tp.look[0] - tp.pos[0]), level: tp.level }}
                onJump={() => {}} />
            )}
          </>
        )}
      </div>
      <p className={styles.status} role="status" aria-live="polite">
        {shown} · {scene.openings.length} doors and windows
        {mode === "orbit" && level !== null ? ` · showing ${below ? "up to" : "only"} the ${(floorLabel ?? "").toLowerCase()}${floorLabel === "Roof" ? "" : " floor"}` : ""}
        {mode === "tour" ? ` · guided tour ${fmtTime(tour.total)}, ${tour.stops.length} stops` : ""}
      </p>
      {scene.notes.length > 0 && <div className={styles.notes}>{scene.notes.map((n, i) => <p key={i}>{n}</p>)}</div>}
      <p className={styles.help}>
        Drag to turn the house, scroll to zoom, right-drag to move it. Front / Back / Left / Right are as you stand on the road facing the house.
        Pick a floor to see only that floor with its room names. Guided tour: space pauses, ← / → go to the previous / next room.
        3D only: plinth 1.5 ft, doors 7 ft, parapet 3 ft, boundary wall 5 ft with a 10 ft gate (ASSUMED); finishes, trees and furniture are only a picture.
      </p>
    </div>
  );
}

function MiniMap({ plan, level, pos, onJump }: { plan: Plan; level: number; pos: WalkPos | null; onJump: (x: number, y: number) => void }) {
  const f = plan.floors.find((x) => x.level === level);
  if (!f || !f.rooms.length) return null;
  const xs = f.rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]), ys = f.rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  const W = x1 - x0, H = y1 - y0;
  return (
    <svg className={styles.mini} viewBox={`0 0 ${W} ${H}`} aria-label="Minimap: click to jump there"
      onClick={(e) => {
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const sx = W / r.width, sy = H / r.height, s = Math.max(sx, sy);
        const ox = (r.width * s - W) / 2, oy = (r.height * s - H) / 2;
        const x = (e.clientX - r.left) * s - ox + x0, y = y1 - ((e.clientY - r.top) * s - oy);
        if (f.rooms.some((q) => q.x_ft + 0.8 < x && x < q.x_ft + q.width_ft - 0.8 && q.y_ft + 0.8 < y && y < q.y_ft + q.length_ft - 0.8)) onJump(x, y);
      }}>
      {f.rooms.map((r) => (
        <g key={r.id}>
          <rect x={r.x_ft - x0} y={y1 - r.y_ft - r.length_ft} width={r.width_ft} height={r.length_ft} />
          {r.width_ft > 6 && r.length_ft > 4 && (
            <text x={r.x_ft - x0 + r.width_ft / 2} y={y1 - r.y_ft - r.length_ft / 2} textAnchor="middle" dominantBaseline="central">
              {(r.name ?? r.type).replace(/\s*\(.*\)\s*/g, "").slice(0, 12)}
            </text>
          )}
        </g>
      ))}
      {pos && (
        <g transform={`translate(${pos.x - x0} ${y1 - pos.y}) rotate(${(-pos.yaw * 180) / Math.PI})`}>
          <path d="M0 0 L5 -2.6 A6 6 0 0 1 5 2.6 Z" className={styles.cone} />
          <circle r={0.9} className={styles.me} />
        </g>
      )}
    </svg>
  );
}
