import { describe, expect, it } from "vitest";

import {
  canCreateCustom,
  findDuplicateExercise,
  classifyCustomExerciseError,
  customExerciseErrorCopy,
  customUsageLine,
  draftProblem,
  draftToRow,
  EMPTY_DRAFT,
  parseCustomExerciseStatus,
  rowToDraft,
  showCustomEntry,
  tidyCustomName,
  trackTypeOf,
  type CustomExerciseDraft,
} from "./custom-exercise";

const ids = { id: "11111111-1111-4111-8111-111111111111", ownerId: "u1" };

const draft: CustomExerciseDraft = {
  name: "  Wide   grip row ",
  primaryMuscle: "upper back",
  secondaryMuscles: ["lats", "upper back", "biceps"],
  subMuscles: [],
  equipment: "cable",
  trackType: "weighted",
  unilateral: false,
};

describe("draftToRow", () => {
  it("tidies the name, drops the primary from the secondaries and marks a compound", () => {
    const row = draftToRow(draft, ids);
    expect(row.name).toBe("Wide grip row");
    expect(row.primary_muscle).toBe("upper back");
    expect(row.secondary_muscles).toBe("lats|biceps");
    expect(row.mechanic).toBe("compound");
    expect(row.weight_type).toBe("standard");
    expect(row.set_type).toBeNull();
    expect(row.owner_id).toBe("u1");
  });

  it("is an isolation with no secondaries and a null string, not an empty one", () => {
    const row = draftToRow({ ...draft, secondaryMuscles: ["upper back"] }, ids);
    expect(row.secondary_muscles).toBeNull();
    expect(row.mechanic).toBe("isolation");
  });

  it("maps the three tracking types", () => {
    expect(draftToRow({ ...draft, trackType: "bodyweight" }, ids)).toMatchObject({
      weight_type: "bodyweight",
      set_type: null,
    });
    expect(draftToRow({ ...draft, trackType: "timed" }, ids)).toMatchObject({
      weight_type: "standard",
      set_type: "cardio",
    });
  });

  it("refuses a draft with no primary muscle", () => {
    expect(() => draftToRow({ ...draft, primaryMuscle: null }, ids)).toThrow();
  });
});

describe("rowToDraft", () => {
  it("round-trips a row", () => {
    const row = draftToRow(draft, ids);
    const back = rowToDraft(row);
    expect(back).toEqual({
      name: "Wide grip row",
      primaryMuscle: "upper back",
      secondaryMuscles: ["lats", "biceps"],
      subMuscles: [],
      equipment: "cable",
      trackType: "weighted",
      unilateral: false,
    });
  });

  it("reads tracking from the columns", () => {
    expect(trackTypeOf({ weight_type: "bodyweight", set_type: null })).toBe("bodyweight");
    expect(trackTypeOf({ weight_type: "standard", set_type: "cardio" })).toBe("timed");
    expect(trackTypeOf({ weight_type: "standard", set_type: null })).toBe("weighted");
    expect(trackTypeOf({})).toBe("weighted");
  });
});

describe("sub-muscles", () => {
  const triceps: CustomExerciseDraft = { ...draft, primaryMuscle: "triceps", subMuscles: ["triceps-long-head"] };

  it("round-trips through draftToRow and rowToDraft", () => {
    const row = draftToRow(triceps, ids);
    expect(row.sub_muscles).toEqual(["triceps-long-head"]);
    expect(rowToDraft(row).subMuscles).toEqual(["triceps-long-head"]);
  });

  it("writes an empty array when none are picked", () => {
    expect(draftToRow(draft, ids).sub_muscles).toEqual([]);
  });

  it("drops a sub-muscle that belongs to another muscle", () => {
    const row = draftToRow({ ...triceps, subMuscles: ["rear-delts", "triceps-lateral-head"] }, ids);
    expect(row.sub_muscles).toEqual(["triceps-lateral-head"]);
  });

  it("caps at 2", () => {
    const row = draftToRow(
      { ...draft, primaryMuscle: "shoulders", subMuscles: ["front-delts", "side-delts", "rear-delts"] },
      ids,
    );
    expect(row.sub_muscles).toEqual(["front-delts", "side-delts"]);
  });

  it("reads unknown values and a missing column as nothing", () => {
    const row = draftToRow(triceps, ids);
    expect(rowToDraft({ ...row, sub_muscles: ["junk", "triceps-long-head"] }).subMuscles).toEqual(["triceps-long-head"]);
    expect(rowToDraft({ ...row, sub_muscles: undefined }).subMuscles).toEqual([]);
    expect(rowToDraft({ ...row, sub_muscles: null }).subMuscles).toEqual([]);
  });
});

describe("draftProblem", () => {
  it("wants a name of at least two characters, then a muscle", () => {
    expect(draftProblem(EMPTY_DRAFT)).toBe("Give it a name.");
    expect(draftProblem({ ...EMPTY_DRAFT, name: " a " })).toBe("Give it a name.");
    expect(draftProblem({ ...EMPTY_DRAFT, name: "ab" })).toBe("Pick the main muscle it works.");
    expect(draftProblem({ ...EMPTY_DRAFT, name: "ab", primaryMuscle: "abs" })).toBeNull();
  });

  it("caps the name at 60", () => {
    expect(draftProblem({ ...EMPTY_DRAFT, name: "x".repeat(61), primaryMuscle: "abs" })).toMatch(/under 60/);
    expect(draftProblem({ ...EMPTY_DRAFT, name: "x".repeat(60), primaryMuscle: "abs" })).toBeNull();
  });

  it("tidies before measuring", () => {
    expect(tidyCustomName("  a \n b  ")).toBe("a b");
  });
});

