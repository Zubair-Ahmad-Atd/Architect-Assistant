// Phase 10c: the guided tour. One button and the camera takes you round the whole house by
// itself, the way you would show it to a client:
//   1. once round the outside of the house
//   2. for every floor, from the ground up: a look at that floor from above with the room names,
//      then down to eye height and in (through the main door on the ground floor, from the top of
//      the stair on the others), walking through the doors to every room in turn and looking
//      round each one, then to the stair
//   3. the roof, and back out to the whole house
// The walking routes go through the real door openings (a grid path round the walls), so the
// camera never passes through a wall. Plain data, no three.js, so vitest can test it.

import { extent, type Plan3, type Rect, type Scene } from "@/lib/phase10/scene3d";
import { changeFloor, newWalker, WALK } from "@/lib/phase10b/scene3dx";
import { dirVector } from "./views";

export type V3 = [number, number, number];
/** What the model shows during a part of the tour: everything; one floor and the floors below it
 * (no ceiling, so you see into the rooms from above); or inside, with the ceiling on. */
export type TourShow = { level: number | null; mode: "all" | "upto" | "inside" };
export type Seg = {
  t0: number; dur: number; kind: "orbit" | "fly" | "overview" | "walk" | "look";
  label: string; level: number | null; room: string | null; show: TourShow;
  at: (u: number) => { pos: V3; look: V3 };
};
export type Stop = { t: number; label: string; level: number | null; room: string | null };
export type Tour = { segs: Seg[]; stops: Stop[]; total: number };
export type TourPose = { pos: V3; look: V3; seg: number; stop: number; label: string; level: number | null; room: string | null; show: TourShow; done: boolean };

export const TOUR = { walk: 4.4, look: 4.6, orbit: 16, overview: 6, fly: 2.6, cell: 0.5, clear: 0.62 };

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
const sine = (u: number) => 0.5 - Math.cos(Math.PI * Math.max(0, Math.min(1, u))) / 2;
const lerp3 = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Display name of a room (without the bracket notes). */
export const roomName = (r: { name?: string | null; type: string }) => (r.name ?? r.type.replace(/_/g, " ")).replace(/\s*\(.*\)\s*/g, "");

// --------------------------------------------------------------------------- walking grid
export type Grid = { x0: number; y0: number; nx: number; ny: number; cell: number; free: Uint8Array };

/** Cells you can stand in on one floor: inside the rooms (or in a doorway between them) and
 * clear of walls, columns, sills and door leaves. */
export function floorGrid(sc: Scene, plan: Plan3, level: number, cell = TOUR.cell, clear = TOUR.clear): Grid | null {
  const f = plan.floors.find((x) => x.level === level);
  if (!f || !f.rooms.length) return null;
  const walls = solid(sc, level);
  const rs = f.rooms.map((r) => [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft]);
  const x0 = Math.min(...rs.map((r) => r[0])) - 1, y0 = Math.min(...rs.map((r) => r[1])) - 1;
  const nx = Math.ceil((Math.max(...rs.map((r) => r[2])) + 1 - x0) / cell), ny = Math.ceil((Math.max(...rs.map((r) => r[3])) + 1 - y0) / cell);
  const free = new Uint8Array(nx * ny);
  const m = 0.45;    // a doorway sits on the room edge, inside half a wall
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * cell;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell;
      if (!rs.some((r) => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m)) continue;
      if (walls.some(([a, b, c, d]) => x > a - clear && x < c + clear && y > b - clear && y < d + clear)) continue;
      free[j * nx + i] = 1;
    }
  }
  return { x0, y0, nx, ny, cell, free };
}

/** Walls, sills and columns at knee height (open door leaves do not count: the tour may brush one). */
export function solid(sc: Scene, level: number): Rect[] {
  const s = sc.storeys.find((x) => x.level === level);
  if (!s) return [];
  const knee = s.base + 1.5;
  return sc.parts
    .filter((p) => p.level === level && (p.kind === "wall" || p.kind === "sill" || p.kind === "column"))
    .filter((p) => p.c[2] - p.s[2] / 2 <= knee && knee <= p.c[2] + p.s[2] / 2)
    .map((p) => { const e = extent(p); return [e[0], e[1], e[3], e[4]] as Rect; });
}

