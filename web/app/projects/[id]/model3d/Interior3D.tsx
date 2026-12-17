"use client";
// Phase 10d: the parts of the 3D view that move or that are not batches:
//   - Person: the little person who walks in front of the camera (walkthrough and guided tour)
//   - RoomLights: the three ceiling lights nearest to you are switched on as you walk
//   - Plates: room name plates over the doors
//   - Air: the pale sky and haze of the Soft look

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { Light3, Plate3 } from "@/lib/phase10d/interior";
import { nearestLights, stride } from "@/lib/phase10d/interior";
import { AIR, type Look } from "@/lib/phase10d/look";
import { material, skyTexture } from "./materials";

// ------------------------------------------------------------------ the person
export type PersonState = { visible: boolean; x: number; y: number; z: number; yaw: number; speed: number };

const ball = (() => { let g: THREE.SphereGeometry | null = null; return () => (g ??= new THREE.SphereGeometry(0.5, 20, 14)); })();
const cap = (() => { let g: THREE.CapsuleGeometry | null = null; return () => {
  if (!g) { g = new THREE.CapsuleGeometry(0.5, 1, 6, 14); g.rotateX(Math.PI / 2); } return g; }; })();

function tinted(key: "skin" | "cloth" | "hair", color: string) {
  const m = (material(key) as THREE.MeshStandardMaterial).clone();
  m.color.set(color);
  return m;
}

/** A simple, friendly figure 5.6 ft tall, facing +x. Its pose is set every frame from `state`. */
export function Person({ state, shadows }: { state: React.RefObject<PersonState>; shadows: boolean }) {
  const root = useRef<THREE.Group>(null);
  const legs = useRef<THREE.Group[]>([]);
  const arms = useRef<THREE.Group[]>([]);
  const phase = useRef(0);
  const mats = useMemo(() => ({
    shirt: tinted("cloth", "#2e6658"), trousers: tinted("cloth", "#33424b"), skin: tinted("skin", "#b07a58"),
    hair: tinted("hair", "#2f2925"), shoe: tinted("cloth", "#2a2f2d"),
  }), []);
  useFrame((_, dt) => {
    const g = root.current, s = state.current;
    if (!g || !s) return;
    g.visible = s.visible;
    if (!s.visible) return;
    g.position.set(s.x, s.y, s.z);
    g.rotation.set(0, 0, s.yaw);
    phase.current += Math.min(dt, 0.1) * (4 + s.speed * 1.4);
    const { leg, arm } = stride(phase.current, s.speed);
    legs.current.forEach((l, i) => { if (l) l.rotation.y = (i ? -1 : 1) * leg; });
    arms.current.forEach((a, i) => { if (a) a.rotation.y = (i ? -1 : 1) * arm; });
  });
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], s: [number, number, number]) => (
    <mesh geometry={geo} material={m} position={p} scale={s} castShadow={false} />
  );
  return (
    <group ref={root} visible={false}>
      {part(cap(), mats.shirt, [0, 0, 3.7], [1.0, 1.45, 1.0])}          {/* body */}
      {part(ball(), mats.skin, [0.03, 0, 5.0], [0.7, 0.66, 0.84])}        {/* head */}
      {part(ball(), mats.hair, [-0.05, 0, 5.24], [0.73, 0.69, 0.44])}        {/* hair */}
      {part(cap(), mats.skin, [0, 0, 4.5], [0.3, 0.3, 0.3])}                {/* neck */}
      {[-1, 1].map((side, i) => (
        <group key={`l${side}`} ref={(el) => { if (el) legs.current[i] = el; }} position={[0, side * 0.26, 2.95]}>
          {part(cap(), mats.trousers, [0, 0, -1.35], [0.42, 0.46, 1.35])}
          {part(ball(), mats.shoe, [0.16, 0, -2.86], [0.72, 0.38, 0.28])}
        </group>
      ))}
      {[-1, 1].map((side, i) => (
        <group key={`a${side}`} ref={(el) => { if (el) arms.current[i] = el; }} position={[0, side * 0.68, 4.25]}>
          {part(cap(), mats.shirt, [0, 0, -0.55], [0.33, 0.33, 0.55])}
          {part(cap(), mats.skin, [0, 0, -1.45], [0.26, 0.26, 0.45])}
        </group>
      ))}
    </group>
  );
}

// ------------------------------------------------------------------ ceiling lights near you
export function RoomLights({ lights, on, level }: { lights: Light3[]; on: boolean; level: React.RefObject<number | null> }) {
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(({ camera }) => {
    const near = on ? nearestLights(lights, level.current, camera.position.x, camera.position.y, camera.position.z, 2) : [];
    refs.current.forEach((l, i) => {
      if (!l) return;
      const src = near[i];
      l.visible = !!src;
      if (src) { l.position.set(src.x, src.y, src.z); l.color.set(src.warm ? "#ffe6c4" : "#f4f6ff"); }
    });
  });
  // Phase 10e: two lights (each light makes every surface slower to draw)
  return <>{[0, 1].map((i) => <pointLight key={i} ref={(el) => { refs.current[i] = el; }} intensity={40} distance={0} decay={1.35} visible={false} />)}</>;
}

// ------------------------------------------------------------------ name plates over the doors
function plateTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 112;
  const g = c.getContext("2d")!;
  g.fillStyle = "#193c35"; g.beginPath(); g.roundRect(0, 0, 512, 112, 14); g.fill();
  g.strokeStyle = "#c9a46a"; g.lineWidth = 4; g.beginPath(); g.roundRect(8, 8, 496, 96, 10); g.stroke();
  g.fillStyle = "#f9f0da"; g.font = "600 52px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 256, 58, 470);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function Plates({ plates }: { plates: Plate3[] }) {
  const items = useMemo(() => plates.map((p) => ({ p, tex: plateTexture(p.text) })), [plates]);
  useEffect(() => () => items.forEach((i) => i.tex.dispose()), [items]);
  return (
    <>
      {items.map(({ p, tex }) => (
        // a plane faces +z; stand it up (x) and turn it to face along yaw
        <mesh key={p.id} position={p.pos} rotation={[Math.PI / 2, 0, p.yaw + Math.PI / 2, "ZXY"]} renderOrder={1}>
          <planeGeometry args={[p.w, (p.w * 112) / 512]} />
          <meshStandardMaterial map={tex} roughness={0.5} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.25} />
        </mesh>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ sky and haze
export function Air({ look, center }: { look: Look; center?: [number, number, number] }) {
  const { scene, invalidate } = useThree();
  useEffect(() => {
    const a = AIR[look];
    scene.background = a.background ? new THREE.Color(a.background) : skyTexture();
    scene.fog = a.fog ? new THREE.FogExp2(a.fog, a.fogDensity) : null;
    invalidate();
  }, [look, scene, invalidate]);
  // Phase 10e fix: the haze thins out as the camera moves away, so the building never fades into
  // the background (a tall building seen from the top, or after zooming far out, used to vanish).
  const c = useMemo(() => new THREE.Vector3(...(center ?? [0, 0, 0])), [center]);
  useFrame(({ camera }) => {
    const f = scene.fog as THREE.FogExp2 | null;
    if (!f || !("density" in f)) return;
    const d = Math.max(1, camera.position.distanceTo(c));
    f.density = Math.min(AIR[look].fogDensity, 0.45 / d);
  });
  return null;
}
