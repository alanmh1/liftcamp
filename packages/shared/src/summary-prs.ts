// The workout summary's personal records (docs/summary-prs-spec.md, section 1).
// Pure, no React, no Supabase. The history comes from the account-wide scan
// the History and Profile screens already read, so there is no new query.
//
// What counts as a PR is pr-rules.ts, shared with the History ribbons and
// the workout screen (docs/pr-types-spec.md, section 4). The History
// ribbons mark a first-ever session's climbing sets; here a first session
// marks nothing, because there is nothing to beat.

import { formatCardioSet } from "./cardio";
import {
  baselineFrom,
  isEmptyBaseline,
  judgeSet,
  recordWeight,
  setEstimate,
  weightKey,
  type PrBaseline,
  type PrKind,
} from "./pr-rules";
import { effectiveLoad, formatSetWeight } from "./set-weight";
import { asWeightUnit, tidyWeight } from "./units";
import { isWarmupSet } from "./working-sets";

/** One set as the summary and the scan both hold it, already in the user's unit. */
export type SummaryPrSet = {
  id: string;
  weight: string | null;
  weight_value: number | null;
  reps: number | null;
  completed: boolean;
  set_type?: string | null;
  position?: number;
};

type PrExercise = { weight_type?: string | null; set_type?: string | null };

/** One `workout_exercises` row of the workout just finished. */
export type SummaryPrRow = {
  exerciseId: string;
  exercise: PrExercise;
  sets: readonly SummaryPrSet[];
};

/** One scan row (ScanRow in apps/mobile data/history.ts), for the history before this workout. */
export type SummaryPrHistoryRow = {
  workout_id: string;
  exercise_id: string;
  exercises: PrExercise | null;
  workouts: { finished_at: string | null } | null;
  sets: readonly SummaryPrSet[] | null;
};

/** A set as the PR row prints it. */
export type PrSetFigures = {
  setId: string;
  /** The legacy text weight, for a set with no numeric one. */
  weight: string | null;
  /** The logged weight in the user's unit (the added load for a bodyweight exercise). */
  weightValue: number | null;
  /** What the estimate is scored on: the weight, or bodyweight plus it. Null for a bodyweight exercise with no bodyweight. */
  load: number | null;
  /** What the weight and reps kinds compare (`recordWeight` in pr-rules). */
  recordWeight: number;
  reps: number;
  /** `recordEstimate` on `load`; null past 12 reps. */
  estimatedMax: number | null;
};

export type PrGain = { kind: "weight"; amount: number } | { kind: "reps"; amount: number };

export type SummaryPr = {
  exerciseId: string;
  /** This workout's best set: the one the row shows and Copy text marks. */
  best: PrSetFigures;
  /** The kinds `best` earned, in the order weight, reps, e1rm. */
  kinds: PrKind[];
  /**
   * The set that held the record `best` beat: the old heaviest for a weight
   * PR, the old best at that weight for a reps PR, else the old best
   * estimate.
   */
  previous: PrSetFigures;
  /** The largest relative gain among the kinds earned, as a fraction (0.05 is 5%). */
  gain: number;
  /** The chip: heavier, or more reps at the same weight. Null for an e1rm-only PR. */
  chip: PrGain | null;
};

/** Floating point slack for "the same weight". */
const EPSILON = 1e-6;

/** The order kinds are named and charted in. */
const KIND_ORDER: readonly PrKind[] = ["weight", "reps", "e1rm"];

/** A completed working set with reps and a record weight, as the row prints it. Null otherwise. */
function figuresOf(s: SummaryPrSet, exercise: PrExercise | null, bodyweight: number | null): PrSetFigures | null {
  if (!s.completed || isWarmupSet(s) || s.reps == null || s.reps < 1) return null;
  const weight = recordWeight(s, exercise, bodyweight);
  if (weight == null) return null;
  return {
    setId: s.id,
    weight: s.weight,
    weightValue: s.weight_value,
    load: effectiveLoad({ weight: s.weight, weight_value: s.weight_value }, exercise, bodyweight),
    recordWeight: weight,
    reps: s.reps,
    estimatedMax: setEstimate(s, exercise, bodyweight),
  };
}

