// Requirements: the floor-by-floor wish list (api/app/requirements).
//   1. how many floors and basements, 2. what each floor is for, 3. the spaces on each floor,
//   4. people and machines on each floor.
// The server keeps the catalogue (uses, spaces, machines) and works out the summary; this file has
// the types, API calls, and small pure helpers, including the plain-text readers.

import { api, jsonBody } from "../api";

// ---------------------------------------------------------------- types
export type CatSpace = {
  key: string; name: string; area_sqft: number; count: number; on: boolean; unit: string; synonyms: string[];
};
export type CatMachine = {
  key: string; name: string; weight_kg: number; power_kw: number; count: number; synonyms: string[];
};
export type CatUse = {
  key: string; name: string; icon: string; live_load_psf: number; sqft_per_person: number;
  synonyms: string[]; spaces: CatSpace[]; machines: CatMachine[];
};
export type Catalogue = { version: number; note: string; circulation_factor: number; uses: CatUse[] };

export type Space = { key: string | null; name: string; count: number; area_sqft: number; unit: string };
export type Machine = { key: string | null; name: string; count: number; weight_kg: number; power_kw: number };
export type People = { regular: number | null; peak: number | null };
export type Floor = {
  level: number; use: string | null; use_name: string; spaces: Space[]; notes: string;
  people: People; machines: Machine[]; load_notes: string;
};
/** What matters most when rooms are placed, each 0 (does not matter) to 5 (very important). */
export type Priorities = { sun: number; air: number; quiet: number; privacy: number; view: number; cost: number };
export const DEFAULT_PRIORITIES: Priorities = { sun: 3, air: 3, quiet: 3, privacy: 3, view: 2, cost: 3 };
export type Requirements = {
  version: number; basements: number; floors_above: number; description: string; floors: Floor[];
  priorities?: Priorities;   // older saved requirements have none; the server fills the defaults
};
export type FloorSummary = {
  level: number; name: string; use: string | null; use_label: string | null; spaces: number;
  net_sqft: number; gross_sqft: number; available_sqft: number | null;
  people_regular: number | null; people_peak: number | null; people_usual_max: number | null;
  machine_weight_kg: number; machine_power_kw: number; machine_psf: number | null;
  live_load_psf: number | null; heavy_items: string[]; notes: string[];
};
export type Summary = {
  floors: FloorSummary[]; total_floors: number; gross_sqft: number; people_peak: number;
  machine_power_kw: number; complete: boolean; note: string;
};
export type RulesAdvice = {
  known: boolean; text: string; over: boolean; rules_allow?: number | null; plot_area_sqyd?: number | null;
};
export type Answer = {
  requirements: Requirements; saved: boolean; saved_at: string | null; summary: Summary; rules: RulesAdvice;
};

export const MAX_FLOORS_ABOVE = 80;
export const MAX_BASEMENTS = 5;

// ---------------------------------------------------------------- API
const base = (id: string) => `/api/projects/${id}/requirements`;
export const loadCatalogue = () => api<Catalogue>("/api/requirements/catalogue");
export const loadRequirements = (id: string) => api<Answer>(base(id));
export const saveRequirements = (id: string, r: Requirements) =>
  api<Answer>(base(id), { method: "PUT", ...jsonBody(r) });
export const previewSummary = (id: string, r: Requirements) =>
  api<Answer>(`${base(id)}/summary`, { method: "POST", ...jsonBody(r) });

// ---------------------------------------------------------------- names and colours
export function floorName(level: number): string {
  if (level < 0) return `Basement ${-level}`;
  if (level === 0) return "Ground floor";
  const t = level % 100;
  const suffix = t >= 10 && t <= 20 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[level % 10] ?? "th";
  return `${level}${suffix} floor`;
}
export const shortName = (level: number) => (level < 0 ? `B${-level}` : level === 0 ? "G" : String(level));

