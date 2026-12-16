// Needs, Floors, Budget and style steps: types, API calls and small pure helpers
// (api/app/brief). The server works out the room list; the page only shows it.

import { api, ApiError, jsonBody } from "../api";

export type Use = "family" | "parents" | "rental";
export type Extra =
  | "drawing" | "dining" | "tv_lounge" | "prayer" | "study" | "servant" | "store" | "laundry" | "guest";
export type StyleName = "modern" | "traditional" | "mixed";

export type Household = {
  members: number | null;
  elderly: boolean;
  disabled: boolean;
  cars: number | null;
  floor_later: boolean;
};
export type FloorNeed = { level: number; use: Use; bedrooms: number; extras: Extra[] };
export type StyleChoice = {
  style: StyleName | null;
  materials: string[];
  colours: string[];
  photo_file_id: string | null;
  tags_from_photo: boolean;
  tags_confirmed: boolean;
};
export type Brief = {
  household: Household;
  floors: FloorNeed[];
  budget_pkr: number | null;
  style: StyleChoice;
  text: string | null;
};

export type Room = {
  id: string; level: number; type: string; name: string; width_ft: number; length_ft: number;
  area_sqft: number; why: string;
};
export type RoomFloor = {
  level: number; name: string; use: Use; use_label: string; rooms: Room[]; rooms_sqft: number;
  with_walls_sqft: number; max_covered_sqft: number | null; fits: boolean | null;
};
export type Rooms = {
  floors: RoomFloor[];
  features: { key: string; label: string; note: string }[];
  warnings: string[];
  total_rooms: number;
  total_with_walls_sqft: number;
  assumption: string;
};
export type FloorLimit = {
  known: boolean; allowed: number; rules_allow: number | null; app_max: number; rule_id: string | null;
  clause: string | null; page: number | null; assumed: boolean; plot_area_sqyd: number | null;
  max_covered_sqft: number[]; text: string;
};
export type Refusal = {
  reason: string; asked: number; floor_later: boolean; allowed: number;
  rule_id: string | null; clause: string | null; page: number | null;
};
export type Options = {
  uses: Record<Use, string>;
  extras: Record<Extra, string>;
  materials: string[];
  colours: string[];
  styles: Record<StyleName, string>;
  max_floors: number;
};
export type BriefAnswer = {
  brief: Brief;
  saved: boolean;
  saved_at: string | null;
  rooms: Rooms;
  floor_limit: FloorLimit;
  too_many_floors: Refusal | null;
  options: Options;
  reader: "text" | "llm";
};
export type Question = { field: string; question: string };
export type ReadAnswer = BriefAnswer & { questions: Question[]; warnings: string[]; method: "text" | "llm" };
export type StyleTags = { style: StyleName | null; materials: string[]; colours: string[] };
export type StyleRead = { file_id: string; tags: StyleTags; method: "colours" | "llm"; message: string };

const base = (id: string) => `/api/projects/${id}`;

export const loadBrief = (id: string) => api<BriefAnswer>(`${base(id)}/brief`);
export const previewRooms = (id: string, b: Brief) =>
  api<BriefAnswer>(`${base(id)}/brief/rooms`, { method: "POST", ...jsonBody(b) });
export const saveBrief = (id: string, b: Brief) =>
  api<BriefAnswer>(`${base(id)}/brief`, { method: "PUT", ...jsonBody(b) });
export const readText = (id: string, text: string, current: Brief | null) =>
  api<ReadAnswer>(`${base(id)}/brief/read`, { method: "POST", ...jsonBody({ text, base: current }) });
export const readPhoto = (id: string, fileId: string) =>
  api<StyleRead>(`${base(id)}/style/read`, { method: "POST", ...jsonBody({ file_id: fileId }) });

export const PHOTO_ACCEPT = "image/png,image/jpeg";

