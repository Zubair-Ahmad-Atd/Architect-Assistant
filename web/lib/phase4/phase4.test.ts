import { describe, expect, it } from "vitest";

import { floorsLabel, outlines, type Envelope } from "./envelope";
import { fileProblem, fromReading, groundBody, numOrNull, servicesBody, type Ground, type Reading } from "./ground";

const ground: Ground = { source: "list", soil_type: "clay", water_table_not_found: false, numbers_confirmed: false };

describe("ground body", () => {
  it("never sends a seismic zone (it comes from the city)", () => {
    expect(groundBody({ ...ground, seismic_zone: "1" })).not.toHaveProperty("seismic_zone");
  });
  it("drops the water depth when 'not found' is ticked", () => {
    expect(groundBody({ ...ground, water_table_ft: 12, water_table_not_found: true })).not.toHaveProperty("water_table_ft");
  });
  it("only sends the report file for a report", () => {
    expect(groundBody({ ...ground, soil_report_file_id: "abc" })).not.toHaveProperty("soil_report_file_id");
  });
});

describe("numbers read from a report", () => {
  const reading: Reading = {
    bearing_tsf: 1.5, water_table_ft: 12, water_table_not_found: false, method: "text",
    bearing_candidates_tsf: [1.5], water_candidates_ft: [12], snippets: [], soil_type_hint: "sand",
    needs_user: false, message: "",
  };
  it("fill the form but are not confirmed yet", () => {
    const g = fromReading({ ...ground, soil_type: null }, reading, "f1");
    expect(g).toMatchObject({ source: "report", bearing_tsf: 1.5, water_table_ft: 12, soil_report_file_id: "f1", soil_type: "sand" });
    expect(g.numbers_confirmed).toBe(false);
  });
});

describe("file checks in the browser", () => {
  it("refuses big files and other types", () => {
    expect(fileProblem(new File([new Uint8Array(11 * 1024 * 1024)], "a.pdf"))).toMatch(/10 MB/);
    expect(fileProblem(new File(["x"], "a.exe"))).toMatch(/PDF/);
    expect(fileProblem(new File(["x"], "a.PDF"))).toBeNull();
  });
});

describe("services body", () => {
  it("rounds gallons and skips sizes without their box", () => {
    expect(servicesBody({ boring: false, ups: false, overhead_tank_gal: 999.6, boring_depth_ft: 100, ups_kva: 2 }))
      .toEqual({ boring: false, ups: false, overhead_tank_gal: 1000 });
  });
  it("reads number boxes", () => {
    expect(numOrNull("")).toBeNull();
    expect(numOrNull("12.5")).toBe(12.5);
  });
});

describe("envelope helpers", () => {
  it("labels floors", () => {
    expect(floorsLabel(3)).toBe("Ground + 2 (3 floors)");
    expect(floorsLabel(1)).toBe("Ground only");
  });
  it("turns polygons into point lists", () => {
    const env = { buildable: { area_sqft: 1, polygons: [{ outer: [{ x_ft: 0, y_ft: 3 }, { x_ft: 20, y_ft: 3 }, { x_ft: 20, y_ft: 51 }], holes: [] }] } } as unknown as Envelope;
    expect(outlines(env)).toEqual([[{ x: 0, y: 3 }, { x: 20, y: 3 }, { x: 20, y: 51 }]]);
    expect(outlines(null)).toEqual([]);
  });
});
