"use client";
import { type Quality, smallDevice } from "@/lib/cedar/quality";
import { cutWalls } from "@/lib/cedar/cutaway";
import { zShift } from "@/lib/phase10c/views";
import { cedarTypes } from "@/lib/cedar/bridge";
import type { Cedar, Hint } from "@/lib/cedar/renderer";
import { ScreenButton, useCanvasScreen } from "../useCanvasScreen";
// Phase 10: the 3D panel, built from the same plan and drawing as the 2D editor, so every 2D
// edit is redrawn here as soon as the server answers. Loaded only when 3D is opened.
// Phase 10B: real materials, sky, frames, furniture, boundary wall, labels, a smooth walk with
// stairs and a minimap you can click to jump.
// Phase 10c: see the house from every side (corner, front, back, left, right, top, turn 45
// degrees, slow spin); one floor at a time (only that floor, set on the ground, with room names),
// or with the floors below, or all floors lifted apart; a guided tour that walks you through the
// whole house floor by floor and room by room; jump to any room while walking; brighter colours.
// Phase 10d: real-looking furniture made from the 2D furniture (lib/phase10d), the Soft look (or the
// Bright one), wood photo, ceilings and ceiling lights, door name plates, a street with a parked
// car, and a little person who walks in front of the camera in the walkthrough and the tour.
// Phase 10e: services layers (AC & air, wiring, water, drainage, gas) you switch on and off, X-ray,
// a legend; zoom buttons (+ / − / eye / behind / above / fit) and double-click to walk or fly there.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import type { Drawing, Plan } from "@/lib/phase9/drawing";
import { buildScene, floorName } from "@/lib/phase10/scene3d";
import { loadExtras, type Extras } from "@/lib/phase10/view3d";
import {
  dress, frames, furniture3d, outwardOf, roomAt, roomLabels, siteParts, wallThickness, type XPart,
} from "@/lib/phase10b/scene3dx";
import { buildTour, roomName, roomSpots, type TourPose, type TourShow } from "@/lib/phase10c/tour";
import { DIRS, levelsOf, recolour, showLabels, showParts, trees, type Dir, type Show } from "@/lib/phase10c/views";
import { furniture3d as furnitureItems } from "@/lib/phase10d/furniture3d";
import { ceilings, doorPlates, furnitureBlockers } from "@/lib/phase10d/interior";
import { softColours, street, type Look } from "@/lib/phase10d/look";
import { furnitureParts, PALETTE_BRIGHT, PALETTE_SOFT } from "@/lib/phase10d/models";
import { ZOOM } from "@/lib/phase10e/camera";
import { buildServices, SYSTEMS, type Sys } from "@/lib/phase10e/services3d";
import styles from "./model3d.module.css";
import Viewer3D, { type Mode, type TourCtl, type WalkCmd, type WalkPos } from "./Viewer3D";

