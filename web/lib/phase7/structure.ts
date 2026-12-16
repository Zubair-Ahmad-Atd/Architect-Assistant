// Phase 7: the structure answer from POST /api/projects/{id}/structure, and helpers for the
// grid layer on the plan board, the Structure step and the printable structure sheet.

import { api, jsonBody } from "../api";
import { planBody, type Plan } from "../phase5/plan";

export type GridLine = { label: string; at_ft: number; on_wall: boolean; wall_ft: number };
export type Flag = { code: string; severity: "engineer" | "warning" | "info"; element: string; text: string };

export type ColumnSize = {
  b_in: number; h_in: number; capacity_kips: number; design_kips: number; bars: string; steel_sqin: number; ok: boolean;
};
export type Footing = {
  side_ft: number; thick_in: number; area_sqft: number; service_kips: number; soil_psf: number; bars: string; steel_sqin: number;
};
export type Column = {
  id: string; mark: string; x_ft: number; y_ft: number; kind: "corner" | "edge" | "interior";
  levels: number[]; inside_rooms: string[]; pu_kips: number; pu_kips_without_later?: number;
  pu_by_storey: { level: number; name: string; kips: number }[];
  trib_sqft: Record<string, number>; service_kips: number; size: ColumnSize; footing: Footing;
};
export type SlabLoad = {
  over_level: number; name: string; storey_name: string; floor_sqft: number; roof_sqft: number;
  slab_psf: number; walls_psf: number; floor_dead_psf: number; roof_dead_psf: number;
  outside_wall_ft: number; outside_wall_lb_ft: number; parapet_ft: number; parapet_lb_ft: number; solar_psf: number;
  live_floor_psf: number; live_roof_psf: number; beams_kips: number;
  point_loads: { what: string; kind: string; lb: number; x_ft: number; y_ft: number }[];
  factored_kips: number; columns: number; storey_total_kips: number;
};
export type Structure = {
  notice: string;
  inputs: {
    floors: string[]; future_floor: boolean; bearing_tsf: number; bearing_source: string; bearing_presumed: boolean;
    allowable_psf: number; water_table_ft: number | null; seismic_zone: string | null; fc_psi: number; fy_psi: number;
    footing_depth_ft: number;
    services: { overhead_tank_gal: number; solar_kw: number; generator_kva: number; generator_on_roof: boolean };
  };
  grid: {
    x_lines: GridLine[]; y_lines: GridLine[]; bays_x_ft: number[]; bays_y_ft: number[];
    columns: { id: string; x_ft: number; y_ft: number; levels: number[]; kind: string }[]; levels: number[];
    core: { weakest_side: { index: number; tag: string; faces: string; total: number }; ok: boolean | null; text: string;
      rooms: { id: string; type: string; level: number; on_weak_side: boolean }[] } | null;
  };
  columns: Column[];
  column_schedule: { mark: string; b_in: number; h_in: number; bars: string; ties: string; columns: string[] }[];
  beams: { line: string; between: string; span_ft: number; width_in: number; depth_in: number }[];
  beam_schedule: { mark: string; width_in: number; depth_in: number; max_span_ft: number; count: number; beams: string[] }[];
  slab: { thick_in: number; panel: string | null; rule: string };
  loads_per_floor: SlabLoad[];
  foundation: { type: string; depth_ft: number; footing_area_sqft: number; ground_floor_sqft: number; ratio: number };
  totals: { base_kips: number; base_kips_without_later: number };
  flags: Flag[];
  assumptions: string[];
  plan_source?: "saved" | "sent";
  computed_at?: string;
  saved?: boolean;
};

export type StructureBody = { plan?: Plan | null; future_floor?: boolean; generator_on_roof?: boolean; save?: boolean };

export function runStructure(projectId: string, body: StructureBody, signal?: AbortSignal): Promise<Structure> {
  const b: Record<string, unknown> = {};
  if (body.plan) b.plan = planBody(body.plan);
  if (body.future_floor !== undefined) b.future_floor = body.future_floor;
  if (body.generator_on_roof) b.generator_on_roof = true;
  if (body.save) b.save = true;
  return api<Structure>(`/api/projects/${projectId}/structure`, { method: "POST", ...jsonBody(b), signal });
}

export const loadStructure = (projectId: string) =>
  api<{ structure: Structure | null; notice: string }>(`/api/projects/${projectId}/structure`);

// ---------------------------------------------------------------- helpers (tested)
/** Columns standing in this storey. */
export function columnsOn(s: Structure, level: number): Column[] {
  return s.columns.filter((c) => c.levels.includes(level));
}

/** Pu of a column in one storey (kips), or null if it does not reach it. */
export function loadAt(c: Column, level: number): number | null {
  return c.pu_by_storey.find((p) => p.level === level)?.kips ?? null;
}

export const kips = (v: number) => `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })} k`;
export const sizeText = (c: { b_in: number; h_in: number }) => `${c.b_in} × ${c.h_in} in`;
export const footingText = (f: Footing) => `${f.side_ft} × ${f.side_ft} ft × ${f.thick_in} in`;

export const SEVERITY_LABEL: Record<Flag["severity"], string> = {
  engineer: "For the engineer", warning: "Check", info: "Note",
};

export function flagsBySeverity(s: Structure): Record<Flag["severity"], Flag[]> {
  const out: Record<Flag["severity"], Flag[]> = { engineer: [], warning: [], info: [] };
  for (const f of s.flags) out[f.severity].push(f);
  return out;
}

/** Grid lines and column squares for one storey, ready to draw. Size in feet from inches. */
export function gridDrawing(s: Structure, level: number) {
  const xs = s.grid.x_lines, ys = s.grid.y_lines;
  const x0 = xs[0]?.at_ft ?? 0, x1 = xs[xs.length - 1]?.at_ft ?? 0;
  const y0 = ys[0]?.at_ft ?? 0, y1 = ys[ys.length - 1]?.at_ft ?? 0;
  return {
    extent: { x0, x1, y0, y1 },
    lines: [
      ...xs.map((g) => ({ label: g.label, onWall: g.on_wall, axis: "x" as const, a: [g.at_ft, y0] as [number, number], b: [g.at_ft, y1] as [number, number] })),
      ...ys.map((g) => ({ label: g.label, onWall: g.on_wall, axis: "y" as const, a: [x0, g.at_ft] as [number, number], b: [x1, g.at_ft] as [number, number] })),
    ],
    columns: columnsOn(s, level).map((c) => ({
      id: c.id, mark: c.mark, x: c.x_ft, y: c.y_ft, wFt: c.size.b_in / 12, hFt: c.size.h_in / 12,
      kips: loadAt(c, level) ?? 0, warn: c.inside_rooms.length > 0,
    })),
  };
}

/** The printed sheet's pages. Every page carries the engineer notice (the demo check). */
export const SHEET_PAGES = [
  { key: "grid", title: "Column grid and summary" },
  { key: "columns", title: "Column sizes and loads" },
  { key: "loads", title: "Load per floor" },
  { key: "foundation", title: "Beams, slab and foundation" },
  { key: "flags", title: "Flags for the engineer and sign-off" },
] as const;

export function sheetPages(s: Structure) {
  return SHEET_PAGES.map((p, i) => ({ ...p, number: i + 1, of: SHEET_PAGES.length, notice: s.notice }));
}
