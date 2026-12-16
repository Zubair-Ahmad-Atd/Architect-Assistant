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
// The frame loop runs only when something moves (orbit easing, a flight, a spin, walking, the tour).

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { type Scene } from "@/lib/phase10/scene3d";
import { partMatrix, keyOf } from "@/lib/phase10/view3d";
import {
  changeFloor, newWalker, WALK, walkFrame, type Label3, type MatKey, type Walker, type WalkKeys, type XPart,
} from "@/lib/phase10b/scene3dx";
import { blockers } from "@/lib/phase10/scene3d";
import type { Plan3 } from "@/lib/phase10/scene3d";
import { sampleTour, type Tour, type TourPose } from "@/lib/phase10c/tour";
import { viewCamera, type Dir, type Show, type Tree } from "@/lib/phase10c/views";
import { labelTexture, material, skyTexture } from "./materials";

export type WalkCmd = { n: number; kind: "up" | "down" | "teleport" | "reset"; x?: number; y?: number; level?: number; yaw?: number };
export type Mode = "orbit" | "walk" | "tour";
export type TourCtl = { playing: boolean; speed: number; seek?: { n: number; t: number } };
export type WalkPos = { x: number; y: number; yaw: number; level: number };

type Props = {
  scene: Scene;
  plan: Plan3;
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
};

export default function Viewer3D(props: Props) {
  const walk = props.mode === "walk";
  const moving = props.mode !== "orbit" || props.spin;
  return (
    <Canvas
      shadows={props.shadows}
      dpr={[1, 1.75]}
      frameloop={moving ? "always" : "demand"}
      camera={{ fov: walk ? 72 : 45, near: 0.25, far: 4000, position: [0, -80, 60] }}
      onCreated={({ camera, gl, scene }) => {
        camera.up.set(0, 0, 1);
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.02;
        const sky = skyTexture();
        scene.background = sky;
        scene.backgroundRotation.set(Math.PI / 2, 0, 0);
        const pm = new THREE.PMREMGenerator(gl);
        scene.environment = pm.fromEquirectangular(sky).texture;
        scene.environmentRotation.set(Math.PI / 2, 0, 0);
        scene.environmentIntensity = 0.5;
        pm.dispose();
      }}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      aria-label="3D model of the house"
    >
      <Lights scene={props.scene} shadows={props.shadows} inside={props.mode !== "orbit"} />
      <Ground scene={props.scene} plot={props.ground.plot} road={props.ground.road} />
      <Trees trees={props.trees} shadows={props.shadows} />
      <Batches parts={props.parts} shadows={props.shadows} onDrawn={props.onDrawn} />
      {!walk && <Labels labels={props.labels} h={Math.max(2.3, Math.min(4.2, Math.max(props.scene.bounds.max[0] - props.scene.bounds.min[0], props.scene.bounds.max[1] - props.scene.bounds.min[1]) / 15))} />}
      <CameraRig {...props} />
    </Canvas>
  );
}

