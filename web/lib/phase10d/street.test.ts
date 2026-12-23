import { expect, it } from "vitest";
import house from "../phase10/fixtures/240-40x54-G+1-corner-f.json";
import { buildScene, type SceneInput } from "../phase10/scene3d";
import { siteParts } from "../phase10b/scene3dx";
import { street } from "./look";
import { toPlan } from "./furniture3d";

const input = house as unknown as SceneInput;
const gate: [number, number] = [18.5, 8];

function renderStreet(corners: number[][], roadWidth = 30) {
  const data = {
    ...input,
    site: { corners, front: [0], edges: [{ tag: "road", road_width_ft: roadWidth }] },
  };
  const scene = buildScene(data);
  const { road, parts } = siteParts(data, scene);
  return { road: road!, gateLeaf: parts.find(p => p.id === "gate-0")!, ...street(road, gate, scene) };
}

it.each([
  { order: "clockwise", corners: [[40, 0], [0, 0], [0, 54], [40, 54]] },
  { order: "anticlockwise", corners: [[0, 0], [40, 0], [40, 54], [0, 54]] }
])("keeps the street of a $order plot and the whole parked car outside the ground floor", ({ corners }) => {
  const { cars, road, parts, gateLeaf } = renderStreet(corners);
  expect(cars).toHaveLength(1);
  const [car] = cars;
  expect(car.y).toBeLessThan(0);
  expect(road[2][1]).toBe(-30);
  expect(gateLeaf.c[1]).toBeLessThan(0);
  expect(parts.every(part => part.c[1] < 0)).toBe(true);
  for (const x of [-3, 3]) for (const y of [-7.3, 7.3]) {
    const [px, py] = toPlan(car, x, y);
    expect(px).toBeGreaterThan(0);
    expect(px).toBeLessThan(40);
    expect(py).toBeLessThan(-4);
    expect(py).toBeGreaterThan(-30);
  }
});

it("respects the selected road width and doesn't park in a narrow lane", () => {
  const corners = [[0, 0], [40, 0], [40, 54], [0, 54]];
  const narrow = renderStreet(corners, 12);
  expect(narrow.road[2][1]).toBe(-12);
  expect(narrow.cars).toHaveLength(0);
  const wide = renderStreet(corners, 24);
  expect(wide.road[2][1]).toBe(-24);
  expect(wide.cars).toHaveLength(1);
  expect(wide.cars[0].y - wide.cars[0].w / 2).toBeGreaterThan(-24);
});

it("uses the outside of a vertical front edge, too", () => {
  const { road, cars } = renderStreet([[0, 0], [0, 54], [40, 54], [40, 0]]);
  expect(road[2][0]).toBe(-30);
  expect(cars[0].x).toBeLessThan(-4);
  expect(cars[0].y).toBeGreaterThan(7.5);
  expect(cars[0].y).toBeLessThan(54 - 7.5);
});

it("moves the car if only its bumper would clip a projecting part of the plot", () => {
  const { cars } = renderStreet([[0, 0], [40, 0], [40, -10], [35, -10], [35, -34], [55, -34], [55, 54], [0, 54]]);
  expect(cars).toHaveLength(1);
  expect(cars[0].x + cars[0].d / 2).toBeLessThan(35);
});

it("skips the street car when another wing of a concave plot fills the whole lane", () => {
  const { cars } = renderStreet([[0, 0], [40, 0], [40, -10], [-5, -10], [-5, -34], [55, -34], [55, 54], [0, 54]]);
  expect(cars).toHaveLength(0);
});

it("keeps the car clear of the actual building when an older site is offset from the drawing", () => {
  const { cars } = renderStreet([[0, 45], [40, 45], [40, 99], [0, 99]]);
  expect(cars).toHaveLength(0);
});
