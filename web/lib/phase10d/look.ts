// Phase 10d: the "Soft" look, close to the Cedar Studio 3D (calm sage greens, warm wood, cream
// walls, pale sky with a light haze), and the street in front of the plot (kerb, white road
// lines and a car parked on the road). The Phase 10c "Bright" colours stay as the other choice.
// Plain data, no three.js, so vitest can test it.

import type { XPart } from "@/lib/phase10b/scene3dx";
import type { Item3 } from "./furniture3d";

export type Look = "soft" | "bright";

/** Colours of the Soft look (walls, frames, roof, boundary). */
export const SOFT = {
  outerWall: "#dcddd3", innerWall: "#efebe0", plinth: "#8f8a7c", slab: "#c9cbc0", parapet: "#9eaa9f",
  mumty: "#dcddd3", chajja: "#6d756d", ledge: "#e6e3d8", frame: "#535950", mainDoor: "#6b4a2f",
  boundary: "#c3bba9", boundaryCap: "#ece6d8", gatePost: "#8a8476", gate: "#3f4744",
};

/** Floor colours of the Soft look (on top of each floor's texture). */
export const SOFT_FLOOR: Record<string, string> = {
  bedroom: "#d9bf9e", servant: "#d4bb9a", prayer: "#d9c3a0",
  lounge: "#efe6d2", living: "#efe6d2", drawing: "#f2ead8", dining: "#ede3cf", passage: "#dfe5d7",
  kitchen: "#e7ebe2", bath: "#dde7e6", bath_wc: "#dde7e6", wc: "#dde7e6", laundry: "#dde7e6",
  porch: "#cfccc0", garage: "#cfccc0", stair: "#e8e2d3", store: "#e2ded2", other: "#e2ded2",
};

/** Sky, haze and ground of each look (used by the viewer). */
export const AIR: Record<Look, { background: string | null; fog: string | null; fogDensity: number; grass: string; trees: string[] }> = {
  soft: { background: "#e4ece9", fog: "#e4ece9", fogDensity: 0.0042, grass: "#b9c9ad", trees: ["#7f9e78", "#759675", "#8aa882", "#6d8c69"] },
  bright: { background: null, fog: null, fogDensity: 0, grass: "#ffffff", trees: ["#3f7a34", "#4b8a3a", "#356b2e", "#5a9440"] },
};

/** Recolour the building and site parts for the Soft look (furniture keeps its own colours). */
export function softColours(parts: XPart[], roomTypes: Map<string, string>): XPart[] {
  const S = SOFT;
  return parts.map((p) => {
    let color: string | undefined;
    switch (p.kind) {
      case "column": color = S.innerWall; break;
      case "wall": case "lintel": case "sill": {
        const axis = p.ref?.split(":")[1];
        const t = axis === "x" ? p.s[0] : axis === "y" ? p.s[1] : Math.min(p.s[0], p.s[1]);
        color = t >= 0.6 ? S.outerWall : S.innerWall;
        break;
      }
      case "plinth": color = S.plinth; break;
      case "slab": color = S.slab; break;
      case "parapet": color = S.parapet; break;
      case "mumty": color = S.mumty; break;
      case "chajja": color = S.chajja; break;
      case "ledge": color = S.ledge; break;
      case "frame": if (p.mat === "frame") color = S.frame; break;
      case "floor": color = SOFT_FLOOR[roomTypes.get(p.ref ?? "") ?? "other"] ?? SOFT_FLOOR.other; break;
      case "boundary":
        color = p.id.startsWith("bwall") ? S.boundary : p.id.startsWith("bcap") ? S.boundaryCap
          : p.id.startsWith("gpost") ? S.gatePost : p.id.startsWith("gate") ? S.gate : undefined;
        break;
    }
    if (p.kind === "door" && p.ref === "D-main") color = S.mainDoor;
    return color ? { ...p, color } : p;
  });
}

/** The street: a kerb along the plot, dashed white lines down the middle of the road, and a car
 * parked on the far side of the road (away from the gate). road = [a, b, b + n*w, a + n*w]. */
export function street(road: number[][] | null, gate: [number, number] | null): { parts: XPart[]; cars: Item3[] } {
  if (!road || road.length < 4) return { parts: [], cars: [] };
  const [a, b, , d] = road;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const width = Math.hypot(d[0] - a[0], d[1] - a[1]);
  if (len < 8 || width < 10) return { parts: [], cars: [] };
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  const nx = (d[0] - a[0]) / width, ny = (d[1] - a[1]) / width;
  const yaw = Math.atan2(uy, ux);
  const at = (s: number, o: number): [number, number] => [a[0] + ux * s + nx * o, a[1] + uy * s + ny * o];
  const parts: XPart[] = [];
  // kerb and footpath along the plot
  const [kx, ky] = at(len / 2, 2);
  parts.push({ id: "kerb", kind: "street", mat: "concrete", level: -9, color: "#cfcbc0", c: [kx, ky, 0.12], s: [len, 4, 0.24], yaw });
  const [ex, ey] = at(len / 2, 4.1);
  parts.push({ id: "kerb-edge", kind: "street", mat: "concrete", level: -9, color: "#b8b4aa", c: [ex, ey, 0.15], s: [len, 0.4, 0.3], yaw });
  // dashed centre line
  const mid = 4 + (width - 4) / 2;
  for (let s = 3, k = 0; s + 6 < len - 2; s += 12, k++) {
    const [x, y] = at(s + 3, mid);
    parts.push({ id: `dash-${k}`, kind: "street", mat: "concrete", level: -9, color: "#f3f1e6", c: [x, y, 0.025], s: [6, 0.35, 0.03], yaw });
  }
  // a parked car on the far lane, away from the gate
  const cars: Item3[] = [];
  if (len >= 24) {
    const g = gate ? (gate[0] - a[0]) * ux + (gate[1] - a[1]) * uy : len / 2;
    const s = g > len / 2 ? Math.max(9, g - 20) : Math.min(len - 9, g + 20);
    const [x, y] = at(s, mid + Math.min(5, (width - 4) / 4));
    cars.push({ id: "street-car", type: "car", level: -9, room: "street", x, y, z: 0, w: 6, d: 14.5, h: 4.8, yaw: yaw - Math.PI / 2 });
  }
  return { parts, cars };
}