/** The first of `sets` that `better` never beats. */
function pick(sets: readonly PrSetFigures[], better: (a: PrSetFigures, b: PrSetFigures) => boolean): PrSetFigures | null {
  let best: PrSetFigures | null = null;
  for (const s of sets) if (!best || better(s, best)) best = s;
  return best;
}

/** The earlier set that held the record the shown set beat, by the first kind earned. */
function previousSet(earlier: readonly PrSetFigures[], shown: PrSetFigures, kinds: readonly PrKind[]): PrSetFigures | null {
  if (kinds.includes("weight")) {
    return pick(
      earlier,
      (a, b) =>
        weightKey(a.recordWeight) > weightKey(b.recordWeight) ||
        (weightKey(a.recordWeight) === weightKey(b.recordWeight) && a.reps > b.reps),
    );
  }
  if (kinds.includes("reps")) {
    const key = weightKey(shown.recordWeight);
    return pick(
      earlier.filter((s) => weightKey(s.recordWeight) === key),
      (a, b) => a.reps > b.reps,
    );
  }
  return pick(
    earlier.filter((s) => s.estimatedMax != null),
    (a, b) => (a.estimatedMax ?? 0) > (b.estimatedMax ?? 0),
  );
}

/** new over old as a fraction, measured from old's size so a negative (assisted) weight still reads as a gain. */
function relativeGain(next: number, old: number): number {
  return old !== 0 ? (next - old) / Math.abs(old) : Infinity;
}

/** The chip and the gain for `shown`'s kinds against the baseline it beat. */
function chipAndGain(shown: PrSetFigures, kinds: readonly PrKind[], baseline: PrBaseline): { chip: PrGain | null; gain: number } {
  let chip: PrGain | null = null;
  let gain = -Infinity;
  if (kinds.includes("weight") && baseline.heaviest != null) {
    chip = { kind: "weight", amount: shown.recordWeight - baseline.heaviest };
    gain = Math.max(gain, relativeGain(shown.recordWeight, baseline.heaviest));
  }
  const oldReps = baseline.repsAtWeight.get(weightKey(shown.recordWeight));
  if (kinds.includes("reps") && oldReps != null) {
    chip ??= { kind: "reps", amount: shown.reps - oldReps };
    gain = Math.max(gain, relativeGain(shown.reps, oldReps));
  }
  if (kinds.includes("e1rm") && shown.estimatedMax != null && baseline.bestEstimate != null) {
    gain = Math.max(gain, relativeGain(shown.estimatedMax, baseline.bestEstimate));
  }
  return { chip, gain: gain === -Infinity ? 0 : gain };
}

