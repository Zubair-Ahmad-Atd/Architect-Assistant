// Phase 8: plan options from the layout solver. Types match api/app/layout/routes.py.
// The solver runs in the worker: POST queues a job, then the page asks for its status every
// 2 seconds until it is finished, failed or killed.

import { api, ApiError, jsonBody } from "../api";
import type { PlanRoom, RoomType } from "../phase5/plan";

export type Criterion = "area" | "cost" | "daylight" | "privacy";
export type Weights = Record<Criterion, number>;
export const CRITERIA: Criterion[] = ["area", "cost", "daylight", "privacy"];
export const DEFAULT_WEIGHTS: Weights = { area: 30, cost: 25, daylight: 25, privacy: 20 };
export const CRITERION_LABEL: Record<Criterion, string> = {
  area: "Area", cost: "Cost", daylight: "Daylight", privacy: "Privacy",
};
export const CRITERION_HINT: Record<Criterion, string> = {
  area: "Real rooms rather than passage, sizes close to what you asked for",
  cost: "First estimate in rupees, against your budget",
  daylight: "Living rooms and bedrooms on sunny, open sides",
  privacy: "Bedrooms on quiet, private sides, away from the road and drawing room",
};

export type Scores = Record<Criterion, number>;

export type OptionPlanFloor = { level: number; floor_height_ft: number; clear_height_ft: number; rooms: PlanRoom[] };
export type OptionPlan = {
  plan_version: 1;
  floors: OptionPlanFloor[];
  stair?: { width_ft: number; riser_in: number; tread_in: number } | null;
  parking_spaces: number;
  grid?: { x_ft: number[]; y_ft: number[] };
};

export type Door = { level: number; from: string; to: string; points: [number, number][]; width_ft: number; main?: boolean; open?: boolean };

export type OptionDetail = {
  variant_label?: string;
  check: { passed: boolean; failed_rules: string[]; rule_pack: string; counts: Record<string, number> };
  structure: { x_lines_ft: number[]; y_lines_ft: number[]; columns: { id: string; x_ft: number; y_ft: number }[] };
  doors: Door[];
  stacks: { kind: string; x_ft: number; y_ft: number }[];
  airwell: { x_ft: number; y_ft: number; width_ft: number; length_ft: number } | null;
  outline: Record<string, [number, number, number, number]>;
  open_spaces: { level: number; area_sqft: number; bounds: [number, number, number, number] }[];
  measures?: { built_sqft: number; useful_sqft: number; outline_sqft: number; efficiency: number };
  cost_basis?: "budget" | "rooms_only";
  wc_seat_axis?: string;
  // any use on any floor: things to know about this option (rules advice, rooms with no window,
  // what was made smaller to fit), and floors that repeat the floor below ("typical floors")
  advice?: string[];
  typical_floors?: Record<string, number[]>;
};

export type LayoutOption = {
  id: string;
  label: string;
  variant: string;
  variant_label?: string | null;
  rank: number;
  total: number;
  scores: Scores;
  cost_pkr: number;
  chosen: boolean;
  plan: OptionPlan;
  detail: OptionDetail;
};

export type JobStatus = "queued" | "running" | "finished" | "failed" | "killed";
export type Job = {
  id: string;
  kind: string;
  project_id: string;
  status: JobStatus;
  progress: number;
  message: string | null;
  error: string | null;
  weights: Weights;
  options?: LayoutOption[];
  rejected?: { variant: string; why: string }[];
  dropped?: string[];
  notes?: string[];
  typical_floors?: Record<string, number[]>;
  context?: { box_ft: [number, number, number, number]; front: string; weak: string; qibla_deg: number };
  seconds?: number;
  previous?: Job;
};

export const isDone = (s: JobStatus) => s === "finished" || s === "failed" || s === "killed";

// ------------------------------------------------------------------ API calls
export const startLayout = (projectId: string, weights: Weights) =>
  api<{ job_id: string; status: JobStatus; poll: string }>(`/api/projects/${projectId}/layout`,
    { method: "POST", ...jsonBody({ weights }) });

export const getJob = (jobId: string, signal?: AbortSignal) => api<Job>(`/api/jobs/${jobId}`, { signal });

export const loadLayout = (projectId: string) =>
  api<{ job: Job | null; weights: Weights }>(`/api/projects/${projectId}/layout`);

export const chooseOption = (projectId: string, optionId: string) =>
  api<{ chosen: string; label: string }>(`/api/projects/${projectId}/layout/options/${optionId}/choose`,
    { method: "POST" });

/** Friendly text for the errors the Generate button can get. */
export function startError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "You already have 2 layout jobs running. Wait for one to finish, then try again.";
    if (e.status === 409) return e.message;
    if (e.status === 503) return "The job queue is not running. Start Redis and the worker (see PHASE8.md), then try again.";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Ask for the job's status every `everyMs` until it is done. Calls onUpdate each time.
 * Returns the last answer. Stops early (and rejects) when the signal is aborted.
 */
export async function pollJob(
  jobId: string,
  onUpdate: (j: Job) => void,
  { everyMs = 2000, signal, fetchJob = getJob, sleep = defaultSleep }:
    { everyMs?: number; signal?: AbortSignal; fetchJob?: typeof getJob; sleep?: (ms: number, s?: AbortSignal) => Promise<void> } = {},
): Promise<Job> {
  for (;;) {
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    const j = await fetchJob(jobId, signal);
    onUpdate(j);
    if (isDone(j.status)) return j;
    await sleep(everyMs, signal);
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("aborted", "AbortError")); });
  });
}

