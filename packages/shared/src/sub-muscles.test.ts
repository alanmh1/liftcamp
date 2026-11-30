import { describe, expect, it } from "vitest";

import { CANONICAL_MUSCLES } from "./muscle-vocab";
import {
  SUB_MUSCLES,
  isSubMuscle,
  subMuscleLabel,
  subMuscleList,
  subMuscleParent,
  subMuscleShortLabel,
  subMusclesFor,
} from "./sub-muscles";

describe("SUB_MUSCLES", () => {
  it("hangs every key off a canonical muscle", () => {
    const canon: readonly string[] = CANONICAL_MUSCLES;
    for (const s of SUB_MUSCLES) expect(canon).toContain(s.parent);
  });

  it("has unique keys", () => {
    const keys = SUB_MUSCLES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("subMusclesFor", () => {
  it("lists a muscle's sub-muscles in vocabulary order", () => {
    expect(subMusclesFor("shoulders")).toEqual(["front-delts", "side-delts", "rear-delts", "rotator-cuff"]);
    expect(subMusclesFor("biceps")).toEqual(["biceps-long-head", "biceps-short-head", "brachialis"]);
  });

  it("is empty for a muscle with none, or no muscle", () => {
    expect(subMusclesFor("quads")).toEqual([]);
    expect(subMusclesFor(null)).toEqual([]);
    expect(subMusclesFor(undefined)).toEqual([]);
  });
});

describe("labels", () => {
  it("has a short form for chips and a full form elsewhere", () => {
    expect(subMuscleShortLabel("triceps-long-head")).toBe("Long head");
    expect(subMuscleLabel("triceps-long-head")).toBe("Triceps long head");
    expect(subMuscleLabel("rear-delts")).toBe("Rear delts");
  });

  it("knows each key's parent", () => {
    expect(subMuscleParent("brachialis")).toBe("biceps");
  });
});

describe("subMuscleList", () => {
  it("keeps known keys in order and drops junk and repeats", () => {
    expect(subMuscleList(["rear-delts", "nonsense", "rotator-cuff", "rear-delts", ""])).toEqual([
      "rear-delts",
      "rotator-cuff",
    ]);
  });

  it("is empty for null, undefined or a non-array", () => {
    expect(subMuscleList(null)).toEqual([]);
    expect(subMuscleList(undefined)).toEqual([]);
    expect(subMuscleList("rear-delts" as unknown as string[])).toEqual([]);
  });

  it("narrows with isSubMuscle", () => {
    expect(isSubMuscle("side-delts")).toBe(true);
    expect(isSubMuscle("Side delts")).toBe(false);
    expect(isSubMuscle(3)).toBe(false);
  });
});