export async function uploadPhoto(id: string, file: File): Promise<{ id: string; name: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", "style_photo");
  const res = await fetch(`${base(id)}/files`, { method: "POST", body: form, credentials: "same-origin" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, (body && typeof body.detail === "string") ? body.detail : `Upload failed (${res.status})`);
  return body;
}

// ------------------------------------------------------------------ pure helpers (tested)
export const DEFAULT_BEDROOMS: Record<Use, number> = { family: 3, parents: 2, rental: 2 };
export const FLOOR_NAMES = ["Ground floor", "First floor", "Second floor", "Third floor"];
export const floorName = (level: number) => FLOOR_NAMES[level] ?? `Floor ${level}`;

/** How many floors may be planned now: the rules (and the app's 4), minus one if a floor is added later. */
export function maxFloorsNow(limit: FloorLimit, b: Brief): number {
  return Math.max(1, limit.allowed - (b.household.floor_later ? 1 : 0));
}

/** The words shown when the user tries to go past the limit (same wording idea as the server). */
export function limitMessage(limit: FloorLimit, b: Brief): string {
  const n = limit.rules_allow ?? limit.allowed;
  const cite = limit.clause ? `KBTPR 2002 clause ${limit.clause}${limit.page ? `, page ${limit.page}` : ""}` : "the rule pack";
  const later = b.household.floor_later ? " One floor is kept for later, so one fewer can be built now." : "";
  if (limit.rules_allow != null && limit.rules_allow > limit.app_max && limit.allowed === limit.app_max) {
    return `This app plans up to ${limit.app_max} floors.${later}`;
  }
  return `Karachi rules allow at most ${n} floor${n === 1 ? "" : "s"} on this plot (${cite}).${later}`;
}

/** Add floors on top (new ones: family, usual bedrooms) or remove from the top. */
export function setFloorCount(b: Brief, n: number): Brief {
  const floors = b.floors.slice(0, n);
  for (let lv = floors.length; lv < n; lv++) {
    floors.push({ level: lv, use: "family", bedrooms: DEFAULT_BEDROOMS.family, extras: [] });
  }
  return { ...b, floors };
}

export function setFloor(b: Brief, level: number, patch: Partial<FloorNeed>): Brief {
  return { ...b, floors: b.floors.map((f) => (f.level === level ? { ...f, ...patch } : f)) };
}

export function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 30000000 -> "3 crore", 7500000 -> "75 lakh", 25500000 -> "2.55 crore". */
export function rupeesInWords(n: number | null): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "";
  const trim = (x: number) => String(Math.round(x * 100) / 100);
  if (n >= 1e7) return `${trim(n / 1e7)} crore`;
  if (n >= 1e5) return `${trim(n / 1e5)} lakh`;
  return n.toLocaleString("en-PK");
}

/** "3 crore", "75 lakh", "2,50,00,000", "25000000" -> rupees; null if it can't be read. */
export function parseRupees(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/,/g, "").replace(/^rs\.?\s*/, "").replace(/^pkr\s*/, "");
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(crore|cr|karor|lakh|lac|lakhs|lacs|million|m)?$/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const unit = m[2] ?? "";
  const mult = unit.startsWith("cr") || unit === "karor" ? 1e7 : unit.startsWith("la") ? 1e5 : unit.startsWith("m") ? 1e6 : 1;
  return Math.round(v * mult);
}

/** Apply style tags from a photo; they still need the user's confirm tick. */
export function applyTags(s: StyleChoice, fileId: string, tags: StyleTags): StyleChoice {
  return {
    ...s,
    style: tags.style ?? s.style,
    materials: tags.materials.length ? tags.materials : s.materials,
    colours: tags.colours.length ? tags.colours : s.colours,
    photo_file_id: fileId,
    tags_from_photo: true,
    tags_confirmed: false,
  };
}

/** What still blocks saving, in plain words (the server checks again). */
export function saveProblems(b: Brief, limit: FloorLimit | null): string[] {
  const out: string[] = [];
  if (limit && !limit.known) out.push("Draw and save the plot first, so the floors can be checked.");
  if (limit && limit.known && b.floors.length + (b.household.floor_later ? 1 : 0) > limit.allowed) {
    out.push(limitMessage(limit, b));
  }
  if (b.style.tags_from_photo && !b.style.tags_confirmed) out.push("Confirm the style tags from the photo.");
  if (b.budget_pkr != null && (b.budget_pkr < 100_000 || b.budget_pkr > 100_000_000_000)) {
    out.push("The budget must be between 1 lakh and 10,000 crore.");
  }
  return out;
}
