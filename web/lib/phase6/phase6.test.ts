import { describe, expect, it } from "vitest";

import {
  applyTags, limitMessage, maxFloorsNow, parseRupees, rupeesInWords, saveProblems, setFloor, setFloorCount, toggle,
  type Brief, type FloorLimit,
} from "./brief";

const LIMIT_400: FloorLimit = {
  known: true, allowed: 2, rules_allow: 2, app_max: 4, rule_id: "height.house_max_storeys.400_plus",
  clause: "25-2.2.2", page: 275, assumed: false, plot_area_sqyd: 400, max_covered_sqft: [2400, 2400], text: "",
};
const B: Brief = {
  household: { members: 5, elderly: false, disabled: false, cars: 1, floor_later: false },
  floors: [{ level: 0, use: "parents", bedrooms: 2, extras: ["drawing", "dining"] }],
  budget_pkr: 20_000_000,
  style: { style: "modern", materials: [], colours: [], photo_file_id: null, tags_from_photo: false, tags_confirmed: false },
  text: null,
};

describe("floors", () => {
  it("adds family floors on top and removes from the top", () => {
    const three = setFloorCount(B, 3);
    expect(three.floors.map((f) => [f.level, f.use, f.bedrooms])).toEqual([[0, "parents", 2], [1, "family", 3], [2, "family", 3]]);
    expect(setFloorCount(three, 1).floors).toEqual(B.floors);
  });
  it("a floor added later takes one of the allowed floors", () => {
    expect(maxFloorsNow(LIMIT_400, B)).toBe(2);
    expect(maxFloorsNow(LIMIT_400, { ...B, household: { ...B.household, floor_later: true } })).toBe(1);
  });
  it("the refusal names the clause", () => {
    expect(limitMessage(LIMIT_400, B)).toContain("clause 25-2.2.2, page 275");
    expect(limitMessage(LIMIT_400, B)).toContain("at most 2 floors");
  });
  it("save is blocked above the limit", () => {
    expect(saveProblems(setFloorCount(B, 3), LIMIT_400)[0]).toContain("25-2.2.2");
    expect(saveProblems(setFloorCount(B, 2), LIMIT_400)).toEqual([]);
    expect(saveProblems(B, { ...LIMIT_400, known: false })[0]).toContain("plot");
  });
  it("setFloor changes one floor only", () => {
    const two = setFloor(setFloorCount(B, 2), 1, { use: "rental" });
    expect(two.floors.map((f) => f.use)).toEqual(["parents", "rental"]);
  });
});

describe("budget", () => {
  it("reads crore, lakh and plain rupees", () => {
    expect(parseRupees("3 crore")).toBe(30_000_000);
    expect(parseRupees("2.5 cr")).toBe(25_000_000);
    expect(parseRupees("75 lakh")).toBe(7_500_000);
    expect(parseRupees("Rs. 2,50,00,000")).toBe(25_000_000);
    expect(parseRupees("25000000")).toBe(25_000_000);
    expect(parseRupees("lots")).toBeNull();
  });
  it("writes rupees in words", () => {
    expect(rupeesInWords(30_000_000)).toBe("3 crore");
    expect(rupeesInWords(25_500_000)).toBe("2.55 crore");
    expect(rupeesInWords(7_500_000)).toBe("75 lakh");
    expect(rupeesInWords(null)).toBe("");
  });
  it("a budget out of range blocks saving", () => {
    expect(saveProblems({ ...B, budget_pkr: 500 }, LIMIT_400)[0]).toContain("budget");
  });
});

describe("style", () => {
  it("photo tags need the confirm tick", () => {
    const s = applyTags(B.style, "file-1", { style: null, materials: ["glass"], colours: ["white", "grey"] });
    expect(s).toMatchObject({ style: "modern", materials: ["glass"], colours: ["white", "grey"], photo_file_id: "file-1", tags_from_photo: true, tags_confirmed: false });
    expect(saveProblems({ ...B, style: s }, LIMIT_400)).toEqual(["Confirm the style tags from the photo."]);
    expect(saveProblems({ ...B, style: { ...s, tags_confirmed: true } }, LIMIT_400)).toEqual([]);
  });
  it("toggle adds and removes", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});
