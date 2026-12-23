"use client";
// Phase 10 drew the scene as two instanced meshes in flat colours. Phase 10B keeps the same
// scene (lib/phase10/scene3d.ts, so every 2D edit still shows here at once) and dresses it:
//   - one instanced mesh per MATERIAL (plaster, marble, wooden floor, tiles, stone, door wood,
//     aluminium frames, glass, ...), textures laid in world feet; still ~15 draw calls
//   - window and door frames, sill ledges, furniture blocks, boundary wall with a gate, road
//   - a sky with soft sun light, image-based light from the sky, soft shadows, ACES tone mapping
//   - room labels in the top / cutaway views
//   - smooth orbit (damping) and smooth flights between the preset views
//   - a smooth walkthrough: eases in and out of walking, eased mouse look, small head bob,
//     going up and down the stairs (buttons or PageUp / PageDown), click the minimap to jump
// Phase 10c: six side views (corner, front, back, left, right, top), turning 45 degrees at a time,
// a slow spin, the guided tour (lib/phase10c/tour.ts) that drives the camera by itself, trees,
// stronger sun and deeper sky for more contrast.
// Phase 10d: furniture models (rounded solids, lib/phase10d/models.ts), the Soft look (pale sky and
// haze), ceilings with lights that switch on near you, name plates over the doors, and a little
// person who walks in front of the camera in the walkthrough and on the guided tour.
// Phase 10e: building services (ducts, wiring, pipes) with an X-ray view, one zoom from your own
// eyes to high above the person (mouse wheel, + / − keys or buttons), double-click to walk there,
// faster walking, and speed: shadows drawn only when something changes, sharpness that adapts.
// The frame loop runs only when something moves (orbit easing, a flight, a spin, walking, the tour).

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { frameBudget, resolutionBudget } from "@/lib/cedar/quality";
import { mountCedar, type Cedar, type Hint, type Pose } from "@/lib/cedar/renderer";
import type { Door } from "@/lib/phase9/drawing";
import type { Item3 } from "@/lib/phase10d/furniture3d";
import { zShift } from "@/lib/phase10c/views";
import { type Scene } from "@/lib/phase10/scene3d";
import { partMatrix, keyOf } from "@/lib/phase10/view3d";
import {
  changeFloor, newWalker, WALK, walkFrame, type Label3, type MatKey, type Walker, type WalkKeys, type XPart,
} from "@/lib/phase10b/scene3dx";
import { blockers } from "@/lib/phase10/scene3d";
import type { Plan3 } from "@/lib/phase10/scene3d";
import { sampleTour, type Tour, type TourPose } from "@/lib/phase10c/tour";
import { viewCamera, type Dir, type Show, type Tree } from "@/lib/phase10c/views";
import { type Light3, type Plate3 } from "@/lib/phase10d/interior";
import { followCamera, walkGrid, walkTo, ZOOM } from "@/lib/phase10e/camera";
import { AIR, type Look } from "@/lib/phase10d/look";
import type { Rect } from "@/lib/phase10/scene3d";
import { EYE_FT } from "@/lib/phase10/scene3d";
import { Air, Person, Plates, RoomLights, type PersonState } from "./Interior3D";
import { ghost, isGhostable, labelTexture, material, onTextureLoaded, skyTexture } from "./materials";

export type WalkCmd = { n: number; kind: "up" | "down" | "teleport" | "reset"; x?: number; y?: number; level?: number; yaw?: number };
export type Mode = "orbit" | "walk" | "tour";
export type TourCtl = { playing: boolean; speed: number; seek?: { n: number; t: number } };
export type WalkPos = { x: number; y: number; yaw: number; level: number };

type Props = {
  scene: Scene;
  plan: Plan3;
  light: boolean;
  onSoftware: (software: boolean) => void;
  cutLevel: number | null;
  detailed: boolean;
  furnished: boolean;
  onCedar: (instance: Cedar | null) => void;
  doors: Door[];
  items: Item3[];
  onHint: (hint: Hint) => void;
  parts: XPart[];
  labels: Label3[];
  ground: { plot: number[][]; road: number[][] | null };
  trees: Tree[];
  mode: Mode;
  dir: Dir;
  turn: number;
  spin: boolean;
  show: Show;
  level: number | null;      // floor to walk on
  camKey: number;
  shadows: boolean;
  walkCmd?: WalkCmd;
  onWalk?: (p: WalkPos) => void;
  onDrawn?: () => void;
  tour?: Tour | null;
  tourCtl?: TourCtl;
  onTour?: (p: TourPose, t: number) => void;
  // Phase 10d
  look: Look;
  lights: Light3[];
  plates: Plate3[];
  person: boolean;                                  // show the little person (walk and tour)
  furnitureWalls?: (level: number) => Rect[];       // furniture you cannot walk through
  // Phase 10e
  xray: boolean;                                    // building see-through, services stand out
  zoomCmd?: { n: number; value?: number; delta?: number };
  onZoom?: (zoom: number, above: boolean) => void;
};