type Props = {
  projectId: string;
  plan: Plan;
  drawing: Drawing;
  level?: number;
  editStartedAt?: number | null;
  extras?: Extras;
  fill?: boolean;
};

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Model3D({ projectId, plan, drawing, level: level2d, editStartedAt, extras: given, fill }: Props) {
  const [loaded, setExtras] = useState<Extras | null>(null);
  const extras = given ?? loaded;
  const screen = useCanvasScreen();
  const toolbar = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    if (!toolsOpen) return;
    const outside = (e: PointerEvent) => { if (!toolbar.current?.contains(e.target as Node)) setToolsOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setToolsOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [toolsOpen]);
  const [mode, setMode] = useState<Mode>("orbit");
  const [dir, setDir] = useState<Dir>("corner");
  const [turn, setTurn] = useState(0);
  const [spin, setSpin] = useState(false);
  const [level, setLevel] = useState<number | null>(level2d ?? null);
  const [detailed, setDetailed] = useState(true);
  const [action, setAction] = useState<Hint | null>(null);
  const cedar = useRef<Cedar | null>(null);
  const onCedar = useCallback((value: Cedar | null) => { cedar.current = value; }, []);
  const [below, setBelow] = useState(false);
  const [apart, setApart] = useState(false);
  const [names, setNames] = useState(false);
  const [cut, setCut] = useState(true);
  const [quality, setQuality] = useState<Quality>("auto");
  const [software, setSoftware] = useState(false);
  const light = quality === "light" || (quality === "auto" && (software || smallDevice(navigator)));
  const [shadowChoice, setShadows] = useState<boolean | null>(null);
  const shadows = shadowChoice ?? !light;
  const [furnished, setFurnished] = useState(true);
  const [look, setLook] = useState<Look>("soft");
  const [person, setPerson] = useState(true);
  const [layers, setLayers] = useState<Set<Sys>>(new Set());
  const [xray, setXray] = useState(false);
  const [zoomCmd, setZoomCmd] = useState<{ n: number; value?: number; delta?: number } | undefined>(undefined);
  const [view, setView] = useState<{ zoom: number; above: boolean }>({ zoom: ZOOM.behind, above: false });
  const onZoom = useCallback((zoom: number, above: boolean) => setView((v) => (v.above === above && Math.abs(v.zoom - zoom) < 0.02 ? v : { zoom, above })), []);
  const zoomBy = (delta: number) => setZoomCmd((c) => ({ n: (c?.n ?? 0) + 1, delta }));
  const zoomTo = (value: number) => setZoomCmd((c) => ({ n: (c?.n ?? 0) + 1, value }));
  function toggleLayer(k: Sys) {
    setLayers((old) => {
      const next = new Set(old);
      if (next.has(k)) next.delete(k); else { next.add(k); if (!old.size) setXray(true); }    // the first layer turns X-ray on
      if (!next.size) setXray(false);
      return next;
    });
  }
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
    if (given) return;
    let live = true;
    loadExtras(projectId).then((x) => live && setExtras(x)).catch(() => live && setExtras({ structure: null, services: null, site: null }));
    return () => { live = false; };
  }, [projectId, given]);


  const built = useMemo(() => {
    if (!extras) return null;
    const t = performance.now();
    const input = { plan, drawing, ...extras };
    const scene = buildScene(input);
    const thick = wallThickness(scene);
    const fr = frames(scene, thick, outwardOf(drawing));
    void furniture3d;                                   // Phase 10b blocks, replaced by the Phase 10d models
    const site = siteParts(input, scene);
    const labels = roomLabels(scene, plan);
    const types = new Map(plan.floors.flatMap((f) => f.rooms.map((r) => [r.id, r.type] as [string, string])));
    const paint = look === "soft" ? (ps: XPart[]) => softColours(ps, types) : recolour;
    const base = paint(dress(scene.parts, plan));
    const extra = paint(fr);
    const siteP = paint(site.parts);
    const main = drawing.doors.find((d) => d.kind === "main" && d.points?.length);
    const gate: [number, number] | null = main ? (main.axis === "x" ? [main.line, main.at_ft + main.width_ft / 2] : [main.at_ft + main.width_ft / 2, main.line]) : null;
    const st = street(site.road, gate, scene);
    const items = furnitureItems(input, scene);
    const palette = look === "soft" ? PALETTE_SOFT : PALETTE_BRIGHT;
    const furn = furnitureParts([...items.filter(o => !cedarTypes.has(o.type)), ...st.cars], palette);
    const lightFurn = () => furnitureParts(items.filter(o => cedarTypes.has(o.type)), palette);
    const windows = new Set(scene.openings.filter(o => o.kind === "window").map(o => o.id));
    const details = base.filter(p => p.kind !== "door" && p.kind !== "tank" && p.kind !== "solar"
      && !(p.kind === "window" && windows.has(p.ref ?? "")));
    const ceil = ceilings(scene, plan);
    const plates = doorPlates(scene, plan, drawing.doors);
    const svc = buildServices(input, scene, items, ceil.lights);
    const tr = trees(scene.ground, site.road);
    return { scene, base, extra, furn, lightFurn, details, site, siteP: [...siteP, ...st.parts], labels, trees: tr, levels: levelsOf(scene), items,
      ceil, plates, svc, ms: performance.now() - t };
  }, [plan, drawing, extras, look]);
  const furnitureWalls = useMemo(() => {
    const cache = new Map<number, ReturnType<typeof furnitureBlockers>>();
    return (lv: number) => {
      if (!built || !furnished) return [];
      let r = cache.get(lv);
      if (!r) { r = furnitureBlockers(built.items, lv); cache.set(lv, r); }
      return r;
    };
  }, [built, furnished]);

  const tour = useMemo(() => (built ? buildTour(built.scene, plan) : null), [built, plan]);

  const show: Show = useMemo(() => ({ level, below, apart: apart && level === null }), [level, below, apart]);
  const walkLevel0 = pos?.level ?? (level === built?.scene.roofLevel ? null : level) ?? built?.scene.start.level ?? 0;
  const tshow: TourShow | null = mode === "tour" ? tourPose?.p.show ?? { level: null, mode: "all" } : null;

  const interactive = detailed && !(xray && (mode === "orbit" || view.above));
  const cutLevel = cut && mode === "orbit" && !xray && !below && level !== built?.scene.roofLevel ? level : null;
  const simpleItems = useMemo(() => !interactive && built ? built.lightFurn() : [], [interactive, built]);
  const plates = useMemo(() => (mode === "walk" ? built?.plates.filter(p => p.level === walkLevel0) : built?.plates) ?? [],
    [walkLevel0, mode, built]);
  const parts = useMemo<XPart[]>(() => {
    if (!built) return [];
    const furn = furnished ? (interactive ? built.furn : [...built.furn, ...simpleItems])
      : built.furn.filter((p) => p.level === -9);
    const svc = layers.size ? built.svc.parts.filter((p) => layers.has(p.sys)) : [];
    const all = [...(interactive ? built.details : built.base), ...built.extra, ...furn, ...built.siteP, ...svc];
    // zoomed out above the person: the floors above and the ceilings are taken away so you look in
    const top = (L: number) => all.filter((p) => p.level === -9 || p.level <= L);
    if (mode === "walk") {
      if (view.above) return top(walkLevel0);
      // Keep the site, adjacent slab and roof in view, skipping interiors on other floors.
      return [...all.filter(p => p.level === -9 || p.level === walkLevel0 ||
        (p.level === walkLevel0 + 1 && p.kind === "slab") || p.level === built.scene.roofLevel),
        ...built.ceil.parts.filter(p => p.level === walkLevel0)];
    }
    if (mode === "tour" && tshow) {
      const L = tshow.level;
      if (tshow.mode === "all" || L === null) return all;
      if (view.above && tshow.mode === "inside") return top(L);
      const inside = tshow.mode === "inside" ? built.ceil.parts.filter((p) => p.level === L) : [];
      return [...all.filter((p) => p.level === -9 || p.level <= L || (tshow.mode === "inside" && p.level === L + 1 && p.kind === "slab")), ...inside];
    }
    const shown = showParts(built.scene, all, show);
    if (cutLevel === null) return shown;
    const base = built.scene.storeys.find(f => f.level === cutLevel)?.base ?? 0;
    return cutWalls(shown, cutLevel, base + zShift(built.scene, show)(cutLevel) + 3.15);
  }, [built, interactive, simpleItems, furnished, mode, show, cutLevel, tshow?.level, tshow?.mode, layers, view.above, walkLevel0]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = useMemo(() => {
    if (!built) return [];
    if (mode === "tour") return tshow?.mode === "upto" && tshow.level !== null ? built.labels.filter((l) => l.level === tshow.level) : [];
    if (mode === "walk" || !names) return [];
    // services labels (AC size, boards, tank, meters) for the layers that are on, on the floor shown
    const svc = layers.size && show.level !== null ? built.svc.labels.filter((l) => layers.has(l.sys)) : [];
    return showLabels(built.scene, [...built.labels, ...svc], show);
  }, [built, mode, names, show, tshow?.level, tshow?.mode, layers]);

  const reported = useRef<unknown>(null);
  const onDrawn = useCallback(() => {
    if (!built || reported.current === built) return;
    const first = reported.current === null;
    reported.current = built;
    const since = editStartedAt;
    setShown(!first && since ? `2D edit shown in 3D ${Math.round(performance.now() - since)} ms after it was sent`
      : `Built in ${built.ms.toFixed(0)} ms`);
  }, [built, editStartedAt]);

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
        if (e.key === "Escape" && !screen.full && !toolsOpen) orbit();
        if (interactive && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.code === "KeyE") { e.preventDefault(); cedar.current?.use(); }
          if (e.code === "KeyQ") { e.preventDefault(); cedar.current?.cycle(); }
        }
        if (e.key === "PageUp") { e.preventDefault(); setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "up" })); }
        if (e.key === "PageDown") { e.preventDefault(); setWalkCmd((c) => ({ n: (c?.n ?? 0) + 1, kind: "down" })); }
        if (e.key === "p" || e.key === "P") setPerson((v) => !v);
      } else {
        if (e.key === " ") { e.preventDefault(); togglePlay(); }
        if (e.key === "ArrowRight") { e.preventDefault(); jump(1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); jump(-1); }
        if (e.key === "Escape") { e.preventDefault(); orbit(); }
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!built || !tour) return <div className={styles.empty}>Loading the 3D model…</div>;
  const { scene } = built;
  const walkLevel = walkLevel0;
  const lvls = scene.storeys.map((s) => s.level);
  const here = pos ? roomAt(plan, pos.level, pos.x, pos.y) : null;

  function orbit(next?: Partial<{ dir: Dir; turn: number; level: number | null }>) {
    setMode("orbit");
    setToolsOpen(false);
    if (next?.dir !== undefined) setDir(next.dir);
    if (next?.turn !== undefined) setTurn(next.turn);
    if (next?.level !== undefined) setLevel(next.level);
    setCamKey((k) => k + 1);
  }
  function startTour() {
    setTourPose(null);
    setTourCtl({ playing: true, speed: tourCtl.speed });
    setMode("tour");
    setToolsOpen(false);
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
    <div className={styles.wrap} ref={screen.ref} data-full={screen.full} data-fill={!!fill} data-mode={mode}>
      {/* Phase 10e: one tidy toolbar. Views, floors, services and display options are grouped in menus. */}
      <div className={styles.bar} ref={toolbar} role="toolbar" aria-label="3D tools">
        <div className={styles.seg} role="group" aria-label="Look from outside or walk inside">
          <button type="button" aria-pressed={mode === "orbit"} title="Look at the building from outside" onClick={() => orbit()}>Orbit</button>
          <button type="button" aria-pressed={mode === "walk"} title="Walk through the building with your character"
            onClick={() => { setToolsOpen(false); setPos(null); setWalkCmd(undefined); setMode("walk"); setCamKey((k) => k + 1); }}>Walk inside</button>
        </div>
        <button type="button" className={styles.toolsBtn} aria-expanded={toolsOpen}
          onClick={() => setToolsOpen(v => !v)}>Tools</button>
        <div className={styles.tools} data-open={toolsOpen}>
          <button type="button" className={`${styles.tourBtn} ${mode === "tour" ? styles.tourOn : ""}`}
            onClick={() => (mode === "tour" ? orbit() : startTour())} title="The camera walks you through the whole building, floor by floor and room by room">
            {mode === "tour" ? "■ Stop tour" : "▶ Guided tour"}
          </button>
          {mode === "orbit" && <>
          <label className={styles.pick} title="Where you look from">
            <span>View</span>
            <select aria-label="View" value={dir} onChange={(e) => orbit({ dir: e.target.value as Dir, turn: 0 })}>
              {DIRS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
            </select>
          </label>
          <div className={styles.seg} role="group" aria-label="Turn">
            <button type="button" title="Turn the building left (45°)" aria-label="Turn left" onClick={() => orbit({ turn: turn - 1 })}>⟲</button>
            <button type="button" title="Turn the building right (45°)" aria-label="Turn right" onClick={() => orbit({ turn: turn + 1 })}>⟳</button>
          </div>
          </>}
          {mode === "orbit" && <label className={styles.pick} title="Show the whole building or one floor">
            <span>Floor</span>
            <select aria-label="Floor" value={level === null ? "all" : String(level)} onChange={(e) => orbit({ level: e.target.value === "all" ? null : Number(e.target.value) })}>
              <option value="all">Whole building</option>
              {built.levels.map((s) => <option key={s.level} value={s.level}>{s.name === "Roof" ? "Roof" : `${s.name} floor`}</option>)}
            </select>
          </label>}
          {mode === "orbit" && level !== null && level !== scene.roofLevel && !below && !xray && (
            <button type="button" className={styles.btn} aria-pressed={cut} onClick={() => setCut(v => !v)}
              title="Lower the walls to see the interior">{cut ? "Full walls" : "Cutaway"}</button>
          )}
          <Menu label="Services" count={layers.size} title="AC ducts, wiring, water, drainage and gas">
            {SYSTEMS.map((x) => (
              <label key={x.key} className={styles.menuItem} title={x.hint}>
                <input type="checkbox" checked={layers.has(x.key)} onChange={() => toggleLayer(x.key)} />
                <i className={styles.dot} style={{ background: x.color }} />{x.label}
              </label>
            ))}
            <hr />
            <label className={styles.menuItem} title="Make the walls and floors see-through so the services stand out (from outside and in the Above view)">
              <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} />X-ray (see-through walls)
            </label>
            <button type="button" className={styles.small} onClick={() => { const all = layers.size === SYSTEMS.length; setLayers(all ? new Set() : new Set(SYSTEMS.map((x) => x.key))); setXray(!all); }}>
              {layers.size === SYSTEMS.length ? "Hide all" : "Show all"}
            </button>
          </Menu>
          <Menu label="Display" title="Names, furniture, shadows, colours…">
            <label className={styles.menuRow}>Graphics
              <select aria-label="Graphics" value={quality} onChange={e => { setQuality(e.target.value as Quality); setShadows(null); }}>
                <option value="auto">Auto · {smallDevice(navigator) || software ? "Light" : "Balanced"}</option>
                <option value="light">Light</option>
                <option value="high">High detail</option>
              </select>
            </label>
            <label className={styles.menuItem}><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />Room names</label>
            <label className={styles.menuItem} title="Detailed models and hands-on walkthrough. Turn off for a lighter view.">
              <input type="checkbox" checked={detailed} onChange={e => setDetailed(e.target.checked)} />Cedar interiors
            </label>
            <label className={styles.menuItem}><input type="checkbox" checked={furnished} onChange={(e) => setFurnished(e.target.checked)} />Furniture</label>
            <label className={styles.menuItem}><input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />Shadows</label>
            <label className={styles.menuItem} title="Show the character in walkthrough and guided tour">
              <input type="checkbox" checked={person} onChange={(e) => setPerson(e.target.checked)} />Person
            </label>
            {level === null
              ? <label className={styles.menuItem}><input type="checkbox" checked={apart} onChange={(e) => { setApart(e.target.checked); orbit(); }} />Floors apart</label>
              : <label className={styles.menuItem}><input type="checkbox" checked={below} onChange={(e) => { setBelow(e.target.checked); orbit(); }} />With floors below</label>}
            <label className={styles.menuItem}><input type="checkbox" checked={spin} onChange={(e) => { setSpin(e.target.checked); if (mode !== "orbit") orbit(); }} />Spin slowly</label>
            <hr />
            <div className={styles.menuRow}>
              <span>Colours</span>
              <div className={styles.seg} role="group" aria-label="Colours">
                <button type="button" aria-pressed={look === "soft"} title="Calm sage greens, warm wood, cream walls, pale sky" onClick={() => setLook("soft")}>Soft</button>
                <button type="button" aria-pressed={look === "bright"} title="Strong colours with more contrast (sand walls, brick boundary)" onClick={() => setLook("bright")}>Bright</button>
              </div>
            </div>
          </Menu>
          <Menu label="Help" title="Controls and model notes" count={scene.notes.length}>
            <div className={styles.guide}>
              <b>Orbit</b>
              <p>Drag to rotate, right-drag to pan and scroll to zoom. Double-click a point to move closer.</p>
              <b>Walk inside</b>
              <p>Move with W A S D, turn with the arrow keys or drag to look. Hold Shift to run. Double-click the floor to walk there.</p>
              <p>Approach an object and press E to use it. Press Q to switch actions. P toggles your character. Page Up and Page Down change floors.</p>
              <b>Guided tour</b>
              <p>Press Space to pause and the arrow keys to skip rooms.</p>
              <b>Model notes</b>
              <p>3D assumes a 1.5 ft plinth, 7 ft doors, a 3 ft parapet and 5 ft boundary with a 10 ft gate. Finishes and extra furnishings are illustrative.</p>
              <p className={styles.status} role="status" aria-live="polite">
                {shown} · {scene.openings.length} doors and windows
                {mode === "orbit" && level !== null ? ` · showing ${below ? "up to" : "only"} the ${(floorLabel ?? "").toLowerCase()}${floorLabel === "Roof" ? "" : " floor"}` : ""}
                {mode === "tour" ? ` · guided tour ${fmtTime(tour.total)}, ${tour.stops.length} stops` : ""}
              </p>
              {scene.notes.length > 0 && <div className={styles.notes}>{scene.notes.map((n, i) => <p key={i}>{n}</p>)}</div>}
            </div>
          </Menu>
        </div>
        <ScreenButton screen={screen} className={styles.fullBtn} label="Full screen 3D" />
      </div>
      <div className={styles.canvas} tabIndex={0} aria-label={`3D model, ${mode === "orbit" ? dir : mode} view`}>
        <Viewer3D light={light} onSoftware={setSoftware} cutLevel={cutLevel} onCedar={onCedar} detailed={interactive} doors={drawing.doors} items={built.items}
          furnished={furnished} onHint={setAction} scene={scene} plan={plan} parts={parts} labels={labels} trees={built.trees}
          ground={{ plot: scene.ground, road: built.site.road }} mode={mode} dir={dir} turn={turn} spin={spin} show={show}
          level={mode === "walk" ? (level !== null && level !== scene.roofLevel ? level : scene.start.level) : level} camKey={camKey}
          shadows={shadows} walkCmd={walkCmd} onWalk={setPos} onDrawn={onDrawn}
          tour={tour} tourCtl={tourCtl} onTour={onTour}
          look={look} lights={built.ceil.lights} plates={plates} person={person} furnitureWalls={furnitureWalls}
          xray={xray && (mode === "orbit" || view.above)} zoomCmd={zoomCmd} onZoom={onZoom} />
        {layers.size > 0 && <ServiceDetails layers={layers} summary={built.svc.summary} />}
        <div className={styles.zoom} role="group" aria-label="Zoom">
          <button type="button" title="Zoom in (+)" aria-label="Zoom in" onClick={() => zoomBy(mode === "orbit" ? -1 : -ZOOM.step)}>+</button>
          <button type="button" title="Zoom out (−)" aria-label="Zoom out" onClick={() => zoomBy(mode === "orbit" ? 1 : ZOOM.step)}>−</button>
          {mode === "orbit"
            ? <button type="button" title="See the whole house again" onClick={() => orbit()}>Fit</button>
            : <>
              <button type="button" aria-pressed={view.zoom < ZOOM.firstBelow} title="Your own eyes" onClick={() => { setPerson(true); zoomTo(ZOOM.eye); }}>Eye</button>
              <button type="button" aria-pressed={view.zoom >= ZOOM.firstBelow && !view.above} title="Behind the person" onClick={() => { setPerson(true); zoomTo(ZOOM.behind); }}>Behind</button>
              <button type="button" aria-pressed={view.above} title="From above: see the person and the rooms round them" onClick={() => { setPerson(true); zoomTo(ZOOM.above); }}>Above</button>
            </>}
        </div>
        {mode === "orbit" && floorLabel && (
          <div className={styles.floorTag}>{floorLabel === "Roof" ? "Roof" : `${floorLabel} floor`}{below ? " and below" : " only"}</div>
        )}
        {mode === "walk" && (
          <>
            <div className={styles.walkHint}>
              <b>{floorName(walkLevel)} floor{here ? ` · ${here}` : ""}</b>
              <span>W A S D to move · Drag to look · Shift to run</span>
              {interactive && !action?.label && <span>Move closer to a door or furniture to interact.</span>}
            </div>
            {interactive && action?.label && (
              <div className={styles.actions} role="group" aria-label="Nearby actions" aria-live="polite">
                <button type="button" onClick={() => cedar.current?.use()}><kbd>E</kbd>{action.label}</button>
                {action.cycle && <button type="button" onClick={() => cedar.current?.cycle()}><kbd>Q</kbd>Next action</button>}
              </div>
            )}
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
    </div>
  );
}

// Collapsing the key must leave the active 3D layers and X-ray untouched.
function ServiceDetails({ layers, summary }: { layers: ReadonlySet<Sys>; summary: Record<Sys, string[]> }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <div className={styles.legend}>
      <div className={styles.legendHead}>
        {open && <strong>Service details</strong>}
        <button type="button" aria-expanded={open} aria-controls={id}
          aria-label={open ? "Hide service details" : "Show service details"}
          onClick={() => setOpen(value => !value)}>
          {open ? "Hide" : "Show details"}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d={open ? "M3 10l5-5 5 5" : "M3 6l5 5 5-5"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <div className={styles.legendBody} id={id} role="region" aria-label="Services legend" hidden={!open}>
        {SYSTEMS.filter((x) => layers.has(x.key)).map((x) => (
          <div key={x.key}>
            <b><i className={styles.dot} style={{ background: x.color }} />{x.label}</b>
            {summary[x.key].length ? summary[x.key].map((t, i) => <span key={i}>{t}</span>) : <span>Nothing to show on this plan</span>}
            {x.key === "water" && <span><i className={styles.dot} style={{ background: "#2f6fd6" }} />cold <i className={styles.dot} style={{ background: "#d8442f" }} />hot</span>}
          </div>
        ))}
        <small>Concept from the plan, to explain it. An MEP engineer must design the real sizes and routes.</small>
      </div>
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

/** A small drop-down panel for a group of options; closes on a click outside or Esc. */
function Menu({ label, count, title, children }: { label: string; count?: number; title?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className={styles.menu} ref={ref}>
      <button type="button" className={styles.menuBtn} aria-expanded={open} title={title} onClick={() => setOpen((o) => !o)}>
        {label}{count ? <b className={styles.badge}>{count}</b> : null}<span aria-hidden> ▾</span>
      </button>
      {open && <div className={styles.menuPanel} role="group" aria-label={label}>{children}</div>}
    </div>
  );
}
