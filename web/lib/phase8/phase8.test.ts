import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import OptionsView from "../../app/projects/[id]/generate/OptionsView";
import { ApiError } from "../api";
import {
  DEFAULT_WEIGHTS, floorDrawing, floorsOf, pkr, pollJob, rankOptions, startError, total,
  type Job, type LayoutOption, type Scores, type Weights,
} from "./layout";
import sample from "./sample-job.json";

// A real answer from the solver (small two-floor house, 30 x 60 ft plot).
const job = sample as unknown as Job;
const options = job.options as LayoutOption[];

const S = (area: number, cost: number, daylight: number, privacy: number): Scores => ({ area, cost, daylight, privacy });
const W = (area: number, cost: number, daylight: number, privacy: number): Weights => ({ area, cost, daylight, privacy });

// Same five cases as api/tests/phase8/test_weights.py
const o = (label: string, ...v: [number, number, number, number]) => ({ label, scores: S(...v) });
const CASES: [{ label: string; scores: Scores }[], Weights, string[]][] = [
  [[o("A", 80, 40, 50, 50), o("B", 40, 80, 50, 50)], W(100, 0, 0, 0), ["A", "B"]],
  [[o("A", 80, 40, 50, 50), o("B", 40, 80, 50, 50)], W(0, 100, 0, 0), ["B", "A"]],
  [[o("A", 60, 60, 90, 20), o("B", 60, 60, 20, 90), o("C", 60, 60, 55, 55)], W(0, 0, 70, 30), ["A", "C", "B"]],
  [[o("A", 60, 60, 90, 20), o("B", 60, 60, 20, 90), o("C", 60, 60, 55, 55)], W(0, 0, 30, 70), ["B", "C", "A"]],
  [[o("A", 70, 70, 40, 40), o("B", 50, 50, 70, 70), o("C", 90, 20, 60, 60), o("D", 30, 90, 50, 50),
    o("E", 60, 60, 60, 60)], DEFAULT_WEIGHTS, ["E", "B", "C", "A", "D"]],   // B and C tie at 59: B first
];

describe("weights and ranking", () => {
  it("defaults to 30, 25, 25, 20", () => {
    expect(DEFAULT_WEIGHTS).toEqual(W(30, 25, 25, 20));
  });

  it("works out the weighted total", () => {
    expect(total(S(100, 0, 0, 0), W(1, 1, 1, 1))).toBe(25);
    expect(total(S(80, 60, 40, 20))).toBe(Math.round((80 * 30 + 60 * 25 + 40 * 25 + 20 * 20)) / 100);
    expect(total(S(80, 60, 40, 20), W(0, 0, 0, 0))).toBe(0);
  });

  it.each(CASES.map((c, i) => [i + 1, ...c] as const))("case %i orders the options as expected", (_n, opts, w, expected) => {
    expect(rankOptions(opts, w).map((x) => x.label)).toEqual(expected);
  });

  it("gives ranks 1 to n", () => {
    expect(rankOptions(CASES[4][0]).map((o) => o.rank)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("polling a job", () => {
  it("asks until the job is finished, and calls back each time", async () => {
    const answers: Partial<Job>[] = [
      { status: "queued", progress: 0 }, { status: "running", progress: 40 }, { status: "finished", progress: 100 },
    ];
    let n = 0;
    const seen: number[] = [];
    const sleeps: number[] = [];
    const last = await pollJob("j", (j) => seen.push(j.progress), {
      everyMs: 2000,
      fetchJob: async () => ({ ...job, ...answers[n++] }) as Job,
      sleep: async (ms) => { sleeps.push(ms); },
    });
    expect(last.status).toBe("finished");
    expect(seen).toEqual([0, 40, 100]);
    expect(sleeps).toEqual([2000, 2000]);
  });

  it("stops at killed or failed", async () => {
    const last = await pollJob("j", () => {}, {
      fetchJob: async () => ({ ...job, status: "killed", error: "Stopped" }) as Job, sleep: async () => {},
    });
    expect(last.status).toBe("killed");
  });

  it("stops when the page is closed", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(pollJob("j", () => {}, { signal: ctrl.signal, fetchJob: async () => job, sleep: async () => {} }))
      .rejects.toThrow();
  });

  it("explains the start errors in plain words", () => {
    expect(startError(new ApiError(429, "busy"))).toContain("2 layout jobs");
    expect(startError(new ApiError(503, "down"))).toContain("worker");
    expect(startError(new ApiError(409, "Draw and save the plot first."))).toBe("Draw and save the plot first.");
  });
});

describe("drawing an option", () => {
  it("draws every room of a floor at plan size", () => {
    const o = options[0];
    for (const f of o.plan.floors) {
      const d = floorDrawing(o, f.level);
      expect(d.rooms.length).toBe(f.rooms.length);
      const r = f.rooms[0];
      const dr = d.rooms.find((x) => x.id === r.id)!;
      expect(dr.w).toBe(r.width_ft);
      expect(dr.h).toBe(r.length_ft);
      // y is flipped: the room's top edge in plan becomes its y in the drawing
      const ground = o.detail.outline["0"];
      expect(dr.y).toBeCloseTo(ground[3] + 2 - (r.y_ft + r.length_ft));
    }
  });

  it("uses the same view on every floor so floors line up", () => {
    const o = options[0];
    const views = o.plan.floors.map((f) => JSON.stringify(floorDrawing(o, f.level).view));
    expect(new Set(views).size).toBe(1);
  });

  it("draws doors only on their own floor (open arches have no door), with one main door", () => {
    const o = options[0];
    const d0 = floorDrawing(o, 0);
    expect(d0.doors.length).toBe(o.detail.doors.filter((x) => x.level === 0 && !x.open).length);
    expect(d0.doors.filter((x) => x.main).length).toBe(1);
  });

  it("lists the floors and formats rupees", () => {
    expect(floorsOf(options)).toEqual([0, 1]);
    expect(pkr(25_000_000)).toBe("Rs 2.50 crore");
    expect(pkr(4_550_000)).toBe("Rs 45.5 lakh");
  });
});

describe("options view", () => {
  it("shows every option with its four scores, sliders and a floor switcher", () => {
    const html = renderToStaticMarkup(createElement(OptionsView, {
      options, weights: DEFAULT_WEIGHTS, onWeights: () => {}, onChoose: () => {}, choosing: null,
    }));
    for (const o of options) expect(html).toContain(`Option ${o.label}`);
    for (const k of ["Area", "Cost", "Daylight", "Privacy"]) expect(html).toContain(k);
    expect((html.match(/type="range"/g) ?? []).length).toBe(4);
    expect(html).toContain("Ground floor");
    expect(html).toContain("First floor");
    expect(html).toContain("Use this option");
  });
});
