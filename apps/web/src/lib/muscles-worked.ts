// The "What muscles does the X work?" section on an exercise page: which
// chips go in the Primary and Secondary rows, and where each one links.
// Pure, so the rules are tested without rendering.

import {
  canonMuscleList,
  muscleLabel,
  subMuscleLabel,
  subMuscleList,
  subMuscleParent,
} from "@liftcamp/shared";
import { isRegion } from "./muscle-regions";
import { submusclePageFor } from "./submuscle-pages";

export type MuscleChip = {
  label: string;
  /** /exercises/<slug> for the chip's link, or null for a plain chip. */
  slug: string | null;
};

export type MusclesWorkedRows = { primary: MuscleChip[]; secondary: MuscleChip[] };

/** The muscle's page: its sub-muscle hub (/exercises/lats) when one exists,
 *  else its region page (/exercises/chest), else none (neck). */
export function musclePageSlug(muscle: string): string | null {
  return submusclePageFor(muscle)?.slug ?? (isRegion(muscle) ? muscle : null);
}

/** Primary: the canon primary muscles, each replaced by the exercise's
 *  sub-muscles of it when it has any (Shoulders becomes Side delts). A
 *  sub-muscle chip links to its parent muscle's page. Secondary: the canon
 *  secondary muscles less any already in Primary. */
export function musclesWorkedRows(ex: {
  primary_muscle: string | null;
  all_primary_muscles: string | null;
  secondary_muscles: string | null;
  sub_muscles: readonly string[] | null;
}): MusclesWorkedRows {
  const primaryMuscles = canonMuscleList(ex.all_primary_muscles || ex.primary_muscle);
  const subs = subMuscleList(ex.sub_muscles);
  const primary: MuscleChip[] = primaryMuscles.flatMap((m) => {
    const slug = musclePageSlug(m);
    const own = subs.filter((s) => subMuscleParent(s) === m);
    return own.length > 0
      ? own.map((s) => ({ label: subMuscleLabel(s), slug }))
      : [{ label: muscleLabel(m), slug }];
  });
  const secondary = canonMuscleList(ex.secondary_muscles)
    .filter((m) => !primaryMuscles.includes(m))
    .map((m) => ({ label: muscleLabel(m), slug: musclePageSlug(m) }));
  return { primary, secondary };
}

/** The question and answer to render, or null when either is unauthored. */
export function musclesWorkedCopy(
  notes: { muscles_question: string | null; muscles_md: string | null } | null,
): { question: string; answer: string } | null {
  const question = notes?.muscles_question?.trim();
  const answer = notes?.muscles_md?.trim();
  return question && answer ? { question, answer } : null;
}
