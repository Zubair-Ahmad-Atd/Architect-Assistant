// Ground and services steps: types and API calls (api/app/ground, api/app/services, api/app/storage).

import { api, ApiError, jsonBody } from "../api";

export type SoilType = "rock" | "gravel" | "sand" | "silt" | "clay" | "fill" | "unknown";

export type Ground = {
  source: "list" | "report";
  soil_type?: SoilType | null;
  bearing_tsf?: number | null;
  water_table_ft?: number | null;
  water_table_not_found: boolean;
  soil_report_file_id?: string | null;
  numbers_confirmed: boolean;
  seismic_zone?: string | null;
};

export type FileInfo = { id: string; kind: string; name: string; content_type: string; size_bytes: number };

export type GroundAnswer = {
  ground: Ground | null;
  city: string;
  seismic_zone: string | null;
  seismic_note: string;
  soil_types: { key: SoilType; label: string; typical_tsf: string }[];
  report_file: FileInfo | null;
};

export type Reading = {
  bearing_tsf: number | null;
  water_table_ft: number | null;
  water_table_not_found: boolean;
  method: "text" | "llm" | "none";
  bearing_candidates_tsf: number[];
  water_candidates_ft: number[];
  snippets: string[];
  soil_type_hint: SoilType | null;
  needs_user: boolean;
  message: string;
};

export const MAX_UPLOAD_MB = 10;
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

export const loadGround = (projectId: string) => api<GroundAnswer>(`/api/projects/${projectId}/ground`);

/** Only the fields the API accepts (seismic zone comes from the city, never from here). */
export function groundBody(g: Ground) {
  const body: Record<string, unknown> = {
    source: g.source,
    water_table_not_found: g.water_table_not_found,
    numbers_confirmed: g.source === "report" ? g.numbers_confirmed : false,
  };
  if (g.soil_type) body.soil_type = g.soil_type;
  if (isNum(g.bearing_tsf)) body.bearing_tsf = g.bearing_tsf;
  if (isNum(g.water_table_ft) && !g.water_table_not_found) body.water_table_ft = g.water_table_ft;
  if (g.source === "report" && g.soil_report_file_id) body.soil_report_file_id = g.soil_report_file_id;
  return body;
}

export const saveGround = (projectId: string, g: Ground) =>
  api<GroundAnswer>(`/api/projects/${projectId}/ground`, { method: "PUT", ...jsonBody(groundBody(g)) });

/** Checks in the browser first (the server checks again, by the file's bytes). */
export function fileProblem(f: File): string | null {
  if (f.size > MAX_UPLOAD_MB * 1024 * 1024) return `The file is larger than ${MAX_UPLOAD_MB} MB.`;
  if (!/\.(pdf|jpe?g|png)$/i.test(f.name)) return "Only PDF, JPG or PNG files.";
  return null;
}

export async function uploadReport(projectId: string, f: File): Promise<{ file: FileInfo; reading: Reading }> {
  const problem = fileProblem(f);
  if (problem) throw new ApiError(415, problem);
  const form = new FormData();
  form.append("file", f);
  return api(`/api/projects/${projectId}/ground/report`, { method: "POST", body: form });
}

export const downloadLink = (fileId: string) => api<{ url: string; expires_at: number }>(`/api/files/${fileId}/link`);

/** The numbers from a reading, ready for the form. The user still has to tick "confirm". */
export function fromReading(g: Ground, r: Reading, fileId: string): Ground {
  return {
    ...g,
    source: "report",
    soil_report_file_id: fileId,
    bearing_tsf: r.bearing_tsf,
    water_table_ft: r.water_table_ft,
    water_table_not_found: r.water_table_not_found,
    soil_type: g.soil_type ?? r.soil_type_hint ?? null,
    numbers_confirmed: false,
  };
}

// ---------------------------------------------------------------- services
export type Services = {
  overhead_tank_gal?: number | null;
  underground_tank_gal?: number | null;
  boring: boolean;
  boring_depth_ft?: number | null;
  solar_kw?: number | null;
  generator_kva?: number | null;
  ups: boolean;
  ups_kva?: number | null;
};

export const emptyServices = (): Services => ({ boring: false, ups: false });

export function servicesBody(s: Services) {
  const body: Record<string, unknown> = { boring: s.boring, ups: s.ups };
  if (isNum(s.overhead_tank_gal)) body.overhead_tank_gal = Math.round(s.overhead_tank_gal);
  if (isNum(s.underground_tank_gal)) body.underground_tank_gal = Math.round(s.underground_tank_gal);
  if (s.boring && isNum(s.boring_depth_ft)) body.boring_depth_ft = s.boring_depth_ft;
  if (isNum(s.solar_kw)) body.solar_kw = s.solar_kw;
  if (isNum(s.generator_kva)) body.generator_kva = s.generator_kva;
  if (s.ups && isNum(s.ups_kva)) body.ups_kva = s.ups_kva;
  return body;
}

export const loadServices = (projectId: string) =>
  api<{ services: Services | null; notes: string[] }>(`/api/projects/${projectId}/services`);
export const saveServices = (projectId: string, s: Services) =>
  api<{ services: Services; notes: string[] }>(`/api/projects/${projectId}/services`, { method: "PUT", ...jsonBody(servicesBody(s)) });

export function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Number input value -> number or null (empty box). */
export const numOrNull = (v: string): number | null => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
