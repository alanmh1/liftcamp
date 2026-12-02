import { describe, expect, it } from "vitest";
import { exercisePageFaq, exerciseTitle, howToStepName } from "./exercise-meta";
import type { BeginnerNotes } from "./public-catalog.functions";

describe("howToStepName", () => {
  it("takes the clause before the first comma or period", () => {
    expect(howToStepName("Lie back on a flat bench, feet flat on the floor.", 1)).toBe(
      "Lie back on a flat bench",
    );
    expect(howToStepName("Unrack the bar. Hold it over your chest.", 2)).toBe("Unrack the bar");
  });

  it("skips a leading From the starting position clause", () => {
    expect(
      howToStepName("From the starting position, breathe in and lower the bar to your chest.", 2),
    ).toBe("Breathe in and lower the bar to your chest");
    expect(howToStepName("From the starting position.", 3)).toBe("From the starting position");
  });

  it("caps at 60 characters on a word boundary", () => {
    const name = howToStepName(
      "Keeping your back straight and your core braced throughout the whole movement lower the weight",
      3,
    );
    expect(name.length).toBeLessThanOrEqual(60);
    expect(name).toBe("Keeping your back straight and your core braced throughout");
  });

  it("falls back to Step N for an empty step", () => {
    expect(howToStepName("  ", 4)).toBe("Step 4");
  });
});

describe("exerciseTitle", () => {
  it("leads with the how-to question on pages with beginner notes", () => {
    expect(exerciseTitle("Leg Press", true)).toBe("How to Do Leg Press Correctly: Muscles Worked");
    expect(exerciseTitle("Pushups", true)).toBe("How to Do Pushups Correctly: Muscles Worked");
  });

  it("drops pieces until the title fits in 60 characters", () => {
    expect(exerciseTitle("Incline Dumbbell Bench With Palms Facing In", true)).toBe(
      "How to Do Incline Dumbbell Bench With Palms Facing In",
    );
    expect(exerciseTitle("Cable Rope Overhead Triceps Extension", true)).toBe(
      "How to Do Cable Rope Overhead Triceps Extension Correctly",
    );
  });

  it("keeps the old template for names that don't read as a phrase", () => {
    expect(exerciseTitle("Walking, Treadmill", true)).toBe(
      "Walking, Treadmill: How to and Muscles Worked",
    );
    expect(exerciseTitle("Triceps Pushdown - Rope Attachment", true)).toBe(
      "Triceps Pushdown - Rope Attachment: Muscles Worked",
    );
  });

  it("keeps the old template on pages without notes", () => {
    expect(exerciseTitle("Leg Press", false)).toBe("Leg Press: How to and Muscles Worked");
  });
});

describe("exercisePageFaq", () => {
  const notes: BeginnerNotes = {
    updated_at: "2026-12-01T00:00:00Z",
    block_heading: null,
    starting_weight_md: "Start with the empty bar.",
    form_breakdown_md: "Elbows flare.",
    substitution_heading: "If the bar is taken",
    substitution_md: "Use dumbbells.",
    substitutes: [],
    muscles_question: null,
    muscles_md: null,
  };

  it("puts the muscle question first when both columns are set", () => {
    const faq = exercisePageFaq("Pull-Up", {
      ...notes,
      muscles_question: "What muscles does the pull-up work?",
      muscles_md: "Mostly your lats,\n\nwith biceps helping.",
    });
    expect(faq).toHaveLength(3);
    expect(faq[0]).toEqual({
      q: "What muscles does the pull-up work?",
      a: "Mostly your lats, with biceps helping.",
    });
    expect(faq[1]!.q).toBe("What weight should I start with on the pull-up?");
  });

  it("has the two beginner questions when either column is null", () => {
    expect(exercisePageFaq("Pull-Up", notes)).toHaveLength(2);
    expect(
      exercisePageFaq("Pull-Up", { ...notes, muscles_question: "What muscles does the pull-up work?" }),
    ).toHaveLength(2);
  });
});