const cellOf = (g: Grid, x: number, y: number) => {
  const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((y - g.y0) / g.cell);
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
};
const ptOf = (g: Grid, k: number): [number, number] => [g.x0 + ((k % g.nx) + 0.5) * g.cell, g.y0 + (Math.floor(k / g.nx) + 0.5) * g.cell];

/** The free cell nearest to a point (optionally only inside a rectangle). */
export function snap(g: Grid, x: number, y: number, within?: number[]): number {
  let best = -1, bd = Infinity;
  for (let k = 0; k < g.free.length; k++) {
    if (!g.free[k]) continue;
    const [px, py] = ptOf(g, k);
    if (within && !(px > within[0] && px < within[2] && py > within[1] && py < within[3])) continue;
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/** Shortest routes from one cell to every cell (8 neighbours, no cutting corners). */
export function routes(g: Grid, from: number): { dist: Float64Array; prev: Int32Array } {
  const n = g.free.length;
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  if (from < 0) return { dist, prev };
  dist[from] = 0;
  const heap: [number, number][] = [[0, from]];
  const pushH = (e: [number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const popH = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let s = i;
        if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
        if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
        if (s === i) break;
        [heap[s], heap[i]] = [heap[i], heap[s]]; i = s;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, k] = popH();
    if (d > dist[k]) continue;
    const i = k % g.nx, j = Math.floor(k / g.nx);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
      const q = b * g.nx + a;
      if (!g.free[q]) continue;
      if (di && dj && (!g.free[j * g.nx + a] || !g.free[b * g.nx + i])) continue;
      const nd = d + (di && dj ? Math.SQRT2 : 1) * g.cell;
      if (nd < dist[q]) { dist[q] = nd; prev[q] = k; pushH([nd, q]); }
    }
  }
  return { dist, prev };
}

function clearLine(g: Grid, a: [number, number], b: [number, number]) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g.cell * 0.4));
  for (let s = 0; s <= n; s++) {
    const k = cellOf(g, a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n);
    if (k < 0 || !g.free[k]) return false;
  }
  return true;
}

/** The route to a cell as a few straight legs (corners cut where the line stays clear). */
export function routeTo(g: Grid, prev: Int32Array, to: number): [number, number][] {
  const cells: number[] = [];
  for (let k = to; k >= 0; k = prev[k]) cells.push(k);
  const pts = cells.reverse().map((k) => ptOf(g, k));
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clearLine(g, pts[i], pts[j])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

// --------------------------------------------------------------------------- where to stand in a room
export type RoomSpot = { x: number; y: number; yaw: number; door: boolean };

/** Good places to look at a room from: a few feet in from each of its doors, facing into the
 * room (the way you show a room to someone). Rooms with no door: the middle. */
export function roomSpots(sc: Scene, level: number, r: { x_ft: number; y_ft: number; width_ft: number; length_ft: number }): RoomSpot[] {
  const x0 = r.x_ft, y0 = r.y_ft, x1 = r.x_ft + r.width_ft, y1 = r.y_ft + r.length_ft;
  const out: RoomSpot[] = [];
  for (const o of sc.openings) {
    if (o.level !== level || !(o.kind === "door" || o.kind === "main" || o.kind === "arch")) continue;
    const mid = (o.a + o.b) / 2;
    if (o.axis === "x") {
      if (mid < y0 || mid > y1) continue;
      const sgn = Math.abs(o.line - x0) < 0.5 ? 1 : Math.abs(o.line - x1) < 0.5 ? -1 : 0;
      if (!sgn) continue;
      const d = Math.min(3.2, 0.4 * (x1 - x0));
      out.push({ x: o.line + sgn * d, y: mid, yaw: sgn > 0 ? 0 : Math.PI, door: true });
    } else {
      if (mid < x0 || mid > x1) continue;
      const sgn = Math.abs(o.line - y0) < 0.5 ? 1 : Math.abs(o.line - y1) < 0.5 ? -1 : 0;
      if (!sgn) continue;
      const d = Math.min(3.2, 0.4 * (y1 - y0));
      out.push({ x: mid, y: o.line + sgn * d, yaw: sgn > 0 ? Math.PI / 2 : -Math.PI / 2, door: true });
    }
  }
  if (!out.length) out.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, yaw: r.width_ft >= r.length_ft ? 0 : Math.PI / 2, door: false });
  // face the middle of the room (it frames the room better than straight ahead from the door)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return out.map((s) => (s.door && Math.hypot(cx - s.x, cy - s.y) > 1.5 ? { ...s, yaw: Math.atan2(cy - s.y, cx - s.x) } : s));
}

