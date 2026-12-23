import { afterEach, expect, it, vi } from "vitest";
import { Box3, InstancedMesh, Scene, Texture, TextureLoader, type WebGLRenderer } from "three";
import { buildScene, type SceneInput } from "../phase10/scene3d";
import fixture from "../phase10/fixtures/240-40x54-G+1-corner-f.json";
import { furniture3d } from "../phase10d/furniture3d";
import { mountCedar } from "./renderer";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("builds a furnished Plotwise house and isolates roof equipment from the top floor", () => {
  // Use real Three geometry and the real scene builder. Only browser painting and GPU I/O are stubbed.
  const noop = () => {};
  const paint = { fillRect: noop, fillText: noop, beginPath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fill: noop, stroke: noop, createLinearGradient: () => ({ addColorStop: noop }) };
  vi.stubGlobal("document", {createElement: () => ({getContext: () => paint})});
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation(() => new Texture());
  const gl = {getContext: () => ({getExtension: () => ({}), getParameter: () => "SwiftShader"}),
    shadowMap: {}} as unknown as WebGLRenderer;
  const input = { ...fixture, services: {overhead_tank_gal: 500, solar_kw: 3} } as unknown as SceneInput;
  const scene = buildScene(input);
  const host = new Scene();
  const model = mountCedar({host, scene, plan:input.plan, doors:input.drawing.doors,
    items:furniture3d(input,scene), lights:[], notify:noop, invalidate:noop, gl});
  const roof = host.getObjectByName("Roof equipment")!;
  const topLevel = scene.roofLevel - 1;
  const top = host.getObjectByName("Level " + topLevel)!;
  const ground = host.getObjectByName("Level 0")!;
  expect(ground.children).toHaveLength(0);
  expect(top.children).toHaveLength(0);
  model.display(new Set([topLevel]), () => 0, true, true, false, topLevel);
  expect(top.visible).toBe(true);
  expect(top.children.length).toBeGreaterThan(0);
  expect(ground.children).toHaveLength(0);
  const built = top.children[0];
  model.display(new Set([topLevel]), () => 0, true, false, true, null);
  expect(top.children[0]).toBe(built);
  expect(roof.visible).toBe(false);
  model.display(new Set([scene.roofLevel]), () => 0, true, true, false, null);
  expect(top.visible).toBe(false);
  expect(roof.visible).toBe(true);
  expect(roof.children.some(o => o instanceof InstancedMesh && o.geometry.type === "CylinderGeometry")).toBe(true);
  const panels = scene.parts.filter(p => p.kind === "solar");
  expect(panels.length).toBeGreaterThan(0);
  expect(roof.children.some(o => o instanceof InstancedMesh && o.material.map && o.count === panels.length)).toBe(true);
  host.updateMatrixWorld(true);
  const box = new Box3().setFromObject(roof);
  expect(box.min.z).toBeCloseTo(scene.roofZ, 3);
  expect(box.max.z).toBeGreaterThan(scene.roofZ);
  model.dispose();
  expect(host.children).toHaveLength(0);
});
