import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import StructureSheet from "../../app/projects/[id]/structure-sheet/StructureSheet";
import sample from "./sample-structure.json";
import {
  columnsOn, flagsBySeverity, footingText, gridDrawing, loadAt, sheetPages, SHEET_PAGES, sizeText, type Structure,
} from "./structure";

// A real answer from the API (hand-calculation case 05: ground + 1 + a floor to add later).
const s = sample as unknown as Structure;

describe("structure helpers", () => {
  it("lists the columns standing in each storey", () => {
    expect(columnsOn(s, 0).length).toBe(s.columns.length);
    const top = Math.max(...s.grid.levels);
    expect(columnsOn(s, top).every((c) => c.levels.includes(top))).toBe(true);
  });

  it("gives a column's load per storey, largest at the bottom", () => {
    const c = s.columns[0];
    const loads = s.grid.levels.map((lv) => loadAt(c, lv) ?? 0);
    expect(loads[0]).toBe(c.pu_kips);
    for (let i = 1; i < loads.length; i++) expect(loads[i]).toBeLessThan(loads[i - 1]);
    expect(loadAt(c, 9)).toBeNull();
  });

  it("draws grid lines and columns to scale", () => {
    const d = gridDrawing(s, 0);
    expect(d.lines.length).toBe(s.grid.x_lines.length + s.grid.y_lines.length);
    expect(d.columns.length).toBe(s.columns.length);
    const c = d.columns[0];
    const col = s.columns.find((x) => x.id === c.id)!;
    expect(c.wFt).toBeCloseTo(col.size.b_in / 12);
    expect(c.x).toBe(col.x_ft);
  });

  it("sorts flags for the engineer first, with earthquake and wind always there", () => {
    const f = flagsBySeverity(s);
    expect(f.engineer.map((x) => x.code)).toEqual(expect.arrayContaining(["earthquake", "wind"]));
  });

  it("formats sizes", () => {
    expect(sizeText({ b_in: 9, h_in: 12 })).toBe("9 × 12 in");
    expect(footingText({ side_ft: 5.5, thick_in: 15 } as never)).toBe("5.5 × 5.5 ft × 15 in");
  });
});

describe("structure sheet", () => {
  it("has five pages and the engineer notice on every one", () => {
    const pages = sheetPages(s);
    expect(pages.length).toBe(SHEET_PAGES.length);
    expect(pages.every((p) => p.notice === s.notice)).toBe(true);
    expect(s.notice).toContain("NOT FOR CONSTRUCTION");
  });

  it("renders the notice at the top and bottom of every printed page", () => {
    const html = renderToStaticMarkup(createElement(StructureSheet, { s, projectName: "Test house", plan: null }));
    const sections = html.split("data-page=").slice(1);          // one chunk per printed page
    expect(sections.length).toBe(5);
    for (const sec of sections) {
      expect(sec).toContain('data-notice="top"');
      expect(sec).toContain("NOT FOR CONSTRUCTION");
      expect(sec).toContain('data-notice="bottom"');
    }
    expect(html).toContain("Acceptable as preliminary");
    expect(html).toContain("C1");
  });
});
