// The Generate page summary: everything the owner has told us, on one page, before plans are made.
// Pure helpers only (no React), so they are easy to test: side readings (sun, air, quiet, privacy,
// view), the best side for each, what is still missing, and the option weights that follow from
// the owner's priorities.

import type { Weights } from "../phase8/layout";
import type { Edge, SideScore } from "../plot/site";
import {
  DEFAULT_PRIORITIES, floorName, fmt,
  type Floor, type Machine, type Priorities, type Requirements, type Space, type Summary,
} from "./requirements";

// ---------------------------------------------------------------- priorities
export type PriorityKey = keyof Priorities;
export const PRIORITY_KEYS: PriorityKey[] = ["sun", "air", "quiet", "privacy", "view", "cost"];
export const PRIORITY_INFO: Record<PriorityKey, { label: string; icon: string; hint: string }> = {
  sun: { label: "Sunlight", icon: "☀", hint: "Daylight in living rooms, bedrooms and work areas, without harsh west sun" },
  air: { label: "Fresh air", icon: "≋", hint: "Sea breeze and cross-ventilation, so rooms stay cool without AC" },
  quiet: { label: "Quiet", icon: "◐", hint: "Bedrooms and work rooms away from road, school and loudspeaker noise" },
  privacy: { label: "Privacy", icon: "◧", hint: "Nobody can look in from the road or the neighbours" },
  view: { label: "View", icon: "◉", hint: "Windows that look out on a park or open side" },
  cost: { label: "Low cost", icon: "₨", hint: "Simple shapes and fewer outside walls, to keep the cost down" },
};
export const LEVEL_WORDS = ["Not needed", "Low", "Some", "Normal", "High", "Very high"];

export const prioritiesOf = (r: Requirements | null): Priorities => ({ ...DEFAULT_PRIORITIES, ...(r?.priorities ?? {}) });

/**
 * The four option weights the solver already ranks by, from the six priorities.
 * Daylight follows sun and air (open, sunny sides also get the breeze); privacy follows quiet and
 * privacy (both push rooms away from the road); cost follows cost; room area stays at a fixed share.
 * The result adds up to 100.
 */
export function weightsFromPriorities(p: Priorities): Weights {
  const raw = { area: 4, cost: p.cost * 1.5, daylight: (p.sun + p.air) * 0.75 + p.view * 0.25, privacy: (p.quiet + p.privacy) * 0.75 };
  const total = raw.area + raw.cost + raw.daylight + raw.privacy;
  const w = {
    area: Math.round((raw.area / total) * 100),
    cost: Math.round((raw.cost / total) * 100),
    daylight: Math.round((raw.daylight / total) * 100),
    privacy: 0,
  };
  w.privacy = Math.max(0, 100 - w.area - w.cost - w.daylight);
  return w;
}

// ---------------------------------------------------------------- side readings
// Fresh air for Karachi (about 25° N, on the sea): the summer sea breeze comes from the south-west
// and west, from March to October; the winter wind comes from the north-east. ASSUMED values,
// like the server's sun scores; an architect can change them here.
const AIR_BY_DIRECTION: Record<string, number> = { SW: 10, W: 8.5, S: 8, NW: 5.5, SE: 5.5, NE: 4.5, N: 4, E: 3 };

/** How open a side is to the wind, 0 to 1, from what is in front of it. */
export function openness(e: Edge | undefined): number {
  if (!e) return 0.8;
  switch (e.tag) {
    case "road": return (e.road_width_ft ?? 30) >= 40 ? 1 : 0.9;
    case "park": return 1;
    case "open": return 0.9;
    case "nala": return 0.75;          // open, but the air can smell
    case "mosque": return 0.7;
    case "school": return 0.65;
    case "building": {
      const gap = e.gap_ft ?? 0;
      return gap >= 15 ? 0.7 : gap >= 5 ? 0.5 : 0.25;
    }
    default: return 0.8;
  }
}

export function airScore(faces: string, e: Edge | undefined): number {
  const dir = AIR_BY_DIRECTION[faces] ?? 5;
  return Math.round(dir * openness(e) * 10) / 10;
}

export type SideRow = {
  index: number; faces: string; length_ft: number; tag: string; what: string;
  sun: number; air: number; quiet: number; privacy: number; view: number; access: number;
  noisy: boolean; isFront: boolean;
};

const TAG_WORDS: Record<string, string> = {
  road: "Road", park: "Park", building: "Building", mosque: "Mosque", school: "School", nala: "Nala (drain)", open: "Open / empty plot",
};

