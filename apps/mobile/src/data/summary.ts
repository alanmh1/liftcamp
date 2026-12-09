import {
  cardioSeconds,
  countedSets,
  countedTotals,
  hasPendingFor,
  mergeHomePending,
  nextTimeLabel,
  pendingWorkoutNotes,
  pendingWorkoutStart,
  suggestProgression,
  workingSetCount,
  type HistorySession,
  type WeightUnit,
} from '@liftcamp/shared';

import { readDeviceWorkout } from '@/data/device-workout';
import { getScanRows, peekScanRows, type ScanRow, type WorkoutDetail } from '@/data/history';
import {
  DEFAULT_WEEKLY_TARGET,
  cachedUsername,
  endOfWeek,
  getLocalHomeState,
  localDateIso,
  readHomeCache,
  startOfWeek,
} from '@/data/home';
import {
  getPriorSets,
  getWorkoutTargets,
  type ActiveWorkout,
  type SetTarget,
} from '@/data/workouts';
import { getRepTrigger } from '@/data/pro-inputs';
import { pendingWrites } from '@/data/write-queue';
import { networkOffline } from '@/lib/network';
import { knownRepTrigger, rememberRepTrigger } from '@/lib/pro-inputs';

/** Everything the summary screen shows, from wherever it came. */
export type SummarySource = {
  detail: WorkoutDetail;
  /**
   * The account-wide scan the summary's PRs are read from (summaryPrs in
   * shared). Null when it is unavailable, which means no PRs, never an error.
   */
  scan: ScanRow[] | null;
  /** Scores bodyweight exercises for the PRs. */
  bodyweight: number | null;
  count: number;
  target: number;
  weekDates: string[];
  /** Every finished workout date, this one included, for the medal it earned (workoutMedal). */
  streakDates: string[];
  name: string | null;
};

/** The parts of Home's cache the summary reads (see home.readHomeCache). */
type CachedHome = {
  profile?: { weeklyTarget: number };
  streakDates?: string[];
  finishedCount?: number;
};

/** A finished copy of a workout as the detail the summary draws. The phone's copies are all the owner's. */
function detailFromCopy(
  userId: string,
  w: ActiveWorkout,
  finishedAt: string,
  notes: string | null,
  createdAt: string = w.createdAt,
): WorkoutDetail {
  const exercises = w.exercises.map((we) => ({
    id: we.id,
    position: we.position,
    exercise: we.exercise,
    sets: we.sets.map((s) => ({
      id: s.id,
      position: s.position,
      weight: null,
      weight_value: s.weight_value,
      reps: s.reps,
      duration_seconds: s.duration_seconds ?? null,
      distance_meters: s.distance_meters ?? null,
      incline_percent: s.incline_percent ?? null,
      completed: s.completed,
      note: s.note,
      set_type: s.set_type ?? null,
    })),
  }));
  const { volume, sets: completedSets } = countedTotals(exercises, w.bodyweight);
  return {
    id: w.id,
    userId,
    name: w.name,
    // The day it was started on the phone, whatever a duration edit later
    // did to `createdAt`: a duration edit never moves the day.
    workoutDate: localDateIso(new Date(w.createdAt)),
    createdAt,
    finishedAt,
    notes,
    exercises,
    volume,
    cardioSeconds: cardioSeconds(exercises),
    completedSets,
    exerciseIds: exercises.map((we) => we.exercise.id),
    templateId: w.templateId ?? null,
  };
}

/**
 * The summary from the phone alone, for a workout finished here whose
 * writes have not all reached the server. Null when the server has them
 * all (its read is then the whole truth), or the phone has no finished
 * copy.
 *
 * Made from the phone: the sets from the workout's copy, the workout count and the
 * week from Home's last full load with the phone's own finishes added, and
 * the username the phone last saw. The one read is the PR scan, which the
 * summary's PRs need for the previous bests (scanForPhone).
 */
export async function summaryFromPhone(
  userId: string,
  workoutId: string,
  unit: WeightUnit,
): Promise<SummarySource | null> {
  const pending = await pendingWrites(userId);
  if (!hasPendingFor(pending, workoutId)) return null;
  const copy = await readDeviceWorkout(userId, workoutId, unit);
  if (!copy?.finishedAt) return null;

  const [cached, phone, name] = await Promise.all([
    readHomeCache<CachedHome>(userId, unit),
    getLocalHomeState(userId, unit),
    cachedUsername(userId),
  ]);
  const home = mergeHomePending(cached ?? {}, phone);
  const queuedNotes = pendingWorkoutNotes(pending, workoutId);

  const scan = await scanForPhone(userId, unit);

  const from = localDateIso(startOfWeek());
  const to = localDateIso(endOfWeek());
  const weekDates = [...new Set((home.streakDates ?? []).filter((d) => d >= from && d <= to))];

  return {
    // A note typed on the summary after the finish is in the queue, not the copy.
    // So is a duration edited there.
    detail: detailFromCopy(
      userId,
      copy,
      copy.finishedAt,
      queuedNotes !== undefined ? queuedNotes : (copy.notes ?? null),
      pendingWorkoutStart(pending, workoutId),
    ),
    scan,
    bodyweight: copy.bodyweight,
    // With no full load on this phone yet, at least the finishes it made.
    count: Math.max(home.finishedCount ?? 0, phone.finished.length, 1),
    target: cached?.profile?.weeklyTarget ?? DEFAULT_WEEKLY_TARGET,
    weekDates,
    streakDates: home.streakDates ?? [],
    name,
  };
}