describe("status", () => {
  it("parses the RPC shape and nothing else", () => {
    expect(parseCustomExerciseStatus({ enabled: true, pro: false, used: 2, limit: 5, member: true })).toEqual({
      enabled: true,
      available: false,
      pro: false,
      used: 2,
      limit: 5,
    });
    expect(parseCustomExerciseStatus({ enabled: false, available: true, pro: false, used: 0, limit: 5 })?.available).toBe(
      true,
    );
    expect(parseCustomExerciseStatus(null)).toBeNull();
    expect(parseCustomExerciseStatus({ enabled: "yes" })).toBeNull();
    expect(parseCustomExerciseStatus("{}")).toBeNull();
  });

  const base = { available: false };

  it("gates creation on the flag, then the cap unless Pro", () => {
    expect(canCreateCustom(null)).toBe(false);
    expect(canCreateCustom({ ...base, enabled: false, pro: true, used: 0, limit: 5 })).toBe(false);
    expect(canCreateCustom({ ...base, enabled: true, pro: false, used: 4, limit: 5 })).toBe(true);
    expect(canCreateCustom({ ...base, enabled: true, pro: false, used: 5, limit: 5 })).toBe(false);
    expect(canCreateCustom({ ...base, enabled: true, pro: true, used: 50, limit: 5 })).toBe(true);
    expect(canCreateCustom({ ...base, enabled: true, pro: false, used: 0, limit: 0 })).toBe(false);
  });

  it("writes the usage line for free users only", () => {
    expect(customUsageLine({ ...base, enabled: true, pro: false, used: 3, limit: 5 })).toBe("3 of 5 used");
    expect(customUsageLine({ ...base, enabled: true, pro: true, used: 3, limit: 5 })).toBeNull();
  });

  it("shows the way in to members with the flag, and to guests only when it is on for everyone", () => {
    const off = { enabled: false, available: false, pro: false, used: 0, limit: 5 };
    const grant = { ...off, enabled: true };
    const global = { ...off, available: true };
    expect(showCustomEntry(null, false)).toBe(false);
    expect(showCustomEntry(off, false)).toBe(false);
    expect(showCustomEntry(grant, false)).toBe(true);
    expect(showCustomEntry(global, false)).toBe(false);
    expect(showCustomEntry(global, true)).toBe(true);
    expect(showCustomEntry(off, true)).toBe(false);
  });
});

describe("findDuplicateExercise", () => {
  const library = [
    { id: "c1", name: "T-Bar Row", owner_id: null },
    { id: "u1", name: "Wide grip row", owner_id: "me" },
    { id: "u2", name: "Old one", owner_id: "me", archived_at: "2026-10-01T00:00:00Z" },
  ];

  it("ignores case, spacing and punctuation", () => {
    expect(findDuplicateExercise("t bar row", library)).toEqual({ kind: "catalog", exercise: library[0] });
    expect(findDuplicateExercise("  WIDE-GRIP ROW ", library)).toEqual({ kind: "own", exercise: library[1] });
  });

  it("is null for a free name, an empty name, or a deleted custom one", () => {
    expect(findDuplicateExercise("Pendlay row", library)).toBeNull();
    expect(findDuplicateExercise("   ", library)).toBeNull();
    expect(findDuplicateExercise("old one", library)).toBeNull();
  });

  it("leaves out the row being edited", () => {
    expect(findDuplicateExercise("Wide grip row", library, "u1")).toBeNull();
  });

  it("prefers the user's own over a catalog row with the same name", () => {
    const both = [...library, { id: "u3", name: "T Bar Row", owner_id: "me" }];
    expect(findDuplicateExercise("t-bar row", both)?.kind).toBe("own");
  });
});

describe("classifyCustomExerciseError", () => {
  it("reads the trigger's three refusals", () => {
    expect(classifyCustomExerciseError({ code: "P0001", message: "custom_exercise_off" })).toEqual({ kind: "off" });
    expect(classifyCustomExerciseError({ code: "P0001", message: "custom_exercise_limit: 5" })).toEqual({
      kind: "limit",
      limit: 5,
    });
    expect(classifyCustomExerciseError({ code: "P0001", message: "custom_exercise_invalid: pick a primary muscle" })).toEqual({
      kind: "invalid",
      detail: "pick a primary muscle",
    });
  });

  it("treats a transport failure as offline and anything else as unknown", () => {
    expect(classifyCustomExerciseError({ code: "", message: "TypeError: Network request failed" })).toEqual({
      kind: "offline",
    });
    expect(classifyCustomExerciseError(null)).toEqual({ kind: "offline" });
    expect(classifyCustomExerciseError({ code: "42501", message: "new row violates row-level security" })).toEqual({
      kind: "unknown",
      message: "new row violates row-level security",
    });
  });

  it("has copy for each kind, with no colons", () => {
    for (const e of [
      { kind: "off" as const },
      { kind: "limit" as const, limit: 5 },
      { kind: "invalid" as const, detail: "weight type" },
      { kind: "offline" as const },
      { kind: "unknown" as const, message: "x" },
    ]) {
      const copy = customExerciseErrorCopy(e);
      expect(copy.length).toBeGreaterThan(0);
      expect(copy).not.toContain(":");
    }
    expect(customExerciseErrorCopy({ kind: "limit", limit: 5 })).toBe("You've used your 5 free custom exercises.");
  });
});