// ------------------------------------------------------------------ ranking (same as api/app/layout/score.py)
export function total(scores: Scores, weights: Weights = DEFAULT_WEIGHTS): number {
  const w = CRITERIA.map((k) => Math.max(0, Number(weights[k]) || 0));
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return 0;
  const t = CRITERIA.reduce((acc, k, i) => acc + w[i] * scores[k], 0) / sum;
  return Math.round(t * 100) / 100;
}

/** Options in order, best first, each with its weighted total and rank. Ties: lower label first. */
export function rankOptions<T extends { label: string; scores: Scores }>(options: T[], weights: Weights = DEFAULT_WEIGHTS) {
  return options
    .map((o) => ({ ...o, total: total(o.scores, weights) }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
    .map((o, i) => ({ ...o, rank: i + 1 }));
}

export const pkr = (v: number) =>
  v >= 10_000_000 ? `Rs ${(v / 10_000_000).toFixed(2)} crore` : `Rs ${(v / 100_000).toFixed(1)} lakh`;

// ------------------------------------------------------------------ drawing
export const ROOM_FILL: Partial<Record<RoomType, string>> = {
  bedroom: "#cfe3f7", drawing: "#f6d3cc", lounge: "#dcefc9", living: "#dcefc9", dining: "#f9e7b5",
  kitchen: "#fbd9b0", bath_wc: "#c6ebe8", bath: "#c6ebe8", wc: "#c6ebe8", laundry: "#c6ebe8",
  stair: "#c9c7c3", passage: "#f1f0ed", store: "#dedcd8", other: "#e6e4e0", porch: "#ecebe7",
  servant: "#e4d7f2", prayer: "#f4f0c8", garage: "#ecebe7",
};

export type Drawing = {
  view: { x: number; y: number; w: number; h: number };   // SVG viewBox, feet, y flipped
  rooms: { id: string; type: RoomType; name: string; x: number; y: number; w: number; h: number; size: string; fill: string }[];
  doors: { x1: number; y1: number; x2: number; y2: number; main: boolean }[];
  columns: { x: number; y: number }[];
  stacks: { x: number; y: number }[];
  airwell: { x: number; y: number; w: number; h: number } | null;
  open: { x: number; y: number; w: number; h: number }[];
};

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();

/**
 * One floor of an option, ready for an SVG with y pointing down. The view covers the building
 * box (inside the setbacks) of the ground floor, so every floor is drawn at the same scale and
 * place and the floors line up when you switch between them.
 */
export function floorDrawing(o: LayoutOption, level: number, pad = 2): Drawing {
  const ground = o.detail.outline[String(Math.min(...o.plan.floors.map((f) => f.level)))];
  const [x0, y0, x1, y1] = ground;
  const top = y1 + pad;
  const Y = (y: number) => top - y;                       // feet, flipped
  const floor = o.plan.floors.find((f) => f.level === level) ?? o.plan.floors[0];
  const rooms = floor.rooms.map((r) => ({
    id: r.id, type: r.type, name: r.name ?? r.type,
    x: r.x_ft, y: Y(r.y_ft + r.length_ft), w: r.width_ft, h: r.length_ft,
    size: `${fmt(r.width_ft)} × ${fmt(r.length_ft)}`, fill: ROOM_FILL[r.type] ?? "#eee",
  }));
  const doors = o.detail.doors
    .filter((d) => d.level === floor.level && d.points.length === 2)
    .map((d) => ({ x1: d.points[0][0], y1: Y(d.points[0][1]), x2: d.points[1][0], y2: Y(d.points[1][1]), main: !!d.main }));
  // a column shows on a floor when that floor has a room touching it
  const near = (x: number, y: number) => floor.rooms.some((r) =>
    x >= r.x_ft - 0.3 && x <= r.x_ft + r.width_ft + 0.3 && y >= r.y_ft - 0.3 && y <= r.y_ft + r.length_ft + 0.3);
  const columns = o.detail.structure.columns.filter((c) => near(c.x_ft, c.y_ft)).map((c) => ({ x: c.x_ft, y: Y(c.y_ft) }));
  const stacks = o.detail.stacks.map((s) => ({ x: s.x_ft, y: Y(s.y_ft) }));
  const a = o.detail.airwell;
  const airwell = a ? { x: a.x_ft, y: Y(a.y_ft + a.length_ft), w: a.width_ft, h: a.length_ft } : null;
  const open = o.detail.open_spaces.filter((s) => s.level === floor.level)
    .map((s) => ({ x: s.bounds[0], y: Y(s.bounds[3]), w: s.bounds[2] - s.bounds[0], h: s.bounds[3] - s.bounds[1] }));
  return {
    view: { x: x0 - pad, y: 0, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad },
    rooms, doors, columns, stacks, airwell, open,
  };
}

export const floorsOf = (options: LayoutOption[]) =>
  Array.from(new Set(options.flatMap((o) => o.plan.floors.map((f) => f.level)))).sort((a, b) => a - b);