// One colour per use for the building stack picture (soft fills, dark text).
export const USE_COLOURS: Record<string, string> = {
  parking: "#d9dde3", house: "#f6dcc4", apartments: "#f3cfa9", software_house: "#cfe0f7", office: "#dfe4f2",
  clinic: "#d3efe6", retail: "#fbe3a8", restaurant: "#f7c9c0", school: "#e3d7f4", gym: "#c9ecf2",
  banquet: "#f8d1e5", hotel: "#efe1cf", warehouse: "#e2dccf", factory: "#d8d2c7", mosque: "#d6ecd0",
  other: "#ececec",
};
export const useColour = (key: string | null) => (key ? USE_COLOURS[key] ?? "#ececec" : "#ffffff");

export const useOf = (cat: Catalogue, key: string | null) => (key ? cat.uses.find((u) => u.key === key) ?? null : null);
export function useLabel(cat: Catalogue, f: Floor): string {
  const u = useOf(cat, f.use);
  if (!u) return "Not chosen yet";
  return f.use === "other" ? f.use_name || "Something else" : u.name;
}

// ---------------------------------------------------------------- building shape
export function blankFloor(level: number): Floor {
  return { level, use: null, use_name: "", spaces: [], notes: "", people: { regular: null, peak: null }, machines: [], load_notes: "" };
}

export function blankRequirements(): Requirements {
  return {
    version: 1, basements: 0, floors_above: 1, description: "", floors: [blankFloor(0)],
    priorities: { ...DEFAULT_PRIORITIES },
  };
}

/** Change the number of floors/basements. Floors that stay keep everything they had. */
export function setShape(r: Requirements, floorsAbove: number, basements: number): Requirements {
  const fa = clamp(Math.round(floorsAbove), 1, MAX_FLOORS_ABOVE);
  const b = clamp(Math.round(basements), 0, MAX_BASEMENTS);
  const byLevel = new Map(r.floors.map((f) => [f.level, f]));
  const floors: Floor[] = [];
  for (let lv = -b; lv < fa; lv++) floors.push(byLevel.get(lv) ?? blankFloor(lv));
  return { ...r, floors_above: fa, basements: b, floors };
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The default spaces of a use: the ones ticked in the catalogue, with their usual counts. */
export function defaultSpaces(use: CatUse | null): Space[] {
  if (!use) return [];
  return use.spaces.filter((s) => s.on && s.count > 0).map((s) => fromCatSpace(s));
}
export const fromCatSpace = (s: CatSpace, count?: number): Space =>
  ({ key: s.key, name: s.name, count: count ?? (s.count || 1), area_sqft: s.area_sqft, unit: s.unit });
export const fromCatMachine = (m: CatMachine, count?: number): Machine =>
  ({ key: m.key, name: m.name, count: count ?? (m.count || 1), weight_kg: m.weight_kg, power_kw: m.power_kw });

/** Set a floor's use. A new use brings its usual spaces; machines of the old use are cleared. */
export function setUse(cat: Catalogue, r: Requirements, level: number, useKey: string | null, useName = ""): Requirements {
  return mapFloor(r, level, (f) => {
    if (f.use === useKey) return { ...f, use_name: useKey === "other" ? useName || f.use_name : "" };
    const u = useOf(cat, useKey);
    return { ...f, use: useKey, use_name: useKey === "other" ? useName : "", spaces: defaultSpaces(u), machines: [] };
  });
}

export function mapFloor(r: Requirements, level: number, fn: (f: Floor) => Floor): Requirements {
  return { ...r, floors: r.floors.map((f) => (f.level === level ? fn(f) : f)) };
}

/** Copy one floor's use, spaces, people and machines to other floors (their levels stay). */
export function copyFloor(r: Requirements, from: number, to: number[]): Requirements {
  const src = r.floors.find((f) => f.level === from);
  if (!src) return r;
  const targets = new Set(to.filter((lv) => lv !== from));
  return {
    ...r,
    floors: r.floors.map((f) => (targets.has(f.level) ? { ...structuredClone(src), level: f.level } : f)),
  };
}
export const levelsAbove = (r: Requirements, level: number) => r.floors.filter((f) => f.level > level).map((f) => f.level);

// ---------------------------------------------------------------- spaces and machines
export function upsertSpace(list: Space[], s: Space): Space[] {
  const i = list.findIndex((x) => (s.key ? x.key === s.key : !x.key && x.name.toLowerCase() === s.name.toLowerCase()));
  if (i < 0) return [...list, s];
  const next = [...list];
  next[i] = { ...next[i], count: next[i].count + s.count };
  return next;
}
export function upsertMachine(list: Machine[], m: Machine): Machine[] {
  const i = list.findIndex((x) => (m.key ? x.key === m.key : !x.key && x.name.toLowerCase() === m.name.toLowerCase()));
  if (i < 0) return [...list, m];
  const next = [...list];
  next[i] = { ...next[i], count: next[i].count + m.count };
  return next;
}

/** Every space in the catalogue once (by key), the floor's own use first, for the "Add a space" list. */
export function allSpaces(cat: Catalogue, first: string | null): { use: CatUse; spaces: CatSpace[] }[] {
  const seen = new Set<string>();
  const order = [...cat.uses].sort((a, b) => (a.key === first ? -1 : b.key === first ? 1 : 0));
  return order.map((u) => ({ use: u, spaces: u.spaces.filter((s) => (seen.has(s.key) ? false : (seen.add(s.key), true))) }))
    .filter((g) => g.spaces.length > 0);
}
export function allMachines(cat: Catalogue, first: string | null): { use: CatUse; machines: CatMachine[] }[] {
  const seen = new Set<string>();
  const order = [...cat.uses].sort((a, b) => (a.key === first ? -1 : b.key === first ? 1 : 0));
  return order.map((u) => ({ use: u, machines: u.machines.filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true))) }))
    .filter((g) => g.machines.length > 0);
}
export function findCatSpace(cat: Catalogue, key: string): CatSpace | null {
  for (const u of cat.uses) for (const s of u.spaces) if (s.key === key) return s;
  return null;
}
export function findCatMachine(cat: Catalogue, key: string): CatMachine | null {
  for (const u of cat.uses) for (const m of u.machines) if (m.key === key) return m;
  return null;
}

