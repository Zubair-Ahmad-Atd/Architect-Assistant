import { describe, expect, it } from "vitest";

import { rect } from "./geometry";
import { blankEdge, emptyState, fromAnswer, toSiteJson, type Edge } from "./site";
import {
  alignToSide, facingBySide, featureCorners, gapToPlot, magnet, placeFeature, readFeature, readPoint,
  setGap, setPointGap, syncEdges, tidyAngle, type Feature,
} from "./surroundings";

// 40 ft front (side 0, along y = 0) x 60 ft deep. Sides: 0 bottom, 1 right, 2 top, 3 left.
const plot = rect(40, 60);
const edges = (): Edge[] => plot.map(blankEdge);

describe("placing a surrounding", () => {
  it("a road dropped below the plot runs along the front, touching it, 30 ft wide", () => {
    const f = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    expect(f.angle_deg).toBe(0);
    expect(f.width_ft).toBe(30);
    expect(f.length_ft).toBe(80);
    const g = gapToPlot(featureCorners(f), plot)!;
    expect(g.side).toBe(0);
    expect(g.gap).toBeCloseTo(0, 2);
    expect(g.state).toBe("touching");
    expect(f.y_ft).toBeCloseTo(-15, 2);
  });

  it("a school dropped far away stays there but lines up with the nearest wall", () => {
    const f = placeFeature("school", { x: 150, y: 30 }, plot, 1);
    expect(f.x_ft).toBe(150);
    expect(Math.abs(f.angle_deg)).toBe(90);
    const g = gapToPlot(featureCorners(f), plot)!;
    expect(g.side).toBe(1);
    expect(g.gap).toBeCloseTo(150 - 35 - 40, 1);     // width 70 across -> half 35
  });

  it("dropped inside the plot, it is pushed out against the nearest wall", () => {
    const f = placeFeature("building", { x: 38, y: 30 }, plot, 1);
    const g = gapToPlot(featureCorners(f), plot)!;
    expect(g.state).toBe("touching");
    expect(g.side).toBe(1);
  });
});

describe("distance from the wall", () => {
  it("setGap moves it straight out to the typed distance", () => {
    const f = placeFeature("park", { x: 20, y: 61 }, plot, 2);
    const moved = setGap(f, plot, 25);
    const g = gapToPlot(featureCorners(moved), plot)!;
    expect(g.side).toBe(2);
    expect(g.gap).toBeCloseTo(25, 2);
    expect(moved.x_ft).toBeCloseTo(f.x_ft, 5);
  });

  it("setGap pulls an overlapping one out", () => {
    const f: Feature = { id: "a", kind: "mosque", x_ft: 20, y_ft: 70, length_ft: 60, width_ft: 60, angle_deg: 0 };
    expect(gapToPlot(featureCorners(f), plot)!.state).toBe("overlap");
    const g = gapToPlot(featureCorners(setGap(f, plot, 10)), plot)!;
    expect(g.state).toBe("outside");
    expect(g.gap).toBeCloseTo(10, 2);
  });

  it("magnet snaps it onto the wall when within 1 ft", () => {
    const f = setGap(placeFeature("building", { x: -1, y: 30 }, plot, 3), plot, 0.5);
    const g = gapToPlot(featureCorners(magnet(f, plot)), plot)!;
    expect(g.gap).toBeCloseTo(0, 2);
  });

  it("a road touching the front and running past the corners still faces the front", () => {
    const f = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    expect(facingBySide([f], plot)[0]?.f.id).toBe(f.id);
    expect(facingBySide([f], plot)[1]).toBeNull();
  });

  it("trees: distance from the nearest wall, inside or out, and typing it", () => {
    expect(readPoint({ x: 5, y: 30 }, plot)).toMatchObject({ side: 3, gap: 5, state: "inside" });
    expect(readPoint({ x: 50, y: 30 }, plot)).toMatchObject({ side: 1, gap: 10, state: "outside" });
    expect(setPointGap({ x: 5, y: 30 }, plot, 8)).toEqual({ x: 8, y: 30 });
    expect(setPointGap({ x: 50, y: 30 }, plot, 3)).toEqual({ x: 43, y: 30 });
  });
});

describe("turning", () => {
  it("tidyAngle keeps writing upright", () => {
    expect(tidyAngle(180)).toBe(0);
    expect(tidyAngle(270)).toBe(90);
    expect(tidyAngle(-135)).toBe(45);
    expect(tidyAngle(91)).toBe(-89);
  });
  it("line up with a side keeps the gap", () => {
    const f: Feature = { id: "a", kind: "building", x_ft: 20, y_ft: 100, length_ft: 40, width_ft: 20, angle_deg: 30 };
    const before = gapToPlot(featureCorners(f), plot)!.gap;
    const a = alignToSide(f, plot, 2);
    expect(a.angle_deg).toBe(0);
    expect(gapToPlot(featureCorners(a), plot)!.gap).toBeCloseTo(before, 1);
  });
});