function byPosition<T extends { position?: number }>(sets: readonly T[]): T[] {
  return [...sets].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/**
 * The chip for a new best over an old one: `+2.5` heavier, else `+2 reps`
 * at the same weight, else none (lighter for more reps, or a higher
 * estimate any other way).
 */
export function prChip(best: { load: number; reps: number }, previous: { load: number; reps: number }): PrGain | null {
  const diff = best.load - previous.load;
  if (diff > EPSILON) return { kind: "weight", amount: diff };
  if (Math.abs(diff) <= EPSILON && best.reps > previous.reps) return { kind: "reps", amount: best.reps - previous.reps };
  return null;
}

/**
 * The personal records a finished workout set, one per exercise, biggest
 * jump first.
 *
 * - The baseline is `baselineFrom` (pr-rules.ts) over the exercise's sets
 *   in workouts finished before `finishedAt`. This workout is left out by
 *   id whatever the scan says about it.
 * - An exercise has a PR when any of its working sets here earns a kind
 *   (weight, reps, e1rm) against that baseline. Each set is judged against
 *   the earlier workouts only, not against the sets before it here. No
 *   earlier history, no PR: a first session shows none.
 * - The row shows the set with the most kinds earned; ties go to the
 *   heavier record weight, then the higher reps, then the earlier set.
 * - An exercise done in two rows of this workout is one exercise.
 * - Ordered by `gain`, then by the workout's order.
 * - Cardio never PRs: it has no record weight.
 */
export function summaryPrs({
  workoutId,
  finishedAt,
  rows,
  history,
  bodyweight,
}: {
  workoutId: string;
  finishedAt: string;
  rows: readonly SummaryPrRow[];
  history: readonly SummaryPrHistoryRow[];
  bodyweight: number | null;
}): SummaryPr[] {
  const finishedMs = Date.parse(finishedAt);

  // This workout's sets per exercise, in the workout's order.
  const current = new Map<string, { exercise: PrExercise; sets: SummaryPrSet[] }>();
  for (const row of rows) {
    const entry = current.get(row.exerciseId) ?? { exercise: row.exercise, sets: [] };
    entry.sets.push(...byPosition(row.sets));
    current.set(row.exerciseId, entry);
  }

  // Earlier finished sets per exercise this workout has.
  const earlier = new Map<string, SummaryPrSet[]>();
  for (const row of history) {
    if (row.workout_id === workoutId || !current.has(row.exercise_id)) continue;
    const done = row.workouts?.finished_at;
    if (!done || !(Date.parse(done) < finishedMs)) continue;
    const entry = earlier.get(row.exercise_id) ?? [];
    entry.push(...byPosition(row.sets ?? []));
    earlier.set(row.exercise_id, entry);
  }

  const prs: (SummaryPr & { order: number })[] = [];
  let order = 0;
  for (const [exerciseId, { exercise, sets }] of current) {
    order += 1;
    const before = earlier.get(exerciseId) ?? [];
    const baseline = baselineFrom(before, exercise, bodyweight);
    if (isEmptyBaseline(baseline)) continue;

    let shown: { figures: PrSetFigures; kinds: PrKind[] } | null = null;
    for (const s of sets) {
      const kinds = judgeSet(baseline, s, exercise, bodyweight);
      const figures = kinds.length > 0 ? figuresOf(s, exercise, bodyweight) : null;
      if (!figures) continue;
      if (
        !shown ||
        kinds.length > shown.kinds.length ||
        (kinds.length === shown.kinds.length &&
          (figures.recordWeight > shown.figures.recordWeight + EPSILON ||
            (Math.abs(figures.recordWeight - shown.figures.recordWeight) <= EPSILON && figures.reps > shown.figures.reps)))
      ) {
        shown = { figures, kinds };
      }
    }
    if (!shown) continue;

    const earned = shown.kinds;
    const kinds = KIND_ORDER.filter((k) => earned.includes(k));
    const earlierFigures = before.flatMap((s) => figuresOf(s, exercise, bodyweight) ?? []);
    const previous = previousSet(earlierFigures, shown.figures, kinds);
    if (!previous) continue;
    const { chip, gain } = chipAndGain(shown.figures, kinds, baseline);
    prs.push({ exerciseId, best: shown.figures, kinds, previous, gain, chip, order });
  }
  prs.sort((a, b) => b.gain - a.gain || a.order - b.order);
  return prs.map(({ order: _order, ...pr }) => pr);
}

/**
 * The row's sub-label, naming the first kind earned: "Heaviest yet",
 * "Most reps at 170 lbs", "Best estimated max".
 */
export function prKindLabel(
  pr: Pick<SummaryPr, "kinds" | "best">,
  weightType: string | null | undefined,
  unitLabel: string,
): string {
  if (pr.kinds.includes("weight")) return "Heaviest yet";
  if (pr.kinds.includes("reps")) {
    const unit = asWeightUnit(unitLabel);
    const value = tidyWeight(pr.best.weightValue, unit);
    const weight =
      weightType === "bodyweight" && (value ?? 0) === 0
        ? "bodyweight"
        : formatSetWeight({ weight: pr.best.weight, weight_value: value }, weightType, unitLabel);
    return `Most reps at ${weight}`;
  }
  return "Best estimated max";
}

/** "2 PRs", "1 PR". */
export function prCountLabel(count: number): string {
  return `${count} ${count === 1 ? "PR" : "PRs"}`;
}

/** The chip's text: "+2.5 kg", "+2 reps", "+1 rep". */
export function prChipLabel(chip: PrGain, unitLabel: string): string {
  if (chip.kind === "reps") return `+${chip.amount} ${chip.amount === 1 ? "rep" : "reps"}`;
  const unit = asWeightUnit(unitLabel);
  return `+${tidyWeight(chip.amount, unit)} ${unitLabel}`;
}

/** A set's weight and reps as the History set table prints them: "37.5 kg × 10", "BW + 10 kg × 8". */
export function setFiguresLabel(
  set: { weight: string | null; weight_value: number | null; reps: number | null },
  weightType: string | null | undefined,
  unitLabel: string,
): string {
  const unit = asWeightUnit(unitLabel);
  const weight = formatSetWeight({ ...set, weight_value: tidyWeight(set.weight_value, unit) }, weightType, unitLabel);
  return set.reps == null ? weight : `${weight} × ${set.reps}`;
}

// ---------------------------------------------------------------------------
// Copy text (section 6)
// ---------------------------------------------------------------------------

export type CopyTextSet = SummaryPrSet & {
  duration_seconds?: number | null;
  distance_meters?: number | null;
  incline_percent?: number | null;
};

export type CopyTextExercise = {
  name: string;
  weightType: string | null;
  cardio: boolean;
  sets: readonly CopyTextSet[];
};

/**
 * The workout as plain text for the clipboard: the name, a line of date,
 * time and volume (or cardio time), the note when there is one, then every
 * exercise with its completed sets, and the sign-off. Each set line starts
 * with its label: "Set 1: ", numbering the working sets within the
 * exercise, or "Warm-up: ", which does not count toward the numbers. The
 * set each PR row shows ends " · PR". Exercises with no completed set are
 * left out.
 */
export function workoutCopyText({
  name,
  dateLabel,
  duration,
  work,
  notes,
  exercises,
  prSetIds,
  unitLabel,
}: {
  name: string;
  /** "Friday, Nov 20". */
  dateLabel: string;
  /** "1h 06m". */
  duration: string;
  /** "6,794 kg", or the cardio time for a cardio-only workout. */
  work: string;
  notes: string | null;
  exercises: readonly CopyTextExercise[];
  /** The `best.setId` of each summary PR. */
  prSetIds: ReadonlySet<string>;
  unitLabel: string;
}): string {
  const unit = asWeightUnit(unitLabel);
  const lines: string[] = [name, [dateLabel, duration, work].filter((p) => p).join(" · ")];
  const note = notes?.trim();
  if (note) lines.push(note);

  for (const ex of exercises) {
    const done = byPosition(ex.sets).filter((s) => s.completed);
    if (done.length === 0) continue;
    lines.push("", ex.name);
    let working = 0;
    for (const s of done) {
      const figures = ex.cardio ? (formatCardioSet(s, unit) ?? "—") : setFiguresLabel(s, ex.weightType, unitLabel);
      if (isWarmupSet(s)) {
        lines.push(`Warm-up: ${figures}`);
        continue;
      }
      working += 1;
      lines.push(`Set ${working}: ${figures}${prSetIds.has(s.id) ? " · PR" : ""}`);
    }
  }

  lines.push("", "Logged with LiftCamp · liftcamp.app");
  return lines.join("\n");
}
