// Requirements helpers and the plain-text readers. The catalogue is read from the API folder, so
// these tests use the same file the server serves.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  applyBuildingRead, blankRequirements, copyFloor, defaultSpaces, floorName, levelsAbove, readBuildingText,
  readMachinesText, readSpacesText, saveProblems, setShape, setUse, upsertSpace, useLabel, useOf,
  type Catalogue,
} from "./requirements";

const CAT: Catalogue = JSON.parse(readFileSync(
  path.resolve(__dirname, "../../../api/app/requirements/catalogue.json"), "utf-8"));

describe("names", () => {
  it("names floors like people say them", () => {
    expect([-2, -1, 0, 1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(floorName)).toEqual([
      "Basement 2", "Basement 1", "Ground floor", "1st floor", "2nd floor", "3rd floor", "4th floor",
      "11th floor", "12th floor", "13th floor", "21st floor", "22nd floor", "23rd floor"]);
  });
});

describe("catalogue", () => {
  it("has at least 10 uses, each with its own spaces", () => {
    const real = CAT.uses.filter((u) => u.key !== "other");
    expect(real.length).toBeGreaterThanOrEqual(10);
    for (const u of real) expect(defaultSpaces(u).length).toBeGreaterThan(0);
  });
});

describe("shape", () => {
  it("keeps floors that stay and adds blank ones", () => {
    let r = setShape(blankRequirements(), 3, 1);
    r = setUse(CAT, r, 1, "software_house");
    expect(r.floors.map((f) => f.level)).toEqual([-1, 0, 1, 2]);
    const grown = setShape(r, 20, 2);
    expect(grown.floors).toHaveLength(22);
    expect(grown.floors.find((f) => f.level === 1)!.use).toBe("software_house");
    const shrunk = setShape(grown, 1, 0);
    expect(shrunk.floors.map((f) => f.level)).toEqual([0]);
  });

  it("clamps the counts", () => {
    const r = setShape(blankRequirements(), 500, 9);
    expect(r.floors_above).toBe(80);
    expect(r.basements).toBe(5);
    expect(setShape(r, 0, -3).floors_above).toBe(1);
  });

  it("a new use brings its usual spaces; the same use keeps the owner's edits", () => {
    let r = setShape(blankRequirements(), 2, 0);
    r = setUse(CAT, r, 1, "software_house");
    const f = r.floors[1];
    expect(f.spaces.map((s) => s.key)).toContain("lead_room");
    expect(f.spaces.map((s) => s.key)).toContain("meeting_room");
    expect(f.spaces.find((s) => s.key === "workstations")?.count).toBe(20);   // the usual count, not a list index
    expect(f.spaces.find((s) => s.key === "cabin")?.count).toBe(2);
    r = { ...r, floors: r.floors.map((x) => (x.level === 1 ? { ...x, spaces: [] } : x)) };
    expect(setUse(CAT, r, 1, "software_house").floors[1].spaces).toEqual([]);
    expect(setUse(CAT, r, 1, "clinic").floors[1].spaces.map((s) => s.key)).toContain("consultation");
  });

  it("copies a floor to the floors above", () => {
    let r = setShape(blankRequirements(), 10, 0);
    r = setUse(CAT, r, 3, "apartments");
    r = copyFloor(r, 3, levelsAbove(r, 3));
    expect(r.floors.filter((f) => f.use === "apartments").map((f) => f.level)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(r.floors[9].level).toBe(9);
    r.floors[9].spaces[0].count = 99;           // a deep copy, not shared
    expect(r.floors[3].spaces[0].count).not.toBe(99);
  });

  it("labels other uses with the owner's words", () => {
    let r = setUse(CAT, blankRequirements(), 0, "other", "Printing press");
    expect(useLabel(CAT, r.floors[0])).toBe("Printing press");
    r = setUse(CAT, r, 0, "other", "");
    expect(saveProblems({ ...r, floors: [{ ...r.floors[0], use_name: "" }] })).toHaveLength(1);
  });
});

describe("reading the building text", () => {
  const read = (t: string) => readBuildingText(CAT, t);

  it("reads Zubair's example", () => {
    const r = read("Ground pe parking, first floor software house, second floor clinic, third floor residential");
    expect(r.floors_above).toBe(4);
    expect(Object.fromEntries(r.uses)).toMatchObject({
      0: { use: "parking" }, 1: { use: "software_house" }, 2: { use: "clinic" }, 3: { use: "house" } });
  });

  it("reads basements, ranges and numbers", () => {
    const r = read("Basement parking, ground floor shops, 1st floor software house, 2nd floor clinic, 3rd to 10th floor flats");
    expect(r.basements).toBe(1);
    expect(r.floors_above).toBe(11);
    expect(r.uses.get(-1)?.use).toBe("parking");
    expect(r.uses.get(0)?.use).toBe("retail");
    for (let lv = 3; lv <= 10; lv++) expect(r.uses.get(lv)?.use).toBe("apartments");
  });

  it("reads G+n, counts and 'the rest'", () => {
    const r = read("G+5 building. Ground floor restaurant, upar ke baqi floors flats");
    expect(r.floors_above).toBe(6);
    expect(r.uses.get(0)?.use).toBe("restaurant");
    for (let lv = 1; lv <= 5; lv++) expect(r.uses.get(lv)?.use).toBe("apartments");
    expect(read("20 floors, ground parking").floors_above).toBe(20);
    expect(read("2 basements parking").basements).toBe(2);
  });

  it("applies the reading to the form", () => {
    const r = applyBuildingRead(CAT, blankRequirements(), read("ground floor gym, 1st floor office"));
    expect(r.floors.map((f) => f.use)).toEqual(["gym", "office"]);
    expect(r.floors[1].spaces.length).toBeGreaterThan(0);
  });

  it("does not take 'house' in 'software house' as a home", () => {
    expect(read("1st floor software house").uses.get(1)?.use).toBe("software_house");
  });
});

describe("reading spaces and machines", () => {
  it("finds known spaces with counts and keeps the owner's own", () => {
    const s = readSpacesText(CAT, "software_house", "3 cabins, a meeting room, 40 desks and a podcast studio");
    expect(s.find((x) => x.key === "cabin")?.count).toBe(3);
    expect(s.find((x) => x.key === "meeting_room")?.count).toBe(1);
    expect(s.find((x) => x.key === "workstations")?.count).toBe(40);
    expect(s.find((x) => x.key === null)?.name).toBe("Podcast studio");
  });

  it("reads Roman Urdu numbers and spaces from other uses", () => {
    const s = readSpacesText(CAT, "software_house", "do washroom aur namaz ka kamra");
    expect(s.find((x) => x.key === "washrooms")?.count).toBe(2);
    expect(s.find((x) => x.key === "prayer_room")).toBeTruthy();
  });

  it("merges a repeated space", () => {
    const one = readSpacesText(CAT, "clinic", "2 doctor rooms")[0];
    expect(upsertSpace([one], one)[0].count).toBe(4);
  });

  it("reads machines with their usual weight and power", () => {
    const m = readMachinesText(CAT, "software_house", "2 server racks, 40 computers, laser cutter x 2");
    const rack = m.find((x) => x.key === "server_rack")!;
    expect(rack.count).toBe(2);
    expect(rack.weight_kg).toBeGreaterThan(500);
    expect(m.find((x) => x.key === "workstation_pc")?.count).toBe(40);
    expect(m.find((x) => x.key === null)).toMatchObject({ name: "Laser cutter", count: 2 });
    expect(useOf(CAT, "software_house")!.machines.length).toBeGreaterThan(4);
  });
});
