// The buildable envelope from the API (api/app/geometry/envelope.py), and small helpers the
// canvas and the panel use.

import { api, jsonBody } from "../api";
import { toSiteJson, type EditorState } from "../plot/site";
import type { Pt } from "../plot/geometry";

export type PointFt = { x_ft: number; y_ft: number };
export type Envelope = {
  plot_area_sqft: number;
  plot_area_sqyd: number;
  sides: { index: number; role: "front" | "rear" | "side"; tag: string; setback_ft: number; rules: string[]; reasons: string[] }[];
  chamfers: { corner: number; length_ft: number; rule: string }[];
  buildable: { area_sqft: number; polygons: { outer: PointFt[]; holes: PointFt[][] }[] };
  coverage_pct: number | null;
  coverage_cap_sqft: number | null;
  far: number | null;
  far_total_sqft: number | null;
  height_max_ft: number | null;
  allowed_floors: number;
  floors: { level: number; name: string; max_covered_sqft: number; limited_by: "setbacks" | "coverage" | "far" }[];
  rules_used: string[];
  needs_check: string[];
  assumed: string[];
  notes: string[];
  signoff: string;
};

export const checkEnvelope = (s: EditorState, signal?: AbortSignal) =>
  api<{ envelope: Envelope }>("/api/envelope/check", { method: "POST", ...jsonBody(toSiteJson(s)), signal });
export const loadEnvelope = (projectId: string) => api<{ envelope: Envelope | null }>(`/api/projects/${projectId}/envelope`);
export const saveEnvelope = (projectId: string) =>
  api<{ envelope: Envelope }>(`/api/projects/${projectId}/envelope`, { method: "POST" });

/** Buildable outlines as point lists in feet (holes are drawn the same way, dashed). */
export function outlines(env: Envelope | null): Pt[][] {
  if (!env) return [];
  const out: Pt[][] = [];
  for (const poly of env.buildable.polygons) {
    out.push(poly.outer.map((p) => ({ x: p.x_ft, y: p.y_ft })));
    for (const h of poly.holes) out.push(h.map((p) => ({ x: p.x_ft, y: p.y_ft })));
  }
  return out;
}

export const LIMIT_LABEL: Record<Envelope["floors"][number]["limited_by"], string> = {
  setbacks: "setbacks",
  coverage: "coverage",
  far: "FAR",
};

/** "Ground + 2" style label for the number of floors. */
export function floorsLabel(n: number): string {
  if (n <= 0) return "No floors allowed";
  if (n === 1) return "Ground only";
  return `Ground + ${n - 1} (${n} floors)`;
}
