import type { Group, Scene, WebGLRenderer } from "three";
import type { Scene as Building, Plan3, Rect } from "../phase10/scene3d";
import type { Item3 } from "../phase10d/furniture3d";
import type { Light3 } from "../phase10d/interior";
import type { Door } from "../phase9/drawing";
import type { Walker } from "../phase10b/scene3dx";

export type Hint = { label: string; cycle: boolean; kind: string };
export type Pose = { sit?: number; lie?: number; height?: number; reach?: number };
export interface Cedar {
  display(levels: Set<number>, shift: (level: number) => number, furnished: boolean, shadows: boolean, inside: boolean, cutLevel: number | null): void;
  animate(state: Pose & { visible: boolean; x: number; y: number; z: number; yaw: number; speed: number }, dt: number): void;
  dynamicBlockers(level: number): Rect[];
  update(walker: Walker, dt: number, travel: boolean): Walker & Pose;
  use(): void;
  cycle(): void;
  reset(): void;
  dispose(): void;
  readonly busy: boolean;
  readonly posed: boolean;
}
export function mountCedar(opts: {
  light?: boolean; host: Group | Scene; scene: Building; plan: Plan3; doors: Door[]; items: Item3[]; lights: Light3[];
  notify: (hint: Hint) => void; invalidate: () => void; gl: WebGLRenderer;
}): Cedar;