// ------------------------------------------------------------------ instanced batches, one per material
function Batches({ parts, shadows, onDrawn }: { parts: XPart[]; shadows: boolean; onDrawn?: () => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, XPart[]>();
    for (const p of parts) {
      const k = p.kind === "tank" ? "tank" : p.mat;
      m.set(k, [...(m.get(k) ?? []), p]);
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
  return <>{groups.map(([k, ps]) => <Instances key={`${k}-${ps.length}`} mat={k as MatKey} parts={ps} shadows={shadows} />)}</>;
}

const cylinder = (() => { let g: THREE.CylinderGeometry | null = null; return () => {
  if (!g) { g = new THREE.CylinderGeometry(0.5, 0.5, 1, 28); g.rotateX(Math.PI / 2); } return g; }; })();
const unitBox = (() => { let g: THREE.BoxGeometry | null = null; return () => (g ??= new THREE.BoxGeometry(1, 1, 1)); })();

function Instances({ mat, parts, shadows }: { mat: MatKey; parts: XPart[]; shadows: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const glass = mat === "glass";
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
  const geo = mat === "tank" ? cylinder() : unitBox();
  return (
    <instancedMesh ref={ref} args={[geo, material(mat), parts.length]} castShadow={shadows && !glass} receiveShadow={!glass}
      frustumCulled={false} renderOrder={glass ? 2 : 0} />
  );
}

// ------------------------------------------------------------------ light
function Lights({ scene, shadows, inside }: { scene: Scene; shadows: boolean; inside: boolean }) {
  const { min, max } = scene.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  const r = Math.max(max[0] - min[0], max[1] - min[1], max[2]) * 0.85 + 14;
  const light = useRef<THREE.DirectionalLight>(null);
  useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target.position.set(cx, cy, 0);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 1; cam.far = r * 6;
    cam.updateProjectionMatrix();
    l.shadow.radius = 4;
  }, [cx, cy, r]);
  return (
    <>
      <hemisphereLight args={["#d4e6f8", "#8c7c62", inside ? 1.4 : 0.62]} position={[0, 0, 1]} />
      <ambientLight intensity={inside ? 0.8 : 0.06} />
      {inside && <CameraLamp />}
      {/* afternoon sun from the south-west, a little warm, strong enough for crisp shadows */}
      <directionalLight ref={light} position={[cx - r * 0.9, cy - r * 1.3, r * 1.9]} intensity={inside ? 2.2 : 3.1} color="#ffeccc"
        castShadow={shadows} shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-bias={-0.0004} shadow-normalBias={0.03} />
    </>
  );
}

/** Indoors the sun hardly reaches: a soft light that moves with you, like ceiling lights. */
function CameraLamp() {
  const ref = useRef<THREE.PointLight>(null);
  useFrame(({ camera }) => { ref.current?.position.set(camera.position.x, camera.position.y, camera.position.z + 2.5); });
  return <pointLight ref={ref} intensity={55} distance={0} decay={1.35} color="#fff3e0" />;
}

function shapeOf(pts: number[][]) {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

function Ground({ scene, plot, road }: { scene: Scene; plot: number[][]; road: number[][] | null }) {
  const plotShape = useMemo(() => shapeOf(plot), [plot]);
  const roadShape = useMemo(() => (road ? shapeOf(road) : null), [road]);
  const { min, max } = scene.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  return (
    <>
      <mesh position={[cx, cy, -0.06]} receiveShadow material={material("grass")}>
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
function Trees({ trees, shadows }: { trees: Tree[]; shadows: boolean }) {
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
    const greens = ["#3f7a34", "#4b8a3a", "#356b2e", "#5a9440"];
    trees.forEach((t, i) => {
      const th = t.h * 0.45;
      a.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, th / 2), q, new THREE.Vector3(1, 1, th)));
      b.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, th + t.r * 0.75), q, new THREE.Vector3(t.r, t.r, t.r * 1.15)));
      b.setColorAt(i, c.set(greens[i % greens.length]));
    });
    a.instanceMatrix.needsUpdate = true; b.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }, [trees]);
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
function CameraRig({ scene, plan, mode, dir, turn, spin, show, level, camKey, walkCmd, onWalk, tour, tourCtl, onTour }: Props) {
  const { camera, gl, invalidate } = useThree();
  const controls = useMemo(() => {
    camera.up.set(0, 0, 1);
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.09;
    c.screenSpacePanning = true;
    c.maxPolarAngle = Math.PI * 0.495;
    c.minDistance = 4;
    c.maxDistance = 900;
    c.zoomSpeed = 0.9;
    c.rotateSpeed = 0.7;
    c.autoRotateSpeed = 1.2;
    return c;
  }, [camera, gl]);
  useEffect(() => {
    const on = () => invalidate();
    controls.addEventListener("change", on);
    return () => { controls.removeEventListener("change", on); controls.dispose(); };
  }, [controls, invalidate]);
  useEffect(() => { controls.autoRotate = spin && mode === "orbit"; invalidate(); }, [spin, mode, controls, invalidate]);

  const flight = useRef<{ t: number; from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null>(null);
  const me = useRef<Walker>(newWalker(scene));
  const keys = useRef<WalkKeys>({ fwd: false, back: false, left: false, right: false, turnL: false, turnR: false, run: false });
  const lastKey = useRef(-1);
  const walls = useMemo(() => new Map<number, ReturnType<typeof blockers>>(), [scene]);
  const wallsAt = (lv: number) => { let w = walls.get(lv); if (!w) { w = blockers(scene, lv); walls.set(lv, w); } return w; };
  const cam = camera as THREE.PerspectiveCamera;
  const tourT = useRef(0);
  const tourRep = useRef({ at: -1, seg: -1 });
  const ctl = useRef(tourCtl);
  ctl.current = tourCtl;

  // orbit: fly smoothly to the chosen side; walkthrough: start at the main door (or keep walking)
  useEffect(() => {
    if (mode === "walk") {
      const lv = level ?? scene.start.level;
      if (camKey !== lastKey.current || me.current.level !== lv) {
        const fresh = camKey !== lastKey.current && lv === scene.start.level ? newWalker(scene, lv)
          : changeFloor(scene, plan, me.current, lv) ?? newWalker(scene, lv);
        me.current = fresh;
      }
      lastKey.current = camKey;
      controls.enabled = false;
      cam.fov = 72;
      flight.current = null;
    } else if (mode === "tour") {
      lastKey.current = camKey;
      controls.enabled = false;
      cam.fov = 68;
      flight.current = null;
    } else {
      controls.enabled = true;
      cam.fov = 45;
      const target = viewCamera(dir, scene, show, turn);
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
  }, [camKey, mode, level, scene, plan, camera, cam, controls, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps

  // the tour: start from the beginning when it starts, jump when asked
  useEffect(() => { if (mode === "tour") { tourT.current = 0; tourRep.current = { at: -1, seg: -1 }; } }, [mode, tour]);
  useEffect(() => {
    if (tourCtl?.seek) { tourT.current = tourCtl.seek.t; tourRep.current.seg = -1; invalidate(); }
  }, [tourCtl?.seek, invalidate]);

  // up / down the stairs, jump from the minimap or the room list
  useEffect(() => {
    if (!walkCmd || mode !== "walk") return;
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
  }, [walkCmd, mode, scene, plan]);

  // keys and drag-to-look while walking
  useEffect(() => {
    if (mode !== "walk") return;
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      const k = keyOf(e.code);
      if (!k) return;
      keys.current[k] = true;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { const k = keyOf(e.code); if (k) keys.current[k] = false; };
    let drag: { x: number; y: number } | null = null;
    const el = gl.domElement;
    const pd = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
    const pm = (e: PointerEvent) => {
      if (!drag) return;
      const w = me.current;
      w.tYaw -= (e.clientX - drag.x) * 0.0042;
      w.tPitch = Math.max(-1.1, Math.min(1.1, w.tPitch - (e.clientY - drag.y) * 0.0035));
      drag = { x: e.clientX, y: e.clientY };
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
  }, [mode, gl]);

  const reported = useRef(0);
  useFrame((state, dt) => {
    if (mode === "tour" && tour) {
      const c = ctl.current;
      if (c?.playing) tourT.current = Math.min(tour.total, tourT.current + Math.min(dt, 0.1) * (c.speed || 1));
      const p = sampleTour(tour, tourT.current);
      camera.position.set(...p.pos);
      camera.lookAt(...p.look);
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
      me.current = walkFrame(w, keys.current, dt, wallsAt(w.level), base);
      const n = me.current;
      camera.position.set(n.x, n.y, n.z);
      camera.lookAt(n.x + Math.cos(n.yaw) * Math.cos(n.pitch), n.y + Math.sin(n.yaw) * Math.cos(n.pitch), n.z + Math.sin(n.pitch));
      if (onWalk && state.clock.elapsedTime - reported.current > 0.1) {
        reported.current = state.clock.elapsedTime;
        onWalk({ x: n.x, y: n.y, yaw: n.yaw, level: n.level });
      }
      return;
    }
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
  return null;
}
