// The Generate page summary helpers: side readings, best sides, checks and weights.
import { describe, expect, it } from "vitest";

import { blankEdge, type Edge, type SideScore } from "../plot/site";
import { blankFloor, blankRequirements, DEFAULT_PRIORITIES, setShape, type Requirements } from "./requirements";
import {
  airScore, bestSides, describeEdge, machinesLine, peopleLine, placementAdvice, prioritiesOf, readyParts,
  reviewChecks, sideRows, spacesLine, weightsFromPriorities, type ReviewInputs,
} from "./review";

const side = (index: number, faces: string, tag: string, sun: number, noise: number, privacy = 5, view = 5, length_ft = 40): SideScore =>
  ({ index, tag: tag as SideScore["tag"], faces, bearing_deg: 0, length_ft, access: 5, view, privacy, noise, sun, total: 0, reasons: [] });
const edge = (patch: Partial<Edge>): Edge => ({ ...blankEdge(), ...patch });

describe("fresh air", () => {
  it("is best on an open south-west side and poor behind a wall-to-wall building", () => {
    expect(airScore("SW", edge({ tag: "road", road_width_ft: 40 }))).toBe(10);
    expect(airScore("SW", edge({ tag: "building", gap_ft: 0 }))).toBeLessThan(3);
    expect(airScore("E", edge({ tag: "park" }))).toBeLessThan(airScore("W", edge({ tag: "park" })));
  });
});

describe("side rows", () => {
  const sides = [side(0, "S", "road", 7, 2), side(1, "W", "building", 2, 8), side(2, "N", "park", 8, 6, 4, 10), side(3, "E", "building", 6, 8, 7, 3)];
  const edges = [edge({ tag: "road", road_width_ft: 30, is_front: true, noisy: true }), edge({ tag: "building", gap_ft: 0 }),
    edge({ tag: "park" }), edge({ tag: "building", gap_ft: 10, neighbour_height_ft: 30 })];
  const rows = sideRows(sides, edges);

  it("reads every side in words", () => {
    expect(rows[0].what).toBe("Road, 30 ft wide");
    expect(rows[3].what).toBe("Building, 30 ft high, 10 ft away");
    expect(describeEdge(edge({ tag: "building", gap_ft: 0 }), "building")).toBe("Building, wall to wall");
    expect(rows[0].isFront && rows[0].noisy).toBe(true);
  });

  it("finds the best side for each quality", () => {
    const b = bestSides(rows);
    expect(b.sun?.index).toBe(2);
    expect(b.air?.index).toBe(0);      // open south side beats a west side blocked by a building
    expect(b.view?.index).toBe(2);
    expect(b.privacy?.index).toBe(3);
  });

  it("gives placement advice only for what matters, and warns about west sun", () => {
    const all = placementAdvice(DEFAULT_PRIORITIES, rows);
    expect(all.some((a) => a.startsWith("Best daylight: side 3"))).toBe(true);
    expect(all.some((a) => a.includes("hot afternoon sun"))).toBe(true);
    const noSun = placementAdvice({ ...DEFAULT_PRIORITIES, sun: 0 }, rows);
    expect(noSun.some((a) => a.startsWith("Best daylight"))).toBe(false);
  });
});

describe("weights from priorities", () => {
  it("always add up to 100", () => {
    for (const p of [DEFAULT_PRIORITIES, { sun: 5, air: 5, quiet: 0, privacy: 0, view: 5, cost: 0 }, { sun: 0, air: 0, quiet: 0, privacy: 0, view: 0, cost: 0 }]) {
      const w = weightsFromPriorities(p);
      expect(w.area + w.cost + w.daylight + w.privacy).toBe(100);
      expect(Math.min(w.area, w.cost, w.daylight, w.privacy)).toBeGreaterThanOrEqual(0);
    }
  });
  it("follow what the owner said matters", () => {
    const sunny = weightsFromPriorities({ ...DEFAULT_PRIORITIES, sun: 5, air: 5, cost: 1 });
    const cheap = weightsFromPriorities({ ...DEFAULT_PRIORITIES, sun: 1, air: 1, cost: 5 });
    expect(sunny.daylight).toBeGreaterThan(cheap.daylight);
    expect(cheap.cost).toBeGreaterThan(sunny.cost);
  });
  it("fills defaults for old saved requirements", () => {
    const r = { ...blankRequirements() } as Requirements;
    delete r.priorities;
    expect(prioritiesOf(r)).toEqual(DEFAULT_PRIORITIES);
  });
});

describe("words for a floor", () => {
  it("lists spaces, machines and people", () => {
    expect(spacesLine([])).toBe("No spaces chosen yet");
    expect(spacesLine([{ key: null, name: "Cabin", count: 3, area_sqft: 100, unit: "room" }, { key: null, name: "Pantry", count: 1, area_sqft: 80, unit: "room" }]))
      .toBe("3 × Cabin · Pantry");
    expect(machinesLine([{ key: null, name: "PC", count: 40, weight_kg: 10, power_kw: 0.3 }])).toBe("40 × PC");
    const f = blankFloor(1);
    expect(peopleLine(f)).toBe("Not given");
    expect(peopleLine({ ...f, people: { regular: 40, peak: 60 } })).toBe("40 usually, 60 at the busiest");
    expect(peopleLine({ ...f, people: { regular: 1, peak: null } })).toBe("1 person");
  });
});

describe("checks before generating", () => {
  const base: ReviewInputs = {
    hasPlot: true, hasSurroundings: true, hasFront: true, hasGround: true, req: null, summary: null,
    rulesOver: false, rulesText: "", hasBudget: true,
  };
  it("blocks when the plot or a floor's use is missing", () => {
    const r = setShape(blankRequirements(), 3, 0);
    const c = reviewChecks({ ...base, hasPlot: false, req: r });
    expect(c.filter((x) => x.level === "missing").map((x) => x.step)).toEqual(["plot", "floors-uses"]);
    expect(c[0].level).toBe("missing");
  });
  it("only warns about softer things, and counts ready parts", () => {
    let r = blankRequirements();
    r = { ...r, floors: [{ ...r.floors[0], use: "office" }] };
    const i = { ...base, req: r, hasGround: false, hasBudget: false };
    const c = reviewChecks(i);
    expect(c.every((x) => x.level === "warn")).toBe(true);
    expect(c.map((x) => x.step)).toEqual(expect.arrayContaining(["ground", "spaces", "load", "budget-style"]));
    expect(readyParts(i)).toEqual({ done: 3, total: 7 });
  });
});

describe("checks stay short on tall buildings", () => {
  it("gives one line for many floors that ask too much", () => {
    const f = (level: number, name: string) => ({ level, name, use: "office", use_label: "Office", spaces: 1, net_sqft: 0, gross_sqft: 3000,
      available_sqft: 2000, people_regular: 1, people_peak: 1, people_usual_max: null, machine_weight_kg: 0, machine_power_kw: 0,
      machine_psf: null, live_load_psf: 50, heavy_items: [], notes: [] });
    const summary = { floors: [0, 1, 2, 3, 4].map((l) => f(l, `F${l}`)), total_floors: 5, gross_sqft: 0, people_peak: 0, machine_power_kw: 0, complete: true, note: "" };
    const c = reviewChecks({ hasPlot: true, hasSurroundings: true, hasFront: true, hasGround: true, req: null, summary, rulesOver: false, rulesText: "", hasBudget: true })
      .filter((x) => x.step === "spaces");
    expect(c).toHaveLength(1);
    expect(c[0].text).toContain("5 floors ask for more space");
  });
});