export default function Viewer3D(props: Props) {
  const walk = props.mode === "walk";
  // Keep the canvas prop in sync. Otherwise a minimap or tour update restores
  // native pixel density on the very next render, defeating adaptive resolution.
  const [dpr, setDpr] = useState(1);
  const personState = useRef<PersonState>({ visible: false, x: 0, y: 0, z: 0, yaw: 0, speed: 0 });
  const walkLevel = useRef<number | null>(null);
  const setWalkLevel = useCallback((lv: number | null) => { walkLevel.current = lv; }, []);
  const moving = props.mode === "tour" && props.tourCtl?.playing || props.mode === "orbit" && props.spin;
  const b = props.scene.bounds;
  const airCenter = useMemo<[number, number, number]>(() => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2], [b]);
  return (
    <Canvas
      shadows={props.shadows ? "percentage" : false}
      dpr={dpr}
      frameloop={moving ? "always" : "demand"}
      camera={{ up: [0, 0, 1], fov: walk ? 72 : 45, near: 0.25, far: 4000, position: [0, -80, 60] }}
      onCreated={({ camera, gl }) => {
        camera.up.set(0, 0, 1);
        gl.shadowMap.autoUpdate = false;         // Phase 10e: shadows are redrawn only when the model changes
        gl.shadowMap.needsUpdate = true;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.02;
        props.onSoftware(softwareGPU(gl));
      }}
      gl={{ antialias: !props.light, preserveDrawingBuffer: false }}
      aria-label="3D model of the house"
    >
      {!props.light && <SkyLighting />}
      <Air look={props.look} center={airCenter} />
      <Lights light={props.light} scene={props.scene} shadows={props.shadows} inside={props.mode !== "orbit"} />
      <RoomLights lights={props.lights} on={props.mode !== "orbit"} level={walkLevel} />
      <Ground scene={props.scene} plot={props.ground.plot} road={props.ground.road} look={props.look} />
      <Trees trees={props.trees} shadows={props.shadows} look={props.look} />
      <Batches parts={props.parts} shadows={props.shadows} onDrawn={props.onDrawn} xray={props.xray} />
      <ShadowRefresh deps={[props.parts, props.shadows, props.look, props.xray]} />
      <AdaptiveSharpness light={props.light} inside={props.mode !== "orbit"} setDpr={setDpr} />
      {props.mode !== "orbit" && <Plates plates={props.plates} />}
      {!props.detailed && <Person state={personState} shadows={props.shadows} />}
      {!walk && <Labels labels={props.labels} h={Math.max(2.3, Math.min(4.2, Math.max(props.scene.bounds.max[0] - props.scene.bounds.min[0], props.scene.bounds.max[1] - props.scene.bounds.min[1]) / 15))} />}
      <CameraRig {...props} personState={personState} setWalkLevel={setWalkLevel} />
      <TextureWatch />
    </Canvas>
  );
}