/** How far each floor has got: use chosen, spaces given, people given. */
export function progress(f: Floor) {
  return { use: f.use != null, spaces: f.spaces.some((s) => s.count > 0), load: f.people.regular != null || f.people.peak != null };
}

export function saveProblems(r: Requirements): string[] {
  const out: string[] = [];
  for (const f of r.floors) {
    if (f.use === "other" && !f.use_name.trim()) out.push(`${floorName(f.level)}: write what the floor is for.`);
    const p = f.people;
    if (p.regular != null && p.peak != null && p.peak < p.regular)
      out.push(`${floorName(f.level)}: the busiest-time number cannot be less than the normal-day number.`);
  }
  return out;
}

// ---------------------------------------------------------------- plain-text readers
// English and Roman Urdu. They only fill the form; the owner checks it.

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, a: 1, an: 1, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, che: 6,
  saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10, bees: 20,
};
const ORDINAL: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  pehli: 1, pehla: 1, doosri: 2, dusri: 2, doosra: 2, teesri: 3, teesra: 3, chothi: 4, chauthi: 4,
};

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A whole-word match; a plain plural ("racks", "washrooms") counts too.
const has = (text: string, word: string) => new RegExp(`(^|[^a-z0-9])${escapeRe(word)}(s|es)?([^a-z0-9]|$)`).test(text);

/** The use named in a piece of text: the longest matching synonym or name wins. */
export function findUse(cat: Catalogue, text: string): CatUse | null {
  const t = norm(text);
  let best: { u: CatUse; len: number } | null = null;
  for (const u of cat.uses) {
    for (const w of [u.name.toLowerCase(), ...u.synonyms]) {
      const ww = norm(w);
      if (ww && has(t, ww) && (!best || ww.length > best.len)) best = { u, len: ww.length };
    }
  }
  return best?.u ?? null;
}

