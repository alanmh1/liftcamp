// Sub-muscles: the part of a muscle an exercise emphasizes (front, side and
// rear delts; chest regions; biceps and triceps heads). Stored in
// `exercises.sub_muscles` (text[], default '{}'), at most 2 per exercise,
// most emphasized first. Most exercises have none.
//
// KEEP IN SYNC: the keys below must match the `exercises_sub_muscles_valid`
// CHECK constraint (docs/sub-muscles-shoulders.sql). Adding a key means
// adding it in both places.
//
// Unrelated to apps/web's submuscle-pages.ts, which is the web's per-muscle
// hub pages at muscle level.

import type { CanonicalMuscle } from "./muscle-vocab";

export const SUB_MUSCLES = [
  { key: "upper-chest", parent: "chest", short: "Upper chest", full: "Upper chest" },
  { key: "mid-chest", parent: "chest", short: "Mid chest", full: "Mid chest" },
  { key: "lower-chest", parent: "chest", short: "Lower chest", full: "Lower chest" },
  { key: "front-delts", parent: "shoulders", short: "Front delts", full: "Front delts" },
  { key: "side-delts", parent: "shoulders", short: "Side delts", full: "Side delts" },
  { key: "rear-delts", parent: "shoulders", short: "Rear delts", full: "Rear delts" },
  { key: "rotator-cuff", parent: "shoulders", short: "Rotator cuff", full: "Rotator cuff" },
  { key: "biceps-long-head", parent: "biceps", short: "Long head", full: "Biceps long head" },
  { key: "biceps-short-head", parent: "biceps", short: "Short head", full: "Biceps short head" },
  { key: "brachialis", parent: "biceps", short: "Brachialis", full: "Brachialis" },
  { key: "triceps-long-head", parent: "triceps", short: "Long head", full: "Triceps long head" },
  { key: "triceps-lateral-head", parent: "triceps", short: "Lateral head", full: "Triceps lateral head" },
] as const satisfies readonly { key: string; parent: CanonicalMuscle; short: string; full: string }[];

export type SubMuscle = (typeof SUB_MUSCLES)[number]["key"];

const BY_KEY: ReadonlyMap<string, (typeof SUB_MUSCLES)[number]> = new Map(SUB_MUSCLES.map((s) => [s.key, s]));

export function isSubMuscle(raw: unknown): raw is SubMuscle {
  return typeof raw === "string" && BY_KEY.has(raw);
}

/** The sub-muscles of a primary muscle, in vocabulary order. Empty for a muscle with none. */
export function subMusclesFor(parent: string | null | undefined): SubMuscle[] {
  if (!parent) return [];
  return SUB_MUSCLES.filter((s) => s.parent === parent).map((s) => s.key);
}

/** The muscle a sub-muscle belongs to. */
export function subMuscleParent(key: SubMuscle): CanonicalMuscle {
  return BY_KEY.get(key)!.parent;
}

/** The label for a filter chip, where the parent muscle chip is already on screen. */
export function subMuscleShortLabel(key: SubMuscle): string {
  return BY_KEY.get(key)?.short ?? key;
}

/** The label anywhere the parent muscle is not shown ("Biceps long head"). */
export function subMuscleLabel(key: SubMuscle): string {
  return BY_KEY.get(key)?.full ?? key;
}

/** The known sub-muscles in a stored array, in its order. Unknown values are dropped. */
export function subMuscleList(raw: readonly string[] | null | undefined): SubMuscle[] {
  if (!Array.isArray(raw)) return [];
  const out: SubMuscle[] = [];
  for (const v of raw) if (isSubMuscle(v) && !out.includes(v)) out.push(v);
  return out;
}