describe("sides follow the surroundings", () => {
  it("a road sets the front side's tag, width and front flag; deleting it sets the side back to open", () => {
    const road = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    const e1 = syncEdges(edges(), plot, [], [road]);
    expect(e1[0]).toMatchObject({ tag: "road", road_width_ft: 30, is_front: true });
    const e2 = syncEdges(e1, plot, [road], []);
    expect(e2[0].tag).toBe("open");
    expect(e2[0].road_width_ft).toBeUndefined();
  });

  it("a building sets gap and neighbour height; hospital and shops count as buildings", () => {
    const b = setGap(placeFeature("hospital", { x: 41, y: 30 }, plot, 1), plot, 6);
    const e = syncEdges(edges(), plot, [], [b])[1];
    expect(e).toMatchObject({ tag: "building", gap_ft: 6, neighbour_height_ft: 40 });
  });

  it("more than 100 ft away does not tag the side", () => {
    const s = setGap(placeFeature("school", { x: 20, y: 61 }, plot, 2), plot, 120);
    expect(syncEdges(edges(), plot, [], [s])[2].tag).toBe("open");
  });

  it("a road wins over a nearer building on the same side", () => {
    const road = setGap(placeFeature("road", { x: 20, y: -5 }, plot, 0), plot, 10);
    const b: Feature = { ...placeFeature("building", { x: 20, y: -1 }, plot, 0), length_ft: 10, width_ft: 5 };
    expect(syncEdges(edges(), plot, [], [b, road])[0].tag).toBe("road");
  });

  it("a side the user tagged by hand is left alone", () => {
    const e = edges();
    e[3] = { ...e[3], tag: "mosque" };
    const road = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    expect(syncEdges(e, plot, [], [road])[3].tag).toBe("mosque");
  });
});

describe("saving", () => {
  it("features go to the server without ids and come back", () => {
    const road = { ...placeFeature("road", { x: 20, y: -5 }, plot, 0), name: "Main road" };
    const s = { ...emptyState(), corners: plot, closed: true, edges: edges(), features: [road],
      objects: [{ id: "o", kind: "tree" as const, x_ft: 5, y_ft: 5, action: "keep" as const, size_ft: 12 }] };
    const json = toSiteJson(s);
    expect(json.features[0]).toEqual({ kind: "road", x_ft: road.x_ft, y_ft: road.y_ft, length_ft: 80, width_ft: 30, angle_deg: 0, name: "Main road" });
    expect(json.objects[0]).toMatchObject({ size_ft: 12 });
    const back = fromAnswer({ site: json, shape: { corners: plot.map((p) => ({ x_ft: p.x, y_ft: p.y })), area_sqft: 2400, area_sqyd: 266.7 }, scores: null })!;
    expect(back.features[0]).toMatchObject({ kind: "road", length_ft: 80, name: "Main road" });
    expect(back.features[0].id).toBeTruthy();
  });

  it("an old saved site without features still loads", () => {
    const json = toSiteJson({ ...emptyState(), corners: plot, closed: true, edges: edges() }) as Record<string, unknown>;
    delete json.features;
    const back = fromAnswer({ site: json as never, shape: { corners: plot.map((p) => ({ x_ft: p.x, y_ft: p.y })), area_sqft: 2400, area_sqyd: 266.7 }, scores: null })!;
    expect(back.features).toEqual([]);
  });
});

describe("readings", () => {
  it("say which side it faces, the compass way and where it lies", () => {
    const f = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    const r = readFeature(f, plot, 0);
    expect(r.faces).toBe("S");
    expect(r.direction).toBe("S");
    expect(r.area_sqft).toBe(80 * 30);
  });
});

describe("no pile-ups", () => {
  it("a nala that runs past the corners only touches the plot, it does not overlap it", () => {
    const f = placeFeature("nala", { x: -2, y: 30 }, plot, 3);
    expect(gapToPlot(featureCorners(f), plot)!.state).toBe("touching");
  });
  it("a park put on the road side sits behind the road", () => {
    const road = placeFeature("road", { x: 20, y: -5 }, plot, 0);
    const park = placeFeature("park", { x: 20, y: -5 }, plot, 0, [road]);
    const g = gapToPlot(featureCorners(park), plot)!;
    expect(g.side).toBe(0);
    expect(g.gap).toBeCloseTo(30, 2);
  });
});