// ------------------------------------------------------------------ instanced batches, one per material
function Batches({ parts, shadows, onDrawn, xray }: { parts: XPart[]; shadows: boolean; onDrawn?: () => void; xray: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, XPart[]>();
    for (const p of parts) {
      const k = `${p.kind === "tank" ? "tank" : p.mat}|${p.shape ?? (p.kind === "tank" ? "cyl" : "box")}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(p);
    }
    return [...m.entries()];
  }, [parts]);
  const done = useRef<unknown>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (done.current === parts) return;
    done.current = parts;
    invalidate();
    if (onDrawn) requestAnimationFrame(() => requestAnimationFrame(onDrawn));
  }, [parts, onDrawn, invalidate]);
  return <>{groups.map(([k, ps]) => {
    const [mat, shape] = k.split("|");
    return <Instances key={`${k}-${ps.length}`} mat={mat as MatKey} shape={shape as Shape} parts={ps} shadows={shadows} xray={xray} />;
  })}</>;
}

const cylinder = (() => { let g: THREE.CylinderGeometry | null = null; return () => {
  if (!g) { g = new THREE.CylinderGeometry(0.5, 0.5, 1, 28); g.rotateX(Math.PI / 2); } return g; }; })();
const unitBox = (() => { let g: THREE.BoxGeometry | null = null; return () => (g ??= new THREE.BoxGeometry(1, 1, 1)); })();
type Shape = "box" | "rbox" | "soft" | "cyl" | "sphere";
const shapes = new Map<Shape, THREE.BufferGeometry>();
function geometryOf(shape: Shape): THREE.BufferGeometry {
  let g = shapes.get(shape);
  if (!g) {
    g = shape === "rbox" ? new RoundedBoxGeometry(1, 1, 1, 3, 0.1)
      : shape === "soft" ? new RoundedBoxGeometry(1, 1, 1, 4, 0.3)
        : shape === "sphere" ? new THREE.SphereGeometry(0.5, 22, 16)
          : shape === "cyl" ? cylinder() : unitBox();
    shapes.set(shape, g);
  }
  return g;
}

/** Redraw once the wood photo has arrived. */
function TextureWatch() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => { const f = () => invalidate(); onTextureLoaded.add(f); return () => { onTextureLoaded.delete(f); }; }, [invalidate]);
  return null;
}

/** Phase 10e: shadows are drawn again only when the model or the light changes (not every frame). */
function ShadowRefresh({ deps }: { deps: unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  const frames = useRef(0);
  useEffect(() => { frames.current = 3; invalidate(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => { frames.current = 3; }; onTextureLoaded.add(f); return () => { onTextureLoaded.delete(f); }; }, []);
  useFrame(({ gl }) => { if (frames.current > 0) { frames.current--; gl.shadowMap.needsUpdate = true; } });
  return null;
}

/** Phase 10e: keep moving smooth — lower the sharpness a little on a slow computer, raise it again when it is fast. */
function softwareGPU(gl: THREE.WebGLRenderer) {
  const ctx = gl.getContext(), info = ctx.getExtension("WEBGL_debug_renderer_info");
  return !!info && /swiftshader|llvmpipe|software/i.test(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL));
}
function SkyLighting() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromEquirectangular(skyTexture());
    pm.dispose();
    Object.assign(scene, { environment: env.texture, environmentIntensity: 0.5 });
    scene.environmentRotation.set(Math.PI / 2, 0, 0);
    invalidate();
    return () => { Object.assign(scene, { environment: null }); env.dispose(); invalidate(); };
  }, [gl, scene, invalidate]);
  return null;
}

function AdaptiveSharpness({ light, inside, setDpr }: { light: boolean; inside: boolean; setDpr: (n: number) => void }) {
  const gl = useThree(s => s.gl);
  const { width, height } = useThree(s => s.size);
  const software = useMemo(() => softwareGPU(gl), [gl]);
  const budget = useMemo(() => resolutionBudget(width, height, window.devicePixelRatio || 1, light, software, inside),
    [width, height, light, software, inside]);
  const sample = useMemo(() => frameBudget(budget), [budget]);
  const current = useRef(1);
  useLayoutEffect(() => { current.current = budget.high; setDpr(budget.high); }, [budget, setDpr]);
  useFrame((_, dt) => {
    const next = sample(dt);
    if (Math.abs(current.current - next) > .001) { current.current = next; setDpr(next); }
  });
  return null;
}

function Instances({ mat, shape, parts, shadows, xray }: { mat: MatKey; shape: Shape; parts: XPart[]; shadows: boolean; xray: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const glass = mat === "glass";
  const flat = mat === "ceiling" || mat === "lamp";
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4(), c = new THREE.Color();
    parts.forEach((p, i) => {
      mesh.setMatrixAt(i, m.fromArray(partMatrix(p as never)));
      mesh.setColorAt(i, c.set(p.color ?? "#ffffff"));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [parts, invalidate]);
  if (!parts.length) return null;
  const geo = geometryOf(shape);
  const see = xray && isGhostable(mat);
  return (
    <instancedMesh ref={ref} args={[geo, see ? ghost(mat) : material(mat), parts.length]} castShadow={shadows && !glass && !flat && !see} receiveShadow={!glass && !see}
      renderOrder={glass ? 2 : 0} />
  );
}

// ------------------------------------------------------------------ light
function Lights({ scene, shadows, inside, light: economy }: { scene: Scene; shadows: boolean; inside: boolean; light: boolean }) {
  const { min, max } = scene.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  const r = Math.max(max[0] - min[0], max[1] - min[1], max[2]) * 0.85 + 14;
  const light = useRef<THREE.DirectionalLight>(null);
  const gl = useThree(s => s.gl);
  const mapSize = useMemo(() => softwareGPU(gl) ? 512 : 1536, [gl]);
  useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target.position.set(cx, cy, 0);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 1; Object.assign(cam, { far: r * 6 });
    cam.updateProjectionMatrix();
    l.shadow.radius = 4;
  }, [cx, cy, r]);
  return (
    <>
      <hemisphereLight args={["#d4e6f8", "#8c7c62", inside ? 1.4 : economy ? 1.15 : 0.62]} position={[0, 0, 1]} />
      <ambientLight intensity={inside ? 0.8 : economy ? 0.3 : 0.06} />
      {inside && <CameraLamp />}
      {/* afternoon sun from the south-west, a little warm, strong enough for crisp shadows */}
      <directionalLight ref={light} position={[cx - r * 0.9, cy - r * 1.3, r * 1.9]} intensity={inside ? 2.2 : 3.1} color="#ffeccc"
        castShadow={shadows} shadow-mapSize-width={mapSize} shadow-mapSize-height={mapSize} shadow-bias={-0.0004} shadow-normalBias={0.03} />
    </>
  );
}

/** Indoors the sun hardly reaches: a soft light that moves with you, like ceiling lights. */
function CameraLamp() {
  const ref = useRef<THREE.PointLight>(null);
  useFrame(({ camera }) => { ref.current?.position.set(camera.position.x, camera.position.y, camera.position.z + 2.5); });
  return <pointLight ref={ref} intensity={16} distance={0} decay={1.35} color="#fff3e0" />;
}

function shapeOf(pts: number[][]) {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

function Ground({ scene, plot, road, look }: { scene: Scene; plot: number[][]; road: number[][] | null; look: Look }) {
  const plotShape = useMemo(() => shapeOf(plot), [plot]);
  const roadShape = useMemo(() => (road ? shapeOf(road) : null), [road]);
  const { min, max } = scene.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  return (
    <>
      <mesh position={[cx, cy, -0.06]} receiveShadow material={material(look === "soft" ? "lawn" : "grass")}>
        <planeGeometry args={[900, 900]} />
      </mesh>
      <mesh position={[0, 0, 0.02]} receiveShadow material={material("paving")}>
        <shapeGeometry args={[plotShape]} />
      </mesh>
      {roadShape && (
        <mesh position={[0, 0, 0.0]} receiveShadow material={material("asphalt")}>
          <shapeGeometry args={[roadShape]} />
        </mesh>
      )}
    </>
  );
}

// ------------------------------------------------------------------ trees round the plot
function Trees({ trees, shadows, look }: { trees: Tree[]; shadows: boolean; look: Look }) {
  const trunk = useRef<THREE.InstancedMesh>(null);
  const crown = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    const t = new THREE.CylinderGeometry(0.35, 0.5, 1, 8); t.rotateX(Math.PI / 2);
    const c = new THREE.IcosahedronGeometry(1, 2);
    return { t, c };
  }, []);
  const mats = useMemo(() => ({
    t: new THREE.MeshStandardMaterial({ color: "#5b4332", roughness: 0.95 }),
    c: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85, flatShading: true }),
  }), []);
  useLayoutEffect(() => {
    const a = trunk.current, b = crown.current;
    if (!a || !b) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    const greens = AIR[look].trees;
    trees.forEach((t, i) => {
      const th = t.h * 0.45;
      a.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, th / 2), q, new THREE.Vector3(1, 1, th)));
      b.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, th + t.r * 0.75), q, new THREE.Vector3(t.r, t.r, t.r * 1.15)));
      b.setColorAt(i, c.set(greens[i % greens.length]));
    });
    a.instanceMatrix.needsUpdate = true; b.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }, [trees, look]);
  if (!trees.length) return null;
  return (
    <>
      <instancedMesh key={`t${trees.length}`} ref={trunk} args={[geo.t, mats.t, trees.length]} castShadow={shadows} frustumCulled={false} />
      <instancedMesh key={`c${trees.length}`} ref={crown} args={[geo.c, mats.c, trees.length]} castShadow={shadows} receiveShadow frustumCulled={false} />
    </>
  );
}

// ------------------------------------------------------------------ room labels (one floor / floors apart / tour)
function Labels({ labels, h }: { labels: Label3[]; h: number }) {
  return (
    <>
      {labels.map((l) => {
        const { tex, aspect } = labelTexture(l.text, l.sub);
        return (
          <sprite key={`${l.id}-${l.text}`} position={[l.pos[0], l.pos[1], l.pos[2] + 3.2]} scale={[h * aspect, h, 1]} renderOrder={5}>
            <spriteMaterial map={tex} depthTest={false} transparent />
          </sprite>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------ camera: orbit with easing, flights, spin, walking, tour
// Each scene owns its collision data. Do not build navigation grids until a
// floor is actually visited, and cache failed grid construction as well.
function byFloor<T>(build: (level: number) => T) {
  const entries = new Map<number, T>();
  return (level: number) => {
    if (!entries.has(level)) entries.set(level, build(level));
    return entries.get(level)!;
  };
}

function CameraRig({ scene, plan, light, cutLevel, detailed, furnished, onCedar, doors, items, onHint, parts, lights, shadows, mode, dir, turn, spin, show, level, camKey, walkCmd, onWalk, tour, tourCtl, onTour,
  person, furnitureWalls, personState, setWalkLevel, zoomCmd, onZoom }: Props & { personState: React.RefObject<PersonState>; setWalkLevel: (level: number | null) => void }) {
  const { camera, gl, invalidate, scene: threeScene, size } = useThree();
  const cedar = useRef<Cedar | null>(null);
  useLayoutEffect(() => {
    if (!detailed) return;
    const assets = mountCedar({ light, host: threeScene, scene, plan, items, doors, lights, notify: onHint, invalidate, gl });
    cedar.current = assets;
    onCedar(assets);
    return () => {
      cedar.current = null;
      onCedar(null);
      assets.dispose();
    };
  }, [onCedar, light, detailed, threeScene, scene, plan, items, doors, lights, onHint, invalidate, gl]);
  useLayoutEffect(() => {
    const visible = new Set<number>();
    for (const p of parts) {
      if (p.kind !== "slab" || p.level === scene.roofLevel) visible.add(p.level);
    }
    cedar.current?.display(visible, mode === "orbit" ? zShift(scene, show) : () => 0,
      furnished, shadows, mode !== "orbit" && parts.some(p => p.kind === "ceiling"), cutLevel);
  }, [cedar, light, detailed, mode, scene, show, parts, furnished, shadows, cutLevel]);
  useEffect(() => { cedar.current?.reset(); }, [cedar, mode, camKey, walkCmd, furnished]);
  const aspect = size.width / Math.max(size.height, 1);
  const controls = useMemo(() => {
    const c = new OrbitControls(camera);
    c.enableDamping = true;
    c.dampingFactor = 0.09;
    c.screenSpacePanning = true;
    c.maxPolarAngle = Math.PI * 0.495;
    c.minDistance = 4;
    c.maxDistance = 900;
    c.zoomSpeed = 0.9;
    c.rotateSpeed = 0.7;
    c.autoRotateSpeed = 1.2;
    c.zoomToCursor = true;            // Phase 10e: scroll zooms toward the mouse
    return c;
  }, [camera]);
  useLayoutEffect(() => {
    controls.connect(gl.domElement);
    return () => controls.dispose();
  }, [controls, gl]);
  // Phase 10e fix: keep the camera near the building. Zooming out stops at a few building sizes,
  // and zooming toward the sky cannot drag the centre of the view far away from the house.
  useEffect(() => {
    const { min, max } = scene.bounds;
    const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 30);
    Object.assign(controls, { maxDistance: Math.max(160, size * 4.5) });
  }, [controls, scene]);
  useEffect(() => {
    const { min, max } = scene.bounds;
    const m = 25;
    const on = () => {
      const t = controls.target;
      const x = Math.min(Math.max(t.x, min[0] - m), max[0] + m), y = Math.min(Math.max(t.y, min[1] - m), max[1] + m), z = Math.min(Math.max(t.z, -2), max[2] + 10);
      if (x !== t.x || y !== t.y || z !== t.z) {
        const dx = x - t.x, dy = y - t.y, dz = z - t.z;
        t.set(x, y, z);
        controls.object.position.add(new THREE.Vector3(dx, dy, dz));
      }
      invalidate();
    };
    controls.addEventListener("change", on);
    return () => { controls.removeEventListener("change", on); };
  }, [controls, invalidate, scene.bounds]);
  useEffect(() => { Object.assign(controls, { autoRotate: spin && mode === "orbit" }); invalidate(); }, [spin, mode, controls, invalidate]);

  const flight = useRef<{ t: number; from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null>(null);
  const me = useRef<Walker>(newWalker(scene));
  const keys = useRef<WalkKeys>({ fwd: false, back: false, left: false, right: false, turnL: false, turnR: false, run: false });
  const reported = useRef<{ at: number; pos: WalkPos } | null>(null);
  const autoPath = useRef<{ pts: [number, number][]; level: number; stuck: number; last: [number, number] } | null>(null);
  const lastKey = useRef(-1);
  // Animated leaves replace the original fixed open-door collision rectangles.
  const collisionScene = useMemo(() => detailed ? { ...scene, parts: scene.parts.filter(p => p.kind !== "door") } : scene, [scene, detailed]);
  const wallsAt = useMemo(() => byFloor(lv => blockers(collisionScene, lv)), [collisionScene]);
  const cam = camera as THREE.PerspectiveCamera;
  const tourT = useRef(0);
  const tourRep = useRef({ at: -1, seg: -1 });

  // orbit: fly smoothly to the chosen side; walkthrough: start at the main door (or keep walking)
  useEffect(() => {
    if (mode === "walk") {
      reported.current = null;
      const lv = level ?? scene.start.level;
      if (camKey !== lastKey.current || me.current.level !== lv) {
        const fresh = camKey !== lastKey.current && lv === scene.start.level ? newWalker(scene, lv)
          : changeFloor(scene, plan, me.current, lv) ?? newWalker(scene, lv);
        me.current = fresh;
      }
      lastKey.current = camKey;
      Object.assign(controls, { enabled: false });
      Object.assign(cam, { fov: 72 });
      flight.current = null;
    } else if (mode === "tour") {
      lastKey.current = camKey;
      Object.assign(controls, { enabled: false });
      Object.assign(cam, { fov: 68 });
      flight.current = null;
    } else {
      Object.assign(controls, { enabled: true });
      Object.assign(cam, { fov: 45 });
      const target = viewCamera(dir, scene, show, turn);
      // Keep the envelope in frame even in the tall, narrow split pane.
      if (dir === "corner" && show.level !== null && !show.below) {
        const [x,y,z] = target.target;
        const span = Math.max(scene.bounds.max[0]-scene.bounds.min[0], scene.bounds.max[1]-scene.bounds.min[1]);
        target.position = [x + (target.position[0]-x)*.63, y + (target.position[1]-y)*.63, z + span*1.56];
      }
      const fit = Math.max(1, (dir === "corner" ? 1.2 : 1.09) / Math.max(.16, aspect));
      target.position = target.position.map((x,i) => target.target[i] + (x-target.target[i])*fit) as [number,number,number];
      Object.assign(controls, { maxDistance: Math.max(controls.maxDistance, 2 * Math.hypot(...target.position.map((x,i)=>x-target.target[i]))) });
      Object.assign(cam, { far: Math.max(4000, controls.maxDistance*2) });
      const first = lastKey.current === -1;
      lastKey.current = camKey;
      if (first) {
        camera.position.set(...target.position);
        controls.target.set(...target.target);
        controls.update();
      } else {
        flight.current = { t: 0, from: camera.position.clone(), to: new THREE.Vector3(...target.position),
          fromT: controls.target.clone(), toT: new THREE.Vector3(...target.target) };
      }
    }
    cam.updateProjectionMatrix();
    invalidate();
  }, [camKey, mode, level, scene, plan, camera, cam, controls, invalidate, aspect]); // eslint-disable-line react-hooks/exhaustive-deps

  // the tour: start from the beginning when it starts, jump when asked
  useEffect(() => { if (mode === "tour") { tourT.current = 0; tourRep.current = { at: -1, seg: -1 }; } }, [mode, tour]);
  useEffect(() => {
    if (tourCtl?.seek) { tourT.current = tourCtl.seek.t; tourRep.current.seg = -1; invalidate(); }
  }, [tourCtl?.seek, invalidate]);

  // up / down the stairs, jump from the minimap or the room list
  useEffect(() => {
    if (!walkCmd || mode !== "walk") return;
    autoPath.current = null;
    reported.current = null;
    invalidate();
    const w = me.current;
    const lvls = scene.storeys.map((s) => s.level);
    if (walkCmd.kind === "up" || walkCmd.kind === "down") {
      const i = lvls.indexOf(w.level) + (walkCmd.kind === "up" ? 1 : -1);
      if (i >= 0 && i < lvls.length) me.current = changeFloor(scene, plan, w, lvls[i]) ?? w;
    } else if (walkCmd.kind === "teleport" && walkCmd.x !== undefined && walkCmd.y !== undefined) {
      const lv = walkCmd.level ?? w.level;
      const base = scene.storeys.find((s) => s.level === lv)?.base ?? 0;
      const yaw = walkCmd.yaw ?? w.yaw;
      me.current = { ...w, x: walkCmd.x, y: walkCmd.y, level: lv, z: base + WALK.eye, vx: 0, vy: 0, yaw, tYaw: yaw,
        pitch: walkCmd.yaw !== undefined ? -0.08 : w.pitch, tPitch: walkCmd.yaw !== undefined ? -0.08 : w.tPitch };
    } else if (walkCmd.kind === "reset") {
      me.current = newWalker(scene);
    }
  }, [walkCmd, mode, scene, plan, invalidate]);

  // keys and drag-to-look while walking
  useEffect(() => {
    if (mode !== "walk") return;
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      const k = keyOf(e.code);
      if (!k) return;
      keys.current[k] = true; invalidate();
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { const k = keyOf(e.code); if (k) { keys.current[k] = false; invalidate(); } };
    let drag: { x: number; y: number } | null = null;
    const el = gl.domElement;
    const pd = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
    const pm = (e: PointerEvent) => {
      if (!drag) return;
      const w = me.current;
      w.tYaw -= (e.clientX - drag.x) * 0.0042;
      w.tPitch = Math.max(-1.1, Math.min(1.1, w.tPitch - (e.clientY - drag.y) * 0.0035));
      drag = { x: e.clientX, y: e.clientY }; invalidate();
    };
    const pu = () => { drag = null; };
    const blur = () => { keys.current = { fwd: false, back: false, left: false, right: false, turnL: false, turnR: false, run: false }; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    el.addEventListener("pointerdown", pd);
    el.addEventListener("pointermove", pm);
    el.addEventListener("pointerup", pu);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      el.removeEventListener("pointerdown", pd);
      el.removeEventListener("pointermove", pm);
      el.removeEventListener("pointerup", pu);
      blur();
    };
  }, [mode, gl, invalidate]);

  // Phase 10d: the camera behind the little person eases after them (no jerks), and snaps on a jump
  const chase = useRef<{ pos: THREE.Vector3; look: THREE.Vector3; on: boolean; last: [number, number] | null }>(
    { pos: new THREE.Vector3(), look: new THREE.Vector3(), on: false, last: null });
  const follow = (px: number, py: number, floorZ: number, yaw: number, pitch: number, lv: number, speed: number, dt: number, pose?: Pose) => {
    const drop = (pose?.lie ?? 0)*2.8 + (pose?.sit ?? 0)*1.35;
    const st = scene.storeys.find((x) => x.level === lv);
    const ch = followCamera(px, py, floorZ, yaw, pitch, wallsAt(lv), st ? st.wallTop : floorZ + 10, zoomNow.current);
    if (ch.above !== aboveRef.current || Math.abs(zoomNow.current - zoomSent.current) > 0.02) {
      aboveRef.current = ch.above; zoomSent.current = zoomNow.current;
      onZoom?.(zoomNow.current, ch.above);
    }
    const ps = personState.current;
    Object.assign(ps, { visible: !ch.first, x: px, y: py, z: floorZ, yaw, speed,
      sit: pose?.sit ?? 0, lie: pose?.lie ?? 0, height: pose?.height ?? 0, reach: pose?.reach ?? 0 });
    cedar.current?.animate(ps, dt);
    const c = chase.current;
    const to = new THREE.Vector3(...ch.pos), lk = new THREE.Vector3(...ch.look);
    lk.z -= drop;
    if (ch.first) to.z -= drop;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 7);
    if (!c.on || (c.pos.distanceTo(to) > 14 && !zooming.current) || ch.first) { c.pos.copy(to); c.look.copy(lk); }
    else { c.pos.lerp(to, k); c.look.lerp(lk, Math.min(1, k * 1.5)); }
    if (mode === "walk" && (c.pos.distanceToSquared(to) > .00005 || c.look.distanceToSquared(lk) > .00005)) invalidate();
    c.on = true;
    camera.position.copy(c.pos);
    camera.lookAt(c.look);
  };
  const noPerson = () => {
    if (personState.current.visible) {
      Object.assign(personState.current, { visible: false });
      cedar.current?.animate(personState.current, 0);
    }
    chase.current.on = false;
  };

  // ---- Phase 10e: zoom (wheel, + / − keys, buttons) for the walk and the tour, double-click to walk there
  const zoomWant = useRef<number>(ZOOM.behind);
  const zoomNow = useRef<number>(ZOOM.behind);
  const zoomSent = useRef<number>(-1);
  const aboveRef = useRef(false);
  const zooming = useRef(false);
  const marker = useRef<THREE.Mesh | null>(null);
  const gridAt = useMemo(() => byFloor(lv => walkGrid(scene, plan, lv, furnitureWalls?.(lv) ?? [])),
    [scene, plan, furnitureWalls]);
  useEffect(() => {
    if (!zoomCmd) return;
    if (mode === "orbit") {
      // dolly toward / away from the point you look at
      const k = zoomCmd.delta !== undefined ? (zoomCmd.delta > 0 ? 1.45 : 0.68) : 1;
      const to = controls.target.clone().add(camera.position.clone().sub(controls.target).multiplyScalar(k));
      flight.current = { t: 0, from: camera.position.clone(), to, fromT: controls.target.clone(), toT: controls.target.clone() };
    } else {
      zoomWant.current = Math.max(0, Math.min(1, zoomCmd.value ?? zoomWant.current + (zoomCmd.delta ?? 0)));
    }
    invalidate();
  }, [zoomCmd]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode === "orbit") return;
    const el = gl.domElement;
    const wheel = (e: WheelEvent) => { e.preventDefault(); invalidate(); zoomWant.current = Math.max(0, Math.min(1, zoomWant.current + Math.sign(e.deltaY) * Math.min(0.09, Math.abs(e.deltaY) * 0.0011))); };
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      invalidate();
      if (e.code === "Equal" || e.code === "NumpadAdd") zoomWant.current = Math.max(0, zoomWant.current - ZOOM.step);
      if (e.code === "Minus" || e.code === "NumpadSubtract") zoomWant.current = Math.min(1, zoomWant.current + ZOOM.step);
    };
    const dbl = (e: MouseEvent) => {
      if (mode !== "walk") return;
      const r = el.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const w = me.current;
      const base = scene.storeys.find((s) => s.level === w.level)?.base ?? 0;
      const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -base), new THREE.Vector3());
      if (!hit) return;
      const g = gridAt(w.level);
      const path = g ? walkTo(g, [w.x, w.y], [hit.x, hit.y]) : null;
      if (!path || path.length < 2) return;
      invalidate();
      autoPath.current = { pts: path.slice(1), level: w.level, stuck: 0, last: [w.x, w.y] };
      if (marker.current) { marker.current.position.set(path[path.length - 1][0], path[path.length - 1][1], base + 0.06); marker.current.visible = true; }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("dblclick", dbl);
    window.addEventListener("keydown", key);
    return () => { el.removeEventListener("wheel", wheel); el.removeEventListener("dblclick", dbl); window.removeEventListener("keydown", key); };
  }, [mode, gl, camera, scene, gridAt, invalidate]);
  // orbit: double-click a spot to fly there
  useEffect(() => {
    if (mode !== "orbit") return;
    const el = gl.domElement;
    const dbl = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(threeScene.children, true).find((h) => (h.object as THREE.Mesh).isMesh && h.distance > 0.5);
      if (!hit) return;
      const to = hit.point.clone().add(camera.position.clone().sub(hit.point).multiplyScalar(0.55));
      flight.current = { t: 0, from: camera.position.clone(), to, fromT: controls.target.clone(), toT: hit.point.clone() };
      invalidate();
    };
    el.addEventListener("dblclick", dbl);
    return () => el.removeEventListener("dblclick", dbl);
  }, [mode, gl, camera, controls, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((state, dt) => {
    if (mode !== "orbit") {
      if (dt > .12) dt = .12;
      const d = zoomWant.current - zoomNow.current;
      zooming.current = person && Math.abs(d) > 1e-3;
      zoomNow.current += d * (1 - Math.exp(-Math.min(dt, 0.1) * 6));
      if (!person) zoomNow.current = 0;
    }
    if (mode === "tour" && tour) {
      const c = tourCtl;
      if (c?.playing) tourT.current = Math.min(tour.total, tourT.current + Math.min(dt, 0.1) * (c.speed || 1));
      const p = sampleTour(tour, tourT.current);
      setWalkLevel(p.level);
      const st = p.level !== null ? scene.storeys.find((x) => x.level === p.level) : undefined;
      if (person && st && p.show.mode === "inside" && Math.abs(p.pos[2] - (st.base + EYE_FT)) < 1.2) {
        // the little person walks the tour; the camera follows them
        const last = chase.current.last;
        const speed = last && dt > 0 ? Math.hypot(p.pos[0] - last[0], p.pos[1] - last[1]) / Math.max(dt, 1e-3) : 0;
        const yaw = Math.atan2(p.look[1] - p.pos[1], p.look[0] - p.pos[0]);
        const pitch = Math.atan2(p.look[2] - p.pos[2], Math.hypot(p.look[0] - p.pos[0], p.look[1] - p.pos[1]) || 1);
        follow(p.pos[0], p.pos[1], st.base, yaw, pitch * 0.5, st.level, Math.min(speed, 8), dt);
        chase.current.last = [p.pos[0], p.pos[1]];
      } else {
        noPerson();
        chase.current.last = null;
        camera.position.set(...p.pos);
        camera.lookAt(...p.look);
      }
      const r = tourRep.current;
      if (onTour && (p.seg !== r.seg || state.clock.elapsedTime - r.at > 0.2 || p.done)) {
        tourRep.current = { at: state.clock.elapsedTime, seg: p.seg };
        onTour(p, tourT.current);
      }
      return;
    }
    if (mode === "walk") {
      const w = me.current;
      const base = scene.storeys.find((s) => s.level === w.level)?.base ?? 0;
      // furniture blocks the way too (unless you are standing in it after a jump)
      const fw = furnitureWalls?.(w.level) ?? [];
      const inside = fw.some((r) => w.x > r[0] - 0.7 && w.x < r[2] + 0.7 && w.y > r[1] - 0.7 && w.y < r[3] + 0.7);
      let k = keys.current;
      const ap = autoPath.current;
      if (ap && (Object.values(k).some(Boolean) || ap.level !== w.level)) autoPath.current = null;          // a key takes over
      else if (ap) {
        let [tx, ty] = ap.pts[0];
        if (Math.hypot(tx - w.x, ty - w.y) < 0.6) { ap.pts.shift(); if (!ap.pts.length) { autoPath.current = null; } else [tx, ty] = ap.pts[0]; }
        if (autoPath.current) {
          let want = Math.atan2(ty - w.y, tx - w.x);
          while (want - w.tYaw > Math.PI) want -= 2 * Math.PI;
          while (want - w.tYaw < -Math.PI) want += 2 * Math.PI;
          w.tYaw = want;
          // walk once facing the right way (turn on the spot first)
          k = { fwd: Math.abs(want - w.yaw) < 0.9, back: false, left: false, right: false, turnL: false, turnR: false, run: Math.hypot(tx - w.x, ty - w.y) > 12 };
          ap.stuck = Math.hypot(w.x - ap.last[0], w.y - ap.last[1]) < 0.01 && k.fwd ? ap.stuck + dt : 0;
          ap.last = [w.x, w.y];
          if (ap.stuck > 0.8) autoPath.current = null;
        }
      }
      if (!autoPath.current && marker.current) marker.current.visible = false;
      const travel = !!(k.fwd || k.back || k.left || k.right);
      const movingParts = cedar.current?.dynamicBlockers(w.level) ?? [];
      if (cedar.current?.posed && travel) cedar.current.use();
      const obstacles = [...wallsAt(w.level), ...movingParts, ...(inside ? [] : fw)];
      me.current = cedar.current?.posed ? { ...w, vx: 0, vy: 0 } : walkFrame(w, k, dt, obstacles, base);
      const n: Walker & Pose = cedar.current?.update(me.current, dt, travel) ?? me.current;
      if (k.fwd || k.back || k.left || k.right || k.turnL || k.turnR || autoPath.current || zooming.current ||
          Math.hypot(n.vx,n.vy) > .005 || Math.abs(n.tYaw - me.current.yaw) > .0001 ||
          Math.abs(n.tPitch-n.pitch) > .0001 || cedar.current?.busy) invalidate();
      setWalkLevel(n.level);
      if (person) {
        follow(n.x, n.y, base, n.yaw, n.pitch, n.level, Math.hypot(n.vx, n.vy), dt, n);
      } else {
        noPerson();
        const eye = n.z - (n.sit ?? 0)*1.35 - (n.lie ?? 0)*2.8;
        camera.position.set(n.x, n.y, eye);
        camera.lookAt(n.x + Math.cos(n.yaw) * Math.cos(n.pitch), n.y + Math.sin(n.yaw) * Math.cos(n.pitch), eye + Math.sin(n.pitch));
      }
      const prev = reported.current;
      if (onWalk && (!prev || prev.pos.level !== n.level ||
        (state.clock.elapsedTime - prev.at > .1 && (Math.abs(prev.pos.x-n.x) + Math.abs(prev.pos.y-n.y) +
          Math.abs(prev.pos.yaw-n.yaw) > .001)))) {
        const pos = { x: n.x, y: n.y, yaw: n.yaw, level: n.level };
        reported.current = { at: state.clock.elapsedTime, pos };
        onWalk(pos);
      }
      return;
    }
    noPerson();
    setWalkLevel(null);
    const f = flight.current;
    if (f) {
      f.t = Math.min(1, f.t + dt / 0.9);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;        // ease in-out
      camera.position.lerpVectors(f.from, f.to, e);
      controls.target.lerpVectors(f.fromT, f.toT, e);
      if (f.t >= 1) flight.current = null;
      invalidate();
    }
    if (controls.update()) invalidate();
  });
  return (
    <mesh ref={marker} visible={false} renderOrder={3}>
      <ringGeometry args={[0.6, 0.95, 32]} />
      <meshBasicMaterial color="#e8692c" transparent opacity={0.85} depthTest={false} />
    </mesh>
  );
}