export function describeEdge(e: Edge | undefined, tag: string): string {
  const base = TAG_WORDS[tag] ?? tag;
  if (!e) return base;
  if (tag === "road") return `${base}, ${fmt(e.road_width_ft ?? 30)} ft wide`;
  if (tag === "building") {
    const bits = [base];
    if (e.neighbour_height_ft != null) bits.push(`${fmt(e.neighbour_height_ft)} ft high`);
    if (e.gap_ft != null) bits.push(e.gap_ft > 0 ? `${fmt(e.gap_ft)} ft away` : "wall to wall");
    return bits.join(", ");
  }
  return base;
}

/** One row per side, with the server's scores plus fresh air. */
export function sideRows(sides: SideScore[], edges: Edge[]): SideRow[] {
  return sides.map((s) => {
    const e = edges[s.index];
    return {
      index: s.index, faces: s.faces, length_ft: s.length_ft, tag: s.tag, what: describeEdge(e, s.tag),
      sun: s.sun, air: airScore(s.faces, e), quiet: s.noise, privacy: s.privacy, view: s.view, access: s.access,
      noisy: !!e?.noisy, isFront: !!e?.is_front,
    };
  });
}

export type Quality = "sun" | "air" | "quiet" | "privacy" | "view";
export const QUALITIES: Quality[] = ["sun", "air", "quiet", "privacy", "view"];

/** The best side for each quality (ties: the longer side wins, it has more room for windows). */
export function bestSides(rows: SideRow[]): Record<Quality, SideRow | null> {
  const out = {} as Record<Quality, SideRow | null>;
  for (const q of QUALITIES) {
    let best: SideRow | null = null;
    for (const r of rows) if (!best || r[q] > best[q] || (r[q] === best[q] && r.length_ft > best.length_ft)) best = r;
    out[q] = best;
  }
  return out;
}

/** The plain sentence under "What matters most": where the important rooms will try to go. */
export function placementAdvice(p: Priorities, rows: SideRow[]): string[] {
  if (!rows.length) return [];
  const best = bestSides(rows);
  const out: string[] = [];
  const say = (q: Quality, text: (r: SideRow) => string) => {
    const r = best[q];
    if (r && p[q] >= 3) out.push(text(r));
  };
  say("sun", (r) => `Best daylight: side ${r.index + 1} (faces ${r.faces}). Living rooms and work areas will try to go here.`);
  say("air", (r) => `Best breeze: side ${r.index + 1} (faces ${r.faces}). Windows will try to line up across the plan from it.`);
  say("quiet", (r) => `Quietest: side ${r.index + 1} (${r.what.toLowerCase()}). Bedrooms and cabins will try to go here.`);
  say("privacy", (r) => `Most private: side ${r.index + 1}.`);
  say("view", (r) => `Best view: side ${r.index + 1} (${r.what.toLowerCase()}).`);
  const west = rows.filter((r) => r.faces === "W" || r.faces === "SW");
  if (p.sun >= 3 && west.length) out.push(`Side${west.length > 1 ? "s" : ""} ${west.map((r) => r.index + 1).join(", ")} ${west.length > 1 ? "get" : "gets"} hot afternoon sun; stairs, stores and toilets are better there.`);
  return out;
}

/** 0–10 score to a word, for screen readers and the title tooltip. */
export const scoreWord = (n: number) => (n >= 8 ? "very good" : n >= 6 ? "good" : n >= 4 ? "fair" : "poor");

// ---------------------------------------------------------------- floors in words
const plural = (n: number, word: string) => (n === 1 ? word : /(s|sh|ch|x)$/i.test(word) ? `${word}es` : `${word}s`);

/** "12 open desks · 2 cabins · meeting room" (counts of 1 without the number). */
export function spacesLine(spaces: Space[], max = 6): string {
  const on = spaces.filter((s) => s.count > 0);
  if (!on.length) return "No spaces chosen yet";
  const words = on.map((s) => (s.count === 1 ? s.name : `${s.count} × ${s.name}`));
  return words.length > max ? `${words.slice(0, max).join(" · ")} · +${words.length - max} more` : words.join(" · ");
}

export function machinesLine(machines: Machine[], max = 4): string {
  const on = machines.filter((m) => m.count > 0);
  if (!on.length) return "No machines";
  const words = on.map((m) => (m.count === 1 ? m.name : `${m.count} × ${m.name}`));
  return words.length > max ? `${words.slice(0, max).join(" · ")} · +${words.length - max} more` : words.join(" · ");
}

export const peopleLine = (f: Floor) => {
  const { regular, peak } = f.people;
  if (regular == null && peak == null) return "Not given";
  if (peak == null || peak === regular) return `${fmt(regular)} ${plural(regular ?? 0, "person").replace("persons", "people")}`;
  return `${fmt(regular)} usually, ${fmt(peak)} at the busiest`;
};

