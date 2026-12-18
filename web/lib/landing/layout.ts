// Coordinates are shared between the orthographic model and its plan view.
// One unit represents 40 inches. This is a concept model, not a permit drawing.
export type Point = { x: number; z: number };
export type Room = Point & {
  id: string;
  name: string;
  w: number;
  d: number;
  upper?: string; // ID of the ground-floor module carrying this room
};
export type Example = { name: string; description: string; rooms: Room[]; pool: boolean };
export const site = { w: 18, d: 13.5 };
export const storey = 3;
export const pool = { x: 3.9, z: 4.52, w: 7.1, d: 2.32 };
export const examples: Example[] = [
  {
    name: "Poolside villa",
    description: "Two floors with a roof terrace",
    pool: true,
    rooms: [
      { id: "entry", name: "Kitchen & dining", x: -3.85, z: -1.32, w: 6.1, d: 7.1 },
      { id: "living", name: "Living room", x: 2.85, z: -1.32, w: 7.3, d: 7.1 },
      { id: "suite", name: "Main suite", upper: "entry", x: -3.85, z: -0.52, w: 6.1, d: 6.55 },
      { id: "study", name: "Study", upper: "living", x: 1.64, z: -2.31, w: 4.88, d: 4.92 },
    ],
  },
  {
    name: "Garden bungalow",
    description: "Single storey with a garden",
    pool: false,
    rooms: [
      { id: "entry", name: "Kitchen & dining", x: -4.8, z: -1, w: 4.5, d: 7 },
      { id: "living", name: "Living room", x: 0.12, z: -1.75, w: 5.34, d: 5.5 },
      { id: "suite", name: "Bedroom", x: 4.9, z: -0.3, w: 4.22, d: 8.4 },
    ],
  },
  {
    name: "Terrace house",
    description: "Two floors with a sun deck",
    pool: false,
    rooms: [
      { id: "entry", name: "Dining room", x: -4.8, z: -1.65, w: 4.5, d: 6.8 },
      { id: "living", name: "Living room", x: 1.7, z: -0.83, w: 8.5, d: 8.44 },
      { id: "study", name: "Study", upper: "entry", x: -4.8, z: -2.6, w: 4.5, d: 4.5 },
      { id: "suite", name: "Main suite", upper: "living", x: 2.25, z: -0.17, w: 6.25, d: 6.9 },
    ],
  },
];
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const touches = (a: Point & { w: number; d: number }, b: Point & { w: number; d: number }) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.001 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 0.001;
export function fits(rooms: Room[], hasPool: boolean) {
  return rooms.every((r, index) => {
    if (Math.abs(r.x) + r.w / 2 > site.w / 2 - 0.28 || Math.abs(r.z) + r.d / 2 > site.d / 2 - 0.28)
      return false;
    if (!r.upper && hasPool && touches(r, pool)) return false;
    if (r.upper) {
      const parent = rooms.find((p) => p.id === r.upper);
      if (
        !parent ||
        Math.abs(r.x - parent.x) > (parent.w - r.w) / 2 + 1.05 ||
        Math.abs(r.z - parent.z) > (parent.d - r.d) / 2 + 1.05
      )
        return false;
    }
    return !rooms.slice(0, index).some((p) => !!p.upper === !!r.upper && touches(p, r));
  });
}

// A ground room carries its upper module. Test both axes so that the room can
// slide along an obstacle even if the pointer is pushing diagonally into it.
export function move(rooms: Room[], hasPool: boolean, id: string, delta: Point) {
  const dx = Math.round(delta.x * 4),
    dz = Math.round(delta.z * 4);
  if (!Number.isFinite(dx + dz)) return rooms;
  const steps = Math.min(128, Math.max(Math.abs(dx), Math.abs(dz)));
  let current = rooms,
    x = 0,
    z = 0;
  for (let i = 1; i <= steps; i++) {
    const nextX = Math.round((i * clamp(dx, -80, 80)) / steps),
      nextZ = Math.round((i * clamp(dz, -80, 80)) / steps);
    for (const [a, b] of [
      [nextX - x, 0],
      [0, nextZ - z],
    ]) {
      if (!a && !b) continue;
      const shifted = current.map((r) =>
        r.id === id || r.upper === id ? { ...r, x: r.x + a / 4, z: r.z + b / 4 } : r,
      );
      if (fits(shifted, hasPool)) current = shifted;
    }
    x = nextX;
    z = nextZ;
  }
  return current;
}
