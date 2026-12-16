// Phase 5: the rules check report from POST /api/projects/{id}/check, and helpers for the
// rules panel and the print page.

import { api, jsonBody } from "../api";
import { planBody, type Plan } from "./plan";

export type Element = {
  kind: "plot" | "side" | "building" | "floor" | "room" | "wall" | "stair" | "parking" | "corner";
  label: string;
  floor?: number;
  room?: string;
  wall?: "bottom" | "right" | "top" | "left";
  side?: number;
  corner?: number;
  points?: [number, number][];
};

export type Result = {
  rule_id: string;
  title: string;
  category: string | null;
  status: "pass" | "fail";
  measured: number | null;
  limit: number;
  unit: string;
  compare: "min" | "max";
  clause: string | null;
  page: number | string | null;
  element: Element;
  message: string;
  needs_check: boolean;
  assumed: boolean;
  pack_version: string;
};

export type RuleSummary = {
  rule_id: string; title: string; status: "pass" | "fail"; fails: number; checks: number;
  clause: string | null; assumed: boolean; needs_check: boolean;
};

export type Report = {
  rule_pack: { pack: string; version: number; sha256: string; label: string; amended_to?: string;
    extras: { pack: string; version: number; sha256: string } };
  checked_at: string;
  plan_kind: "plan" | "project_v1";
  passed: boolean;
  counts: { rules: number; rules_failed: number; checks: number; flags: number; not_checked: number };
  failed_rules: string[];
  results: Result[];
  rules: RuleSummary[];
  summary: { plot_area_sqyd: number; plot_area_sqft: number; frontage_ft: number; footprint_sqft: number;
    total_floor_sqft: number; height_ft: number; storeys: number; basement: boolean };
  not_checked: { rule_id: string; reason: string }[];
  notes: string[];
  signoff: string;
  check_id?: string;
  saved_at?: string;
};

export const checkPlan = (projectId: string, plan: Plan | null, signal?: AbortSignal) =>
  api<Report>(`/api/projects/${projectId}/check`, {
    method: "POST", ...jsonBody(plan ? { plan: planBody(plan) } : {}), signal,
  });
export const saveCheck = (projectId: string) =>
  api<Report>(`/api/projects/${projectId}/check`, { method: "POST", ...jsonBody({ save: true }) });
export const loadCheck = (projectId: string, checkId: string) =>
  api<Report>(`/api/projects/${projectId}/checks/${checkId}`);
export const loadPlan = (projectId: string) => api<{ plan: unknown }>(`/api/projects/${projectId}/plan`);
export const savePlan = (projectId: string, plan: Plan) =>
  api<{ plan: unknown }>(`/api/projects/${projectId}/plan`, { method: "PUT", ...jsonBody(planBody(plan)) });

export const flags = (r: Report | null): Result[] => (r ? r.results.filter((x) => x.status === "fail") : []);

/** One key per flag, so a click can be remembered across re-checks. */
export const flagKey = (x: Result) =>
  [x.rule_id, x.element.kind, x.element.floor ?? "", x.element.room ?? "", x.element.wall ?? "", x.element.side ?? ""].join("|");

/** Rooms on this floor that have a flag of their own (room rules or a wall in a setback). */
export function flaggedRooms(r: Report | null, level: number): Set<string> {
  const out = new Set<string>();
  for (const x of flags(r)) if (x.element.room && x.element.floor === level) out.add(x.element.room);
  return out;
}

/** Walls to draw red on this floor: end points in feet and a short label with the clause. */
export function redWalls(r: Report | null, level: number): { key: string; points: [number, number][]; label: string }[] {
  return flags(r)
    .filter((x) => x.element.kind === "wall" && x.element.floor === level && x.element.points)
    .map((x) => ({ key: flagKey(x), points: x.element.points!, label: `${x.title} · ${clauseShort(x)}` }));
}

export function clauseShort(x: Pick<Result, "clause" | "assumed">): string {
  if (x.assumed) return "assumed";
  return x.clause ? `cl. ${x.clause}` : "";
}

const UNIT: Record<string, string> = { ft: "ft", sq_ft: "sq ft", in: "in", storeys: "storeys", count: "", percent: "%" };
export function fmtValue(v: number | null, unit: string): string {
  if (v === null) return "–";
  const n = Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v).toLocaleString("en-US")
    : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const u = unit === "storeys" && v === 1 ? "storey" : UNIT[unit] ?? unit;
  return u ? `${n} ${u}` : n;
}

/** Results grouped by category, flags first inside each group. */
export function byCategory(r: Report): [string, Result[]][] {
  const order = ["plot", "setbacks", "coverage", "height", "rooms", "ventilation", "stairs", "parking"];
  const m = new Map<string, Result[]>();
  for (const x of r.results) {
    const c = x.category ?? "other";
    if (!m.has(c)) m.set(c, []);
    m.get(c)!.push(x);
  }
  return [...m.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

export const CATEGORY_LABEL: Record<string, string> = {
  plot: "Plot", setbacks: "Setbacks", coverage: "Coverage and FAR", height: "Height and storeys",
  rooms: "Room sizes and heights", ventilation: "Windows and ventilation", stairs: "Stair", parking: "Parking",
};
