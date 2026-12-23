import { expect, it } from "vitest";
import { frameBudget, resolutionBudget, smallDevice } from "./quality";

it("starts in light mode on older laptops and low-memory devices", () => {
  expect(smallDevice({hardwareConcurrency:4, deviceMemory:8})).toBe(true);
  expect(smallDevice({hardwareConcurrency:12, deviceMemory:4})).toBe(true);
  expect(smallDevice({hardwareConcurrency:8})).toBe(false);
  expect(smallDevice({})).toBe(false);
});

it("bounds fullscreen pixel cost even on high-DPI screens", () => {
  const pixels = 3840 * 2160;
  for (const [soft, light, inside, cap] of [[true,true,true,310000],[false,true,false,1200000],[false,false,true,3100000]] as const) {
    const {low,high} = resolutionBudget(3840,2160,2,light,soft,inside);
    expect(low).toBeLessThanOrEqual(high);
    expect(Math.round(high*high*pixels)).toBeLessThanOrEqual(cap);
  }
});

it("ignores idle pauses, drops detail on sustained slow frames and recovers gradually", () => {
  const step=frameBudget({low:.6,high:1});
  for(let i=0;i<20;i++) expect(step(4)).toBe(1);
  for(let i=0;i<100;i++) step(.06);
  expect(step(.06)).toBe(.6);
  for(let i=0;i<1000;i++) step(.016);
  expect(step(.016)).toBe(1);
});
