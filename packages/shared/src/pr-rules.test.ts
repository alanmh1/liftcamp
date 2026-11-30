import { describe, expect, it } from "vitest";

import { computePrSetIds } from "./pr";
import {
  applySet,
  baselineFrom,
  emptyBaseline,
  judgeSet,
  recordEstimate,
  restoreBaseline,
  storeBaseline,
  weightKey,
  type PrBaseline,
  type PrKind,
  type PrRuleSet,
} from "./pr-rules";
import { estimatedMaxKg } from "./strength-standards";

const standard = { weight_type: "standard" };
const bodyweightType = { weight_type: "bodyweight" };

const set = (weight_value: number | null, reps: number | null, extra: Partial<PrRuleSet> = {}): PrRuleSet => ({
  weight_value,
  reps,
  completed: true,
  ...extra,
});

/** Judges then folds each set in order, as a running check does. */
function run(
  sets: readonly PrRuleSet[],
  exercise: { weight_type?: string | null } = standard,
  bodyweight: number | null | ((i: number) => number | null) = null,
  b: PrBaseline = emptyBaseline(),
): PrKind[][] {
  return sets.map((s, i) => {
    const bw = typeof bodyweight === "function" ? bodyweight(i) : bodyweight;
    const kinds = judgeSet(b, s, exercise, bw);
    applySet(b, s, exercise, bw);
    return kinds;
  });
}

describe("pr-rules", () => {
  it("1. Justin's sequence: 130 × 23 earns nothing, 170 × 10 earns reps and e1rm", () => {
    const [, light, today] = run([set(170, 8), set(130, 23), set(170, 10)]);
    expect(light).toEqual([]);
    expect(today).toEqual(["reps", "e1rm"]);
    expect(recordEstimate(170, 8)).toBeCloseTo(215.33, 2);
    expect(recordEstimate(130, 23)).toBeNull();
    expect(recordEstimate(170, 10)).toBeCloseTo(226.67, 2);

    // The History ribbons: the 9 Nov ribbon goes, today's set gets one.
    const history = [
      { id: "nov2", weight: null, weight_value: 170, reps: 8, created_at: "2026-11-02" },
      { id: "nov9", weight: null, weight_value: 130, reps: 23, created_at: "2026-11-09" },
      { id: "nov30", weight: null, weight_value: 170, reps: 10, created_at: "2026-11-30" },
    ];
    expect([...computePrSetIds(history, standard, null)]).toEqual(["nov2", "nov30"]);
  });

  it("2. more reps at the same weight earns reps with no estimate on either set", () => {
    const [, second] = run([set(100, 13), set(100, 14)]);
    expect(recordEstimate(100, 13)).toBeNull();
    expect(recordEstimate(100, 14)).toBeNull();
    expect(second).toEqual(["reps"]);
  });

  it("3. heavier with a lower estimate earns weight only", () => {
    expect(recordEstimate(100, 5)).toBeCloseTo(116.67, 2);
    expect(recordEstimate(105, 3)).toBeCloseTo(115.5, 2);
    const [, heavier] = run([set(100, 5), set(105, 3)]);
    expect(heavier).toEqual(["weight"]);
  });

  it("4. a single's estimate is its load", () => {
    expect(recordEstimate(140, 1)).toBe(140);
    expect(recordEstimate(62.5, 1)).toBe(62.5);
  });

  it("5. a bodyweight exercise keys on the logged weight, so a lighter lifter still earns reps", () => {
    const [, second] = run([set(0, 8), set(0, 10)], bodyweightType, (i) => (i === 0 ? 180 : 175));
    expect(second).toContain("reps");
    expect(second).not.toContain("weight");
  });

  it("6. a drop set at a new, lighter weight earns nothing", () => {
    const [, drop] = run([set(100, 8), set(80, 10)]);
    expect(drop).toEqual([]);
  });

  it("7. weights match to the nearest 0.25", () => {
    expect(weightKey(77.27)).toBe(weightKey(77.3));
    expect(weightKey(77.0)).not.toBe(weightKey(77.5));
    // So 77.3 after 77.27 is the same weight: more reps is a reps PR, not a weight PR.
    const [, again] = run([set(77.27, 8), set(77.3, 9)]);
    expect(again).toEqual(["reps", "e1rm"]);
  });

  it("8. an empty baseline gives weight and e1rm, or weight alone with no estimate", () => {
    expect(judgeSet(emptyBaseline(), set(100, 5), standard, null)).toEqual(["weight", "e1rm"]);
    expect(judgeSet(emptyBaseline(), set(100, 15), standard, null)).toEqual(["weight"]);
  });

  it("9. warm-ups and unfinished sets earn nothing and leave the baseline alone", () => {
    const b = baselineFrom([set(100, 5)], standard, null);
    const before = storeBaseline(b);
    const warmup = set(200, 5, { set_type: "warmup" });
    const unticked = set(200, 5, { completed: false });
    expect(judgeSet(b, warmup, standard, null)).toEqual([]);
    expect(judgeSet(b, unticked, standard, null)).toEqual([]);
    applySet(b, warmup, standard, null);
    applySet(b, unticked, standard, null);
    expect(storeBaseline(b)).toEqual(before);
  });
});

describe("recordEstimate", () => {
  it("stops at 12 reps, as estimatedMaxKg does", () => {
    for (const reps of [0, 1, 2, 5, 12, 13, 20]) {
      expect(recordEstimate(100, reps)).toBe(estimatedMaxKg(100, reps));
    }
    expect(recordEstimate(100, null)).toBeNull();
    expect(recordEstimate(null, 5)).toBeNull();
  });
});

describe("judgeSet", () => {
  it("does not change the baseline", () => {
    const b = baselineFrom([set(100, 5)], standard, null);
    const before = storeBaseline(b);
    judgeSet(b, set(120, 5), standard, null);
    expect(storeBaseline(b)).toEqual(before);
  });

  it("gives cardio nothing", () => {
    expect(judgeSet(emptyBaseline(), set(10, 30), { weight_type: "standard", set_type: "cardio" }, null)).toEqual([]);
  });
});

describe("storeBaseline", () => {
  it("survives JSON, which turns a Map into {}", () => {
    const b = baselineFrom([set(100, 5), set(80, 10)], standard, null);
    const back = restoreBaseline(JSON.parse(JSON.stringify(storeBaseline(b))));
    expect(back).toEqual(b);
    expect(back?.repsAtWeight.get(80)).toBe(10);
  });

  it("reads null and junk as no baseline", () => {
    expect(restoreBaseline(null)).toBeNull();
    expect(restoreBaseline("x")).toBeNull();
  });
});
