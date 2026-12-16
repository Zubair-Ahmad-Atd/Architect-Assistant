// Phase 5: the drawn plan (rooms as rectangles on the plot) and small helpers the City rules
// step uses. Same shape as api/app/rules/plan.py. Feet, y pointing up, like the plot editor.

export const ROOM_TYPES = [
  "bedroom", "drawing", "lounge", "dining", "living", "kitchen", "bath_wc", "bath", "wc",
  "store", "servant", "prayer", "laundry", "garage", "porch", "stair", "passage", "other",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_LABEL: Record<RoomType, string> = {
  bedroom: "Bedroom", drawing: "Drawing", lounge: "Lounge", dining: "Dining", living: "Living",
  kitchen: "Kitchen", bath_wc: "Bath + WC", bath: "Bath", wc: "WC", store: "Store", servant: "Servant",
  prayer: "Prayer", laundry: "Laundry", garage: "Garage", porch: "Car porch", stair: "Stair",
  passage: "Passage", other: "Other",
};

// starting size (width along x, length along y) for a new room
const START: Partial<Record<RoomType, [number, number]>> = {
  bedroom: [12, 13], drawing: [14, 16], lounge: [12, 14], dining: [12, 12], living: [14, 16],
  kitchen: [8, 10], bath_wc: [5, 8], bath: [4, 6], wc: [4, 5], store: [5, 6], servant: [9, 11],
  prayer: [8, 10], laundry: [5, 6], garage: [10, 18], porch: [10, 18], stair: [4, 12], passage: [4, 12],
};

const HABITABLE: RoomType[] = ["bedroom", "living", "drawing", "dining", "lounge", "servant"];
const WET: RoomType[] = ["wc", "bath", "bath_wc"];

export type PlanRoom = {
  id: string;
  type: RoomType;
  name?: string;
  x_ft: number;
  y_ft: number;
  width_ft: number;
  length_ft: number;
  window_sqft: number;
  clear_height_ft?: number;
  /** browser only: keep the window size in step with the room size */
  windowAuto?: boolean;
};
export type PlanFloor = { level: number; floor_height_ft: number; clear_height_ft: number; rooms: PlanRoom[] };
export type Stair = { width_ft: number; riser_in: number; tread_in: number };
export type Plan = { plan_version: 1; floors: PlanFloor[]; stair: Stair | null; parking_spaces: number };

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
export const FLOOR_LABEL = (level: number) =>
  level === -1 ? "Basement" : level < -1 ? `Basement ${-level}` : level === 0 ? "Ground"
    : ["", "First", "Second", "Third", "Fourth", "Fifth"][level] ?? ORD(level);

export const emptyPlan = (): Plan => ({
  plan_version: 1,
  floors: [{ level: 0, floor_height_ft: 10.5, clear_height_ft: 9.5, rooms: [] }],
  stair: { width_ft: 3.5, riser_in: 6.5, tread_in: 10 },
  parking_spaces: 1,
});

const half = (v: number) => Math.round(v * 2) / 2;
const upHalf = (v: number) => Math.ceil(v * 2 - 1e-9) / 2;

/** A window that just clears the rule with a little spare (the user can change it). */
export function defaultWindow(type: RoomType, w: number, l: number): number {
  const area = w * l;
  if (HABITABLE.includes(type)) return upHalf(area * 0.12);
  if (type === "kitchen") return upHalf(area * 0.17);
  if (WET.includes(type)) return 2.5;
  if (type === "store" || type === "laundry" || type === "prayer") return upHalf(area * 0.09);
  if (type === "garage") return upHalf(area * 0.06);
  return 0;
}

let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1000;
  return `r${Date.now().toString(36)}${counter}`;
}

export function newRoom(type: RoomType, at: { x: number; y: number }): PlanRoom {
  const [w, l] = START[type] ?? [10, 10];
  return { id: newId(), type, x_ft: half(at.x), y_ft: half(at.y), width_ft: w, length_ft: l,
    window_sqft: defaultWindow(type, w, l), windowAuto: true };
}

/** Change one room; keeps sizes at least 1 ft and on the 0.5 ft grid. */
export function updateRoom(plan: Plan, level: number, id: string, change: Partial<PlanRoom>): Plan {
  return {
    ...plan,
    floors: plan.floors.map((f) => f.level !== level ? f : {
      ...f,
      rooms: f.rooms.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...change };
        for (const k of ["x_ft", "y_ft"] as const) next[k] = half(next[k]);
        for (const k of ["width_ft", "length_ft"] as const) next[k] = Math.max(1, half(next[k]));
        if ("window_sqft" in change && !("windowAuto" in change)) next.windowAuto = false;
        if (next.windowAuto && ("width_ft" in change || "length_ft" in change || "type" in change))
          next.window_sqft = defaultWindow(next.type, next.width_ft, next.length_ft);
        return next;
      }),
    }),
  };
}

export function addRoom(plan: Plan, level: number, room: PlanRoom): Plan {
  return { ...plan, floors: plan.floors.map((f) => (f.level === level ? { ...f, rooms: [...f.rooms, room] } : f)) };
}

export function removeRoom(plan: Plan, level: number, id: string): Plan {
  return { ...plan, floors: plan.floors.map((f) => (f.level === level ? { ...f, rooms: f.rooms.filter((r) => r.id !== id) } : f)) };
}

/** Add the next floor up, copying the heights of the one below. */
export function addFloor(plan: Plan): Plan {
  const top = plan.floors.reduce((a, f) => (f.level > a.level ? f : a), plan.floors[0]);
  if (top.level >= 10) return plan;
  return { ...plan, floors: [...plan.floors, { level: top.level + 1, floor_height_ft: top.floor_height_ft,
    clear_height_ft: top.clear_height_ft, rooms: [] }] };
}

/** Remove the top floor (never the ground floor). */
export function removeTopFloor(plan: Plan): Plan {
  const top = Math.max(...plan.floors.map((f) => f.level));
  if (top <= 0) return plan;
  return { ...plan, floors: plan.floors.filter((f) => f.level !== top) };
}

export function roomCount(plan: Plan): number {
  return plan.floors.reduce((n, f) => n + f.rooms.length, 0);
}

/** What goes to the API: browser-only fields removed, empty names dropped, numbers rounded. */
export function planBody(plan: Plan) {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    plan_version: 1,
    floors: [...plan.floors].sort((a, b) => a.level - b.level).map((f) => ({
      level: f.level, floor_height_ft: f.floor_height_ft, clear_height_ft: f.clear_height_ft,
      rooms: f.rooms.map((r) => ({
        id: r.id, type: r.type, ...(r.name ? { name: r.name } : {}),
        x_ft: r3(r.x_ft), y_ft: r3(r.y_ft), width_ft: r3(r.width_ft), length_ft: r3(r.length_ft),
        window_sqft: r3(r.window_sqft), ...(r.clear_height_ft ? { clear_height_ft: r.clear_height_ft } : {}),
      })),
    })),
    ...(plan.stair ? { stair: plan.stair } : {}),
    parking_spaces: plan.parking_spaces,
  };
}

/** Back from the API into the editor. */
export function fromServer(p: unknown): Plan | null {
  if (!p || typeof p !== "object") return null;
  const q = p as Plan;
  if (!Array.isArray(q.floors) || q.floors.length === 0) return null;
  return {
    plan_version: 1,
    floors: q.floors.map((f) => ({ ...f, rooms: f.rooms.map((r) => ({ ...r, windowAuto: false })) })),
    stair: q.stair ?? null,
    parking_spaces: q.parking_spaces ?? 0,
  };
}