function levelToken(tok: string): number | null {
  const t = tok.trim();
  if (/^(ground|gf|g|neeche|nichli|zameeni)$/.test(t)) return 0;
  if (t in ORDINAL) return ORDINAL[t];
  const m = t.match(/^(\d{1,2})(st|nd|rd|th)?$/);
  return m ? Number(m[1]) : null;
}

export type BuildingRead = { floors_above: number | null; basements: number | null; uses: Map<number, { use: string; name: string }> };

/**
 * "Basement parking, ground floor shops, 1st floor software house, 2nd floor clinic, 3rd to 10th flats"
 * -> 2 basements? no: 1 basement, 11 floors above, and a use per level. "G+5" or "6 floors" set the count.
 */
export function readBuildingText(cat: Catalogue, text: string): BuildingRead {
  const t = norm(text);
  const uses = new Map<number, { use: string; name: string }>();
  let floorsAbove: number | null = null;
  let basements: number | null = null;

  const gplus = t.match(/\bg\s*\+\s*(\d{1,2})\b/);
  if (gplus) floorsAbove = Number(gplus[1]) + 1;
  const count = t.match(/\b(\d{1,2})\s*(floors|storeys|stories|manzil[ae]?|manzila|story|storey)\b/);
  if (!floorsAbove && count) floorsAbove = Number(count[1]);
  const bcount = t.match(/\b(\d)\s*basements?\b/);
  if (bcount) basements = Number(bcount[1]);

  const pieces = t.split(/[,;\n]|\.\s|\band\b|\baur\b/).map((p) => p.trim()).filter(Boolean);
  let top = -Infinity;
  const pending: { from: number; use: CatUse; label: string }[] = [];
  for (const p of pieces) {
    const use = findUse(cat, p);
    if (!use) continue;
    const label = use.key === "other" ? p : use.name;
    const range = p.match(/\b(\w+?)(?:st|nd|rd|th)?(?:\s+floor)?(?:\s+(?:to|se|till|tak)\s+|\s*-\s*)(\w+?)(?:st|nd|rd|th)?\b/);
    let levels: number[] = [];
    if (/\bbasement\b|\btehkhana\b/.test(p)) {
      const bn = p.match(/\bbasement\s*(\d)\b/);
      const lv = -(bn ? Number(bn[1]) : 1);
      levels = [lv];
      basements = Math.max(basements ?? 0, -lv);
    } else if (range && levelToken(range[1]) != null && levelToken(range[2]) != null) {
      const a = levelToken(range[1])!, b = levelToken(range[2])!;
      for (let lv = Math.min(a, b); lv <= Math.max(a, b); lv++) levels.push(lv);
    } else if (/\b(above|upar|upper floors|rest|baqi|remaining|all other)\b/.test(p)) {
      pending.push({ from: top + 1, use, label });
      continue;
    } else {
      const words = p.split(" ");
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const next = words[i + 1] ?? "";
        const prev = words[i - 1] ?? "";
        const isFloorWord = /^(floor|flr|manzil|manzila|level)$/.test(next) || /^(floor|level)$/.test(prev);
        const lv = levelToken(w.replace(/[^a-z0-9]/g, ""));
        if (lv == null) continue;
        if (lv === 0 && /^(ground|gf|neeche|nichli|zameeni)$/.test(w)) { levels.push(0); break; }
        if (isFloorWord || /(st|nd|rd|th)$/.test(w) || w in ORDINAL) { levels.push(lv); break; }
      }
    }
    for (const lv of levels) {
      uses.set(lv, { use: use.key, name: label });
      top = Math.max(top, lv);
    }
  }
  const highest = Math.max(top, floorsAbove != null ? floorsAbove - 1 : -Infinity);
  for (const pnd of pending) {
    const end = floorsAbove != null ? floorsAbove - 1 : Math.max(highest, pnd.from);
    for (let lv = Math.max(pnd.from, 0); lv <= end; lv++) if (!uses.has(lv)) uses.set(lv, { use: pnd.use.key, name: pnd.label });
  }
  const maxLevel = Math.max(-1, ...[...uses.keys()]);
  if (maxLevel >= 0) floorsAbove = Math.max(floorsAbove ?? 0, maxLevel + 1);
  if (floorsAbove != null) floorsAbove = clamp(floorsAbove, 1, MAX_FLOORS_ABOVE);
  if (basements != null) basements = clamp(basements, 0, MAX_BASEMENTS);
  return { floors_above: floorsAbove, basements, uses };
}