// --------------------------------------------------------------------------- the tour
export function buildTour(sc: Scene, plan: Plan3): Tour {
  const segs: Seg[] = [];
  const stops: Stop[] = [];
  let t = 0;
  let cur: { pos: V3; look: V3 } = { pos: [0, 0, 0], look: [0, 0, 0] };
  const add = (s: Omit<Seg, "t0">) => {
    if (s.dur <= 0) return;
    segs.push({ ...s, t0: t });
    t += s.dur;
    cur = s.at(1);
  };
  const stop = (label: string, level: number | null, room: string | null) => stops.push({ t, label, level, room });
  const fly = (to: { pos: V3; look: V3 }, dur: number, label: string, level: number | null, show: TourShow, room: string | null = null) => {
    const from = cur;
    add({ dur, kind: "fly", label, level, room, show, at: (u) => ({ pos: lerp3(from.pos, to.pos, ease(u)), look: lerp3(from.look, to.look, ease(u)) }) });
  };

  const { min, max } = sc.bounds;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  const span = Math.max(max[0] - min[0], max[1] - min[1]);
  const size = Math.max(span, max[2] - min[2]);
  const [fx, fy] = dirVector("corner", sc.front);
  const az0 = Math.atan2(fy, fx);

  // 1. once round the outside
  {
    const dist = size * 1.35 + 14, cz = max[2] * 0.35, h = dist * 0.42;
    const at = (u: number) => {
      const a = az0 + Math.PI * 2 * sine(u) ;
      return { pos: [cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, cz + h] as V3, look: [cx, cy, cz] as V3 };
    };
    cur = at(0);
    stop("Outside: all round the house", null, null);
    add({ dur: TOUR.orbit, kind: "orbit", label: "Outside: all round the house", level: null, room: null, show: { level: null, mode: "all" }, at });
  }

  const floors = sc.storeys.filter((s) => plan.floors.some((f) => f.level === s.level && f.rooms.length));
  floors.forEach((st, fi) => {
    const f = plan.floors.find((x) => x.level === st.level)!;
    const lv = st.level;
    const fname = `${st.name} floor`;
    const eye = st.base + WALK.eye;
    const upto: TourShow = { level: lv, mode: "upto" }, inside: TourShow = { level: lv, mode: "inside" };
    const xs = f.rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]), ys = f.rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]);
    const fcx = (Math.min(...xs) + Math.max(...xs)) / 2, fcy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const fspan = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));

    // 2a. the floor from above, with room names
    const od = fspan * 1.05 + 12;
    const ov = (u: number) => {
      const a = az0 + (Math.PI / 5) * sine(u);
      return { pos: [fcx + Math.cos(a) * od * 0.55, fcy + Math.sin(a) * od * 0.55, st.base + od * 0.95] as V3, look: [fcx, fcy, st.base] as V3 };
    };
    stop(`${fname}: from above`, lv, null);
    fly(ov(0), TOUR.fly, `${fname}: from above`, lv, upto);
    add({ dur: TOUR.overview, kind: "overview", label: `${fname}: from above`, level: lv, room: null, show: upto, at: ov });

    // 2b. down to eye height: outside the main door (ground) or at the top of the stair
    const g = floorGrid(sc, plan, lv);
    let here: [number, number];
    if (fi === 0) {
      const s = sc.start;
      const out: V3 = [s.x - s.look[0] * 7, s.y - s.look[1] * 7, eye];
      fly({ pos: out, look: [s.x + s.look[0] * 4, s.y + s.look[1] * 4, eye - 0.3] }, TOUR.fly + 0.6, `${fname}: the main door`, lv, upto);
      const from = cur;
      const inPt: V3 = [s.x, s.y, eye];
      add({ dur: 7 / TOUR.walk + 0.6, kind: "walk", label: `${fname}: in through the main door`, level: lv, room: null, show: inside,
        at: (u) => ({ pos: lerp3(from.pos, inPt, sine(u)), look: lerp3(from.look, [s.x + s.look[0] * 6, s.y + s.look[1] * 6, eye - 0.3], sine(u)) }) });
      here = [s.x, s.y];
    } else {
      const far = { ...newWalker(sc, lv), x: -1e4, y: -1e4 };
      const w = changeFloor(sc, plan, far, lv) ?? newWalker(sc, lv);
      fly({ pos: [w.x, w.y, eye], look: [w.x + Math.cos(w.yaw) * 5, w.y + Math.sin(w.yaw) * 5, eye - 0.3] }, TOUR.fly + 0.6,
        `${fname}: top of the stair`, lv, upto);
      here = [w.x, w.y];
    }

    // 2c. every room in turn (nearest next), then the stair if there is a floor above
    const stair = f.rooms.find((r) => r.type === "stair");
    const todo = f.rooms.filter((r) => r !== stair && r.width_ft * r.length_ft >= 12
      && !(r.type === "other" && (r.id.split("-").pop() ?? "").startsWith("cup")));
    // walk to the nearest spot just inside one of the room's doors; returns which way to face
    const visit = (r: (typeof f.rooms)[number], label: string): RoomSpot => {
      const box = [r.x_ft + 0.3, r.y_ft + 0.3, r.x_ft + r.width_ft - 0.3, r.y_ft + r.length_ft - 0.3];
      const spots = roomSpots(sc, lv, r);
      let path: [number, number][] = [];
      let spot = spots[0];
      if (g) {
        const a = snap(g, here[0], here[1]);
        if (a >= 0) {
          const { dist, prev } = routes(g, a);
          let bd = Infinity, bk = -1;
          for (const sp of spots) {
            const k = snap(g, sp.x, sp.y, box);
            if (k >= 0 && dist[k] < bd) { bd = dist[k]; bk = k; spot = sp; }
          }
          if (bk >= 0) path = [here, ...routeTo(g, prev, bk).slice(1)];
        }
      }
      if (path.length < 2) path = [here, [spot.x, spot.y]];
      walkAlong(path, eye, label, lv, r.id, inside);
      here = path[path.length - 1];
      return spot;
    };
    const walkAlong = (path: [number, number][], z: number, label: string, level: number, room: string, show: TourShow) => {
      const L: number[] = [0];
      for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
      const total = L[L.length - 1];
      const ptAt = (s: number): [number, number] => {
        if (s <= 0) return path[0];
        if (s >= total) {
          const n = path.length;
          const dx = path[n - 1][0] - path[n - 2][0], dy = path[n - 1][1] - path[n - 2][1], d = Math.hypot(dx, dy) || 1;
          return [path[n - 1][0] + (dx / d) * (s - total), path[n - 1][1] + (dy / d) * (s - total)];
        }
        let i = 1;
        while (L[i] < s) i++;
        const k = (s - L[i - 1]) / (L[i] - L[i - 1] || 1);
        return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * k, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * k];
      };
      const from = cur;
      const dur = Math.max(1.4, total / TOUR.walk + 0.8);
      stop(label, level, room);
      add({ dur, kind: "walk", label, level, room, show, at: (u) => {
        const s = total * sine(u);
        const [x, y] = ptAt(s);
        const [lx, ly] = ptAt(s + 4);
        const turnIn = sine(Math.min(1, (u * dur) / 1.1));
        return { pos: [x, y, z], look: lerp3(from.look, [lx, ly, z - 0.35], turnIn) };
      } });
    };
    const lookRound = (label: string, level: number, room: string, show: TourShow, big: number, spot: RoomSpot) => {
      const from = cur;
      const p = from.pos;
      const dur = Math.max(3.6, Math.min(6.5, TOUR.look * (0.75 + big / 450)));
      const yawIn = spot.yaw;
      const yawMid = spot.door ? yawIn : Math.atan2(from.look[1] - from.pos[1], from.look[0] - from.pos[0]);
      add({ dur, kind: "look", label, level, room, show, at: (u) => {
        // from a door: look into the room, then left, right and back; in the middle: turn round
        const a = spot.door ? yawMid + 0.95 * Math.sin(Math.PI * 2 * sine(u)) : yawMid + Math.PI * 1.7 * sine(u);
        const tgt: V3 = [p[0] + Math.cos(a) * 5, p[1] + Math.sin(a) * 5, p[2] - 0.6 - 0.25 * Math.sin(Math.PI * u)];
        // ease from where we were looking into the sweep
        return { pos: p, look: u < 0.15 ? lerp3(from.look, tgt, sine(u / 0.15)) : tgt };
      } });
    };
    while (todo.length) {
      let bi = 0;
      if (g) {
        const a = snap(g, here[0], here[1]);
        const { dist } = routes(g, a);
        let bd = Infinity;
        todo.forEach((r, i) => {
          const b = snap(g, r.x_ft + r.width_ft / 2, r.y_ft + r.length_ft / 2, [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft]);
          const d = b >= 0 && Number.isFinite(dist[b]) ? dist[b] : 1e6 + Math.hypot(r.x_ft - here[0], r.y_ft - here[1]);
          if (d < bd) { bd = d; bi = i; }
        });
      }
      const r = todo.splice(bi, 1)[0];
      const label = `${fname}: ${roomName(r)}`;
      const spot = visit(r, label);
      lookRound(label, lv, r.id, inside, r.width_ft * r.length_ft, spot);
    }
    if (stair && fi < floors.length - 1) {
      visit(stair, `${fname}: stair up to the ${floors[fi + 1].name.toLowerCase()} floor`);
    }
  });

  // 3. the roof, then the whole house again
  if (sc.parts.some((p) => p.level === sc.roofLevel)) {
    const z = sc.roofZ;
    const d = span * 0.9 + 14;
    const rf = (u: number) => {
      const a = az0 + Math.PI * 0.2 + (Math.PI / 3) * sine(u);
      return { pos: [cx + Math.cos(a) * d * 0.6, cy + Math.sin(a) * d * 0.6, z + d * 0.75] as V3, look: [cx, cy, z] as V3 };
    };
    stop("The roof", sc.roofLevel, null);
    fly(rf(0), TOUR.fly + 0.8, "The roof", sc.roofLevel, { level: null, mode: "all" });
    add({ dur: TOUR.overview, kind: "overview", label: "The roof", level: sc.roofLevel, room: null, show: { level: null, mode: "all" }, at: rf });
  }
  {
    const dist = size * 1.45 + 12, cz = max[2] * 0.38;
    stop("The whole house", null, null);
    fly({ pos: [cx + fx * dist, cy + fy * dist, cz + dist * 0.6], look: [cx, cy, cz] }, TOUR.fly + 0.8, "The whole house", null, { level: null, mode: "all" });
  }
  return { segs, stops, total: t };
}

/** Where the camera is at time t (seconds) of the tour. */
export function sampleTour(tour: Tour, t: number): TourPose {
  const segs = tour.segs;
  const tt = Math.max(0, Math.min(tour.total, t));
  let i = 0;
  while (i < segs.length - 1 && segs[i].t0 + segs[i].dur <= tt) i++;
  const s = segs[i];
  const { pos, look } = s.at(s.dur ? (tt - s.t0) / s.dur : 1);
  let st = 0;
  while (st < tour.stops.length - 1 && tour.stops[st + 1].t <= tt + 1e-6) st++;
  return { pos, look, seg: i, stop: st, label: s.label, level: s.level, room: s.room, show: s.show, done: t >= tour.total };
}