// ---------------------------------------------------------------- what is ready
export type CheckLevel = "missing" | "warn" | "ok";
export type Check = { level: CheckLevel; text: string; step: string };

export type ReviewInputs = {
  hasPlot: boolean;
  hasSurroundings: boolean;   // at least one side tagged other than "open", or a feature drawn
  hasFront: boolean;
  hasGround: boolean;
  req: Requirements | null;
  summary: Summary | null;
  rulesOver: boolean;
  rulesText: string;
  hasBudget: boolean;
};

/** Things to look at before generating, most important first. "missing" ones block Generate. */
export function reviewChecks(i: ReviewInputs): Check[] {
  const out: Check[] = [];
  if (!i.hasPlot) out.push({ level: "missing", text: "The plot is not drawn and saved yet.", step: "plot" });
  else {
    if (!i.hasFront) out.push({ level: "warn", text: "No side is marked as the front (main entrance).", step: "surroundings" });
    if (!i.hasSurroundings) out.push({ level: "warn", text: "Nothing is marked around the plot (road, buildings…). Sun, air and quiet readings will be rough.", step: "surroundings" });
  }
  if (!i.hasGround) out.push({ level: "warn", text: "Soil and water table are not given; the structure will use cautious values.", step: "ground" });
  if (i.req) {
    const noUse = i.req.floors.filter((f) => f.use == null);
    if (noUse.length) out.push({ level: "missing", text: `${listFloors(noUse)} ${noUse.length === 1 ? "has" : "have"} no use chosen yet.`, step: "floors-uses" });
    const noSpaces = i.req.floors.filter((f) => f.use != null && !f.spaces.some((s) => s.count > 0));
    if (noSpaces.length) out.push({ level: "warn", text: `${listFloors(noSpaces)}: no spaces chosen.`, step: "spaces" });
    const noPeople = i.req.floors.filter((f) => f.use != null && f.use !== "parking" && f.people.regular == null && f.people.peak == null);
    if (noPeople.length) out.push({ level: "warn", text: `${listFloors(noPeople)}: number of people not given; the usual number for the use is assumed.`, step: "load" });
  } else {
    out.push({ level: "missing", text: "Floors and uses are not filled in yet.", step: "floors-uses" });
  }
  if (i.summary) {
    // one line per kind of problem, not one per floor (a 20-floor building would fill the page)
    const over = i.summary.floors.filter((f) => f.available_sqft && f.gross_sqft > f.available_sqft * 1.02);
    if (over.length === 1) {
      const f = over[0];
      out.push({ level: "warn", text: `${f.name} asks for ${fmt(f.gross_sqft)} sq ft but about ${fmt(f.available_sqft)} sq ft can be built. Some spaces may be left out.`, step: "spaces" });
    } else if (over.length > 1) {
      out.push({ level: "warn", text: `${over.length} floors ask for more space than can be built (${namesList(over.map((f) => f.name))}). Some spaces may be left out; the red bars below show by how much.`, step: "spaces" });
    }
    const heavy = i.summary.floors.filter((f) => f.heavy_items.length);
    if (heavy.length) out.push({ level: "warn", text: `Heavy machines on ${namesList(heavy.map((f) => f.name))}. The engineer must check the slab under them.`, step: "load" });
  }
  if (i.rulesOver) out.push({ level: "warn", text: "More floors than Karachi rules usually allow for this plot (see the building card). You can still plan them.", step: "floors-uses" });
  if (!i.hasBudget) out.push({ level: "warn", text: "No budget given; the cost score uses typical rates only.", step: "budget-style" });
  const order: Record<CheckLevel, number> = { missing: 0, warn: 1, ok: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

const listFloors = (fs: Floor[]) => namesList(fs.map((f) => floorName(f.level)));

function namesList(names: string[]): string {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more floors`;
}

/** How many of the main parts are done, for the "ready" meter at the top. */
export function readyParts(i: ReviewInputs): { done: number; total: number } {
  const parts = [
    i.hasPlot,
    i.hasPlot && i.hasSurroundings,
    i.hasGround,
    !!i.req && i.req.floors.every((f) => f.use != null),
    !!i.req && i.req.floors.every((f) => f.use == null || f.spaces.some((s) => s.count > 0)),
    !!i.req && i.req.floors.every((f) => f.use == null || f.use === "parking" || f.people.regular != null || f.people.peak != null),
    i.hasBudget,
  ];
  return { done: parts.filter(Boolean).length, total: parts.length };
}