/** Apply what readBuildingText found. Floors it named get that use (and its usual spaces). */
export function applyBuildingRead(cat: Catalogue, r: Requirements, read: BuildingRead): Requirements {
  let next = setShape(r, read.floors_above ?? r.floors_above, read.basements ?? r.basements);
  for (const [lv, u] of read.uses) {
    if (!next.floors.some((f) => f.level === lv)) continue;
    next = setUse(cat, next, lv, u.use, u.use === "other" ? u.name : "");
  }
  return next;
}

type Named = { key: string; name: string; synonyms: string[] };

/** Longest matching name or synonym. minCover: the share of the text the match must cover (used
 *  for other uses' lists, so "podcast studio" is not taken as a gym's yoga studio). */
function matchNamed<T extends Named>(items: T[], text: string, minCover = 0): T | null {
  const t = norm(text);
  let best: { it: T; len: number } | null = null;
  for (const it of items) {
    for (const w of [it.name.toLowerCase(), ...it.synonyms]) {
      const ww = norm(w);
      if (ww && has(t, ww) && ww.length >= minCover * t.length && (!best || ww.length > best.len)) best = { it, len: ww.length };
    }
  }
  return best?.it ?? null;
}

function splitItems(text: string): { count: number | null; rest: string }[] {
  return norm(text).split(/[,;\n+]|\.\s|\band\b|\baur\b|\bplus\b/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = p.match(/^(\d{1,4}|[a-z]+)\s*(x\s+)?(.*)$/);
    if (m) {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUM[m[1]];
      if (n != null && m[3]) return { count: n, rest: m[3].trim() };
    }
    const tail = p.match(/^(.*?)\s*(?:x|×)\s*(\d{1,4})$/);
    if (tail) return { count: Number(tail[2]), rest: tail[1] };
    return { count: null, rest: p };
  });
}

const tidy = (s: string) => {
  const t = s.replace(/\b(a|an|the|ek|chahiye|chahye|chaiye|bhi|hona|hon|ho|i need|we need|need|want|we want)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
};

/** "3 cabins, meeting room, podcast studio" -> known spaces of the use (or any use) plus own ones. */
export function readSpacesText(cat: Catalogue, useKey: string | null, text: string): Space[] {
  const own = useOf(cat, useKey)?.spaces ?? [];
  const every = cat.uses.flatMap((u) => u.spaces);
  const out: Space[] = [];
  for (const { count, rest } of splitItems(text)) {
    const hit = matchNamed(own, rest) ?? matchNamed(every, rest, 0.6);
    if (hit) out.push(fromCatSpace(hit, count ?? (hit.unit === "room" ? 1 : hit.count || 1)));
    else {
      const name = tidy(rest).slice(0, 80);
      if (name) out.push({ key: null, name, count: count ?? 1, area_sqft: 120, unit: "room" });
    }
  }
  return out;
}

/** "2 server racks, 40 computers, generator" -> machines, known ones with their usual weight and power. */
export function readMachinesText(cat: Catalogue, useKey: string | null, text: string): Machine[] {
  const own = useOf(cat, useKey)?.machines ?? [];
  const every = cat.uses.flatMap((u) => u.machines);
  const out: Machine[] = [];
  for (const { count, rest } of splitItems(text)) {
    const hit = matchNamed(own, rest) ?? matchNamed(every, rest, 0.6);
    if (hit) out.push(fromCatMachine(hit, count ?? 1));
    else {
      const name = tidy(rest).slice(0, 80);
      if (name) out.push({ key: null, name, count: count ?? 1, weight_kg: 0, power_kw: 0 });
    }
  }
  return out;
}

export const fmt = (n: number | null | undefined, digits = 0) =>
  n == null ? "–" : n.toLocaleString("en-US", { maximumFractionDigits: digits });
