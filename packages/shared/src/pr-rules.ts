// What counts as a personal record (docs/pr-types-spec.md). Every surface
// that decides a PR goes through here: History ribbons and the Profile
// timeline (pr.ts), the workout screen's ribbons, haptic and the finish
// stats (finish-stats.ts), and the summary (summary-prs.ts). The exercise
// screen's estimated max and the collapsed card's best set use
// `recordEstimate`.
//
// Pure, no React, no Supabase. Sets arrive already in the user's unit.

import { isCardio } from "./cardio";
import { oneRepMaxNumeric } from "./one-rep-max";
import { effectiveLoad } from "./set-weight";
import { isWarmupSet } from "./working-sets";

/** Past this many reps an estimated max is too loose to call a record. */
export const RECORD_MAX_REPS = 12;

/**
 * The max a set stands for: a single is its own load, 2 to
 * `RECORD_MAX_REPS` reps go through Epley, and anything else (no reps,
 * too many, no load, or a load not above zero) is null.
 */
export function recordEstimate(load: number | null | undefined, reps: number | null | undefined): number | null {
  if (load == null || !Number.isFinite(load) || load <= 0) return null;
  if (reps == null || !Number.isInteger(reps) || reps < 1 || reps > RECORD_MAX_REPS) return null;
  if (reps === 1) return load;
  return oneRepMaxNumeric(load, reps);
}

export type PrKind = "weight" | "reps" | "e1rm";

export type PrBaseline = {
  /** The heaviest record weight so far. */
  heaviest: number | null;
  /** The best non-null `recordEstimate` so far. */
  bestEstimate: number | null;
  /** Rounded record weight (`weightKey`) to the most reps done at it. */
  repsAtWeight: Map<number, number>;
};

/** A set as the PR rules read it, in the user's unit. */
export type PrRuleSet = {
  weight?: string | null;
  weight_value: number | null;
  reps: number | null;
  /** Missing counts as completed: History hands over completed sets only. */
  completed?: boolean;
  set_type?: string | null;
};

export type PrRuleExercise = { weight_type?: string | null; set_type?: string | null } | null | undefined;

/** Two weights are the same when they match to the nearest 0.25. */
export function weightKey(weight: number): number {
  return Math.round(weight * 4) / 4;
}

export function emptyBaseline(): PrBaseline {
  return { heaviest: null, bestEstimate: null, repsAtWeight: new Map() };
}

export function cloneBaseline(b: PrBaseline): PrBaseline {
  return { heaviest: b.heaviest, bestEstimate: b.bestEstimate, repsAtWeight: new Map(b.repsAtWeight) };
}

/** True when nothing has been folded into `b`. */
export function isEmptyBaseline(b: PrBaseline): boolean {
  return b.heaviest == null && b.bestEstimate == null && b.repsAtWeight.size === 0;
}

/**
 * The weight a set is compared on for the weight and reps kinds. A
 * bodyweight-type exercise uses the logged added (or assist) load, 0 when
 * none, so a change in bodyweight does not split one weight into two.
 * Everything else uses `effectiveLoad`. Null for cardio and for a set
 * with no usable weight.
 */
export function recordWeight(set: PrRuleSet, exercise: PrRuleExercise, bodyweight: number | null | undefined): number | null {
  if (isCardio(exercise)) return null;
  if ((exercise?.weight_type ?? "standard") === "bodyweight") return set.weight_value ?? 0;
  return effectiveLoad({ weight: set.weight ?? null, weight_value: set.weight_value }, exercise, bodyweight);
}

/** The set's `recordEstimate`, scored on `effectiveLoad` as strength level does. */
export function setEstimate(set: PrRuleSet, exercise: PrRuleExercise, bodyweight: number | null | undefined): number | null {
  const load = effectiveLoad({ weight: set.weight ?? null, weight_value: set.weight_value }, exercise, bodyweight);
  return recordEstimate(load, set.reps);
}

/** A completed working set with at least one rep: the only kind the rules read. */
function counts(set: PrRuleSet): boolean {
  if (set.completed === false || isWarmupSet(set)) return false;
  return set.reps != null && set.reps >= 1;
}

/** The kinds of PR `set` earns against `b`. Pure: `b` is not changed. */
export function judgeSet(
  b: PrBaseline,
  set: PrRuleSet,
  exercise: PrRuleExercise,
  bodyweight: number | null | undefined,
): PrKind[] {
  if (!counts(set)) return [];
  const kinds: PrKind[] = [];
  const weight = recordWeight(set, exercise, bodyweight);
  if (weight != null) {
    const key = weightKey(weight);
    if (b.heaviest == null || key > weightKey(b.heaviest)) kinds.push("weight");
    const before = b.repsAtWeight.get(key);
    if (before != null && (set.reps ?? 0) > before) kinds.push("reps");
  }
  const estimate = setEstimate(set, exercise, bodyweight);
  if (estimate != null && (b.bestEstimate == null || estimate > b.bestEstimate)) kinds.push("e1rm");
  return kinds;
}

/** Folds `set` into `b`. A warm-up or an unfinished set changes nothing. */
export function applySet(
  b: PrBaseline,
  set: PrRuleSet,
  exercise: PrRuleExercise,
  bodyweight: number | null | undefined,
): void {
  if (!counts(set)) return;
  const reps = set.reps ?? 0;
  const weight = recordWeight(set, exercise, bodyweight);
  if (weight != null) {
    if (b.heaviest == null || weight > b.heaviest) b.heaviest = weight;
    const key = weightKey(weight);
    const before = b.repsAtWeight.get(key);
    if (before == null || reps > before) b.repsAtWeight.set(key, reps);
  }
  const estimate = setEstimate(set, exercise, bodyweight);
  if (estimate != null && (b.bestEstimate == null || estimate > b.bestEstimate)) b.bestEstimate = estimate;
}

/** The baseline `sets` leave behind. Order does not matter. */
export function baselineFrom(
  sets: Iterable<PrRuleSet>,
  exercise: PrRuleExercise,
  bodyweight: number | null | undefined,
): PrBaseline {
  const b = emptyBaseline();
  for (const s of sets) applySet(b, s, exercise, bodyweight);
  return b;
}

/**
 * A baseline in a form JSON keeps (a Map turns into `{}`), for the phone's
 * copy of a workout.
 */
export type StoredPrBaseline = {
  heaviest: number | null;
  bestEstimate: number | null;
  repsAtWeight: [number, number][];
};

export function storeBaseline(b: PrBaseline | null): StoredPrBaseline | null {
  if (!b) return null;
  return { heaviest: b.heaviest, bestEstimate: b.bestEstimate, repsAtWeight: [...b.repsAtWeight] };
}

/**
 * A baseline back from `storeBaseline`, or as a live `PrBaseline`. Null for
 * null or anything unreadable.
 */
export function restoreBaseline(value: unknown): PrBaseline | null {
  if (value == null || typeof value !== "object") return null;
  const v = value as { heaviest?: unknown; bestEstimate?: unknown; repsAtWeight?: unknown };
  const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const entries: [number, number][] = [];
  const raw = v.repsAtWeight instanceof Map ? [...v.repsAtWeight] : Array.isArray(v.repsAtWeight) ? v.repsAtWeight : [];
  for (const e of raw) {
    if (Array.isArray(e) && num(e[0]) != null && num(e[1]) != null) entries.push([e[0] as number, e[1] as number]);
  }
  return { heaviest: num(v.heaviest), bestEstimate: num(v.bestEstimate), repsAtWeight: new Map(entries) };
}
