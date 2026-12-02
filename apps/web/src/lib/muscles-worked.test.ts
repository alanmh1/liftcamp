import { describe, expect, it } from "vitest";
import { musclesWorkedCopy, musclesWorkedRows } from "./muscles-worked";

const base = {
  primary_muscle: null,
  all_primary_muscles: null,
  secondary_muscles: null,
  sub_muscles: [] as string[],
};

describe("musclesWorkedCopy", () => {
  it("is null when either column is null", () => {
    expect(musclesWorkedCopy(null)).toBeNull();
    expect(musclesWorkedCopy({ muscles_question: null, muscles_md: "Lats." })).toBeNull();
    expect(musclesWorkedCopy({ muscles_question: "Q?", muscles_md: null })).toBeNull();
    expect(musclesWorkedCopy({ muscles_question: "  ", muscles_md: "Lats." })).toBeNull();
  });

  it("returns both when set", () => {
    expect(
      musclesWorkedCopy({
        muscles_question: "What muscles does the pull-up work?",
        muscles_md: "Mostly your lats.",
      }),
    ).toEqual({ question: "What muscles does the pull-up work?", answer: "Mostly your lats." });
  });
});

describe("musclesWorkedRows", () => {
  it("links lats to its sub-muscle hub", () => {
    const rows = musclesWorkedRows({ ...base, primary_muscle: "lats", secondary_muscles: "biceps" });
    expect(rows.primary).toEqual([{ label: "Lats", slug: "lats" }]);
    expect(rows.secondary).toEqual([{ label: "Biceps", slug: "biceps" }]);
  });

  it("leaves Secondary empty when there are none", () => {
    expect(musclesWorkedRows({ ...base, primary_muscle: "chest" }).secondary).toEqual([]);
  });

  it("drops a secondary muscle already in Primary", () => {
    const rows = musclesWorkedRows({
      ...base,
      all_primary_muscles: "chest|triceps",
      secondary_muscles: "triceps|shoulders",
    });
    expect(rows.primary.map((c) => c.label)).toEqual(["Chest", "Triceps"]);
    expect(rows.secondary).toEqual([{ label: "Shoulders", slug: "shoulders" }]);
  });

  it("replaces Shoulders with its sub-muscle, linked to the shoulders page", () => {
    const rows = musclesWorkedRows({
      ...base,
      primary_muscle: "shoulders",
      sub_muscles: ["side-delts"],
    });
    expect(rows.primary).toEqual([{ label: "Side delts", slug: "shoulders" }]);
  });

  it("gives two sub-muscles two chips", () => {
    const rows = musclesWorkedRows({
      ...base,
      primary_muscle: "shoulders",
      sub_muscles: ["front-delts", "side-delts"],
    });
    expect(rows.primary).toEqual([
      { label: "Front delts", slug: "shoulders" },
      { label: "Side delts", slug: "shoulders" },
    ]);
  });

  it("links chest to its region page and leaves neck plain", () => {
    const rows = musclesWorkedRows({ ...base, primary_muscle: "chest", secondary_muscles: "neck" });
    expect(rows.primary).toEqual([{ label: "Chest", slug: "chest" }]);
    expect(rows.secondary).toEqual([{ label: "Neck", slug: null }]);
  });
});