/** How long an unsynced summary waits for the PR scan before showing no PRs. */
const PHONE_SCAN_WAIT_MS = 2000;

/**
 * The PR scan for a summary drawn from the phone: the session's cached
 * scan when it is fresh, else a read of at most PHONE_SCAN_WAIT_MS, and
 * none at all with no signal. The scan may hold a partial copy of this
 * workout; summaryPrs leaves it out by id. Null means no PRs.
 */
async function scanForPhone(userId: string, unit: WeightUnit): Promise<ScanRow[] | null> {
  const cached = peekScanRows(userId, unit);
  if (cached) return cached;
  if (networkOffline()) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), PHONE_SCAN_WAIT_MS));
  try {
    return await Promise.race([getScanRows(userId, unit), timeout]);
  } catch {
    return null;
  }
}

/** One exercise in the summary's "Next time" block. */
export type NextTimeRow = {
  exerciseId: string;
  name: string;
  /** "75 × 8", weight left and reps right. */
  label: string;
  reason: string;
};

/**
 * Pro progression for each exercise of a finished workout: what to aim for
 * next time. The caller checks `usePro` first; nothing here is
 * gated, so a free user's summary must never call it.
 *
 * The session just finished goes first, then the history. Both come from
 * the phone's copy of the workout when it has them, which is how an
 * unsynced finish gets the block with no signal. Otherwise each
 * exercise's history is one `getPriorSets` read, all at once, with this
 * workout dropped from the result so it is never counted twice.
 *
 * Exercises with nothing to suggest (unsupported, nothing logged) are left
 * out.
 */
export async function getNextTime(
  userId: string,
  detail: WorkoutDetail,
  unit: WeightUnit,
): Promise<NextTimeRow[]> {
  const copy = await readDeviceWorkout(userId, detail.id, unit);

  // An exercise done twice in the workout is one session: its rows in
  // position order, completed sets only.
  const byExercise = new Map<
    string,
    { exercise: WorkoutDetail['exercises'][number]['exercise']; sets: HistorySession['sets']; planned: number }
  >();
  for (const we of detail.exercises) {
    const entry = byExercise.get(we.exercise.id) ?? { exercise: we.exercise, sets: [], planned: 0 };
    // Working sets only: a warm-up is not part of the session progression reads.
    for (const s of countedSets(we.sets)) {
      entry.sets.push({ weight_value: s.weight_value, weight_unit: unit, reps: s.reps });
    }
    // Rows left unticked make this a partial session (see getPriorSets).
    // A skipped warm-up does not.
    if (we.sets.some((s) => s.completed)) entry.planned += workingSetCount(we.sets);
    byExercise.set(we.exercise.id, entry);
  }

  // The rule the workout's chip used; read from the profile when this run
  // has not seen it (the summary opened from History).
  let repTrigger = knownRepTrigger(userId);
  if (repTrigger === undefined) {
    repTrigger = await getRepTrigger(userId);
    rememberRepTrigger(userId, repTrigger);
  }

  const fromCopy = (exerciseId: string) => copy?.exercises.find((we) => we.exercise.id === exerciseId);
  const needsRead = [...byExercise.keys()].some((id) => fromCopy(id)?.history == null);
  const targets: Map<string, SetTarget> | null = needsRead ? await getWorkoutTargets(userId, detail.id) : null;

  const rows = await Promise.all(
    [...byExercise.entries()].map(async ([exerciseId, { exercise, sets, planned }]): Promise<NextTimeRow | null> => {
      const local = fromCopy(exerciseId);
      const history = local?.history ?? (await getPriorSets(userId, exerciseId, unit, detail.id)).history;
      const progression = suggestProgression({
        exercise,
        history: [
          { workoutId: detail.id, date: detail.workoutDate, sets, plannedSets: planned },
          ...history.filter((h) => h.workoutId !== detail.id),
        ],
        unit,
        target: local?.target ?? targets?.get(exerciseId) ?? null,
        setCount: 0,
        today: localDateIso(),
        repTrigger,
      });
      if (progression.outcome === 'unsupported' || progression.outcome === 'first-session') return null;
      const label = nextTimeLabel(progression, exercise, unit);
      return label ? { exerciseId, name: exercise.name, label, reason: progression.reason } : null;
    }),
  );
  return rows.filter((r): r is NextTimeRow => r != null);
}
