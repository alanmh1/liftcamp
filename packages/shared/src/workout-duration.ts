// Editing how long a finished workout took. Workouts have no duration
// column: every surface shows `finished_at` minus `created_at`
// (formatDuration). An edit keeps `finished_at`, the moment the workout
// ended, and moves `created_at` to `finished_at` minus the new length.
// `workout_date` is never written, so a length that reaches back past
// midnight leaves the workout on the day it was logged.

import { APP_STORAGE_PREFIX } from "./account-deletion";
import type { WriteOp } from "./write-queue";

/** The shortest length a workout can be set to: one minute. */
export const WORKOUT_DURATION_MIN_SECONDS = 60;

/** The longest length a workout can be set to: twelve hours. */
export const WORKOUT_DURATION_MAX_SECONDS = 12 * 60 * 60;

/** `seconds` held between one minute and twelve hours, whole seconds. */
export function clampWorkoutDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return WORKOUT_DURATION_MIN_SECONDS;
  return Math.min(WORKOUT_DURATION_MAX_SECONDS, Math.max(WORKOUT_DURATION_MIN_SECONDS, Math.round(seconds)));
}

/**
 * The `created_at` that gives a workout finished at `finishedAtIso` the
 * length `seconds`, clamped first. ISO, UTC.
 */
export function startForDuration(finishedAtIso: string, seconds: number): string {
  const end = Date.parse(finishedAtIso);
  return new Date(end - clampWorkoutDuration(seconds) * 1000).toISOString();
}

/**
 * The patch a duration edit queues: `created_at` only. Never `finished_at`,
 * which would re-run moderation and move the workout in History's order,
 * and never `workout_date`.
 */
export function durationPatch(finishedAtIso: string, seconds: number): { created_at: string } {
  return { created_at: startForDuration(finishedAtIso, seconds) };
}

/**
 * A workout's length in whole minutes, as formatDuration rounds it, at
 * least one. What the duration sheet starts from.
 */
export function workoutMinutes(createdAtIso: string, finishedAtIso: string): number {
  return Math.max(1, Math.round((Date.parse(finishedAtIso) - Date.parse(createdAtIso)) / 60000));
}

/** Whole minutes as the sheet's two fields. */
export function durationFields(minutes: number): { hours: number; minutes: number } {
  const m = Math.max(0, Math.round(minutes));
  return { hours: Math.floor(m / 60), minutes: m % 60 };
}

/**
 * The sheet's two fields as seconds, clamped. Empty or non-numeric fields
 * count as zero, so "1" and "" is one hour.
 */
export function secondsFromFields(hours: string, minutes: string): number {
  const h = Number.parseInt(hours, 10);
  const m = Number.parseInt(minutes, 10);
  return clampWorkoutDuration(((Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)) * 60);
}

/**
 * The `created_at` last queued for `workoutId` and not yet sent, or
 * undefined when the queue has none. For reads that do not go through
 * applyPendingOps: the History list, the routine detail's last done line
 * and the summary drawn from the phone.
 */
export function pendingWorkoutStart(ops: readonly WriteOp[], workoutId: string): string | undefined {
  let start: string | undefined;
  for (const op of ops) {
    if (op.table !== "workouts") continue;
    if (op.kind === "insert") {
      const row = op.rows.find((r) => r.id === workoutId);
      if (row && typeof row.values.created_at === "string") start = row.values.created_at;
    } else if (op.kind === "update" && op.id === workoutId && typeof op.patch.created_at === "string") {
      start = op.patch.created_at;
    }
  }
  return start;
}

// ---------------------------------------------------------------------------
// Pausing the workout clock
// ---------------------------------------------------------------------------
// A pause lives on the phone only, per user and workout. The clock shows
// active time: wall time since `created_at` less every paused stretch.
// Finish turns active time into the workout's length by moving
// `created_at` (durationPatch), so every surface that shows `finished_at`
// minus `created_at` shows the active time with no schema change.

/** A workout's pause state. `pausedAt` is set while paused, ISO. */
export type WorkoutPause = {
  /** When the current pause began, or null while the clock runs. */
  pausedAt: string | null;
  /** Milliseconds paused in pauses already resumed. */
  pausedMs: number;
};

/** A workout that was never paused. */
export const NO_PAUSE: WorkoutPause = { pausedAt: null, pausedMs: 0 };

/** The AsyncStorage key for a workout's pause: `liftcamp:pause:<userId>:<workoutId>`. */
export const WORKOUT_PAUSE_PREFIX = `${APP_STORAGE_PREFIX}pause:`;

export function workoutPauseKey(userId: string, workoutId: string): string {
  return `${WORKOUT_PAUSE_PREFIX}${userId}:${workoutId}`;
}

/**
 * A pause key moved from one user to another, for a guest merge, or null
 * when `key` is not one of `fromUserId`'s pause keys.
 */
export function rekeyWorkoutPauseKey(key: string, fromUserId: string, toUserId: string): string | null {
  const prefix = `${WORKOUT_PAUSE_PREFIX}${fromUserId}:`;
  if (!key.startsWith(prefix)) return null;
  const workoutId = key.slice(prefix.length);
  return workoutId ? workoutPauseKey(toUserId, workoutId) : null;
}

/** A stored pause, or null when it is missing or unreadable. */
export function parseWorkoutPause(raw: string | null): WorkoutPause | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WorkoutPause>;
    const pausedAt = typeof v.pausedAt === "string" && Number.isFinite(Date.parse(v.pausedAt)) ? v.pausedAt : null;
    const pausedMs = typeof v.pausedMs === "number" && Number.isFinite(v.pausedMs) ? Math.max(0, v.pausedMs) : 0;
    return { pausedAt, pausedMs };
  } catch {
    return null;
  }
}

export function isPaused(pause: WorkoutPause): boolean {
  return pause.pausedAt != null;
}

/** Whether any time has been paused, including a pause still running. */
export function hasPausedTime(pause: WorkoutPause): boolean {
  return pause.pausedMs > 0 || pause.pausedAt != null;
}

/** Milliseconds paused up to `nowMs`, the running pause included. */
export function pausedMsAt(pause: WorkoutPause, nowMs: number): number {
  const running = pause.pausedAt != null ? Math.max(0, nowMs - Date.parse(pause.pausedAt)) : 0;
  return pause.pausedMs + running;
}

/**
 * The workout's active time at `nowMs`: now minus `created_at` minus every
 * paused stretch. Frozen while paused. Never below zero.
 */
export function activeMs(createdAtIso: string, nowMs: number, pause: WorkoutPause): number {
  return Math.max(0, nowMs - Date.parse(createdAtIso) - pausedMsAt(pause, nowMs));
}

/** Pauses at `nowMs`. Already paused: unchanged. */
export function pauseAt(pause: WorkoutPause, nowMs: number): WorkoutPause {
  if (pause.pausedAt != null) return pause;
  return { pausedAt: new Date(nowMs).toISOString(), pausedMs: pause.pausedMs };
}

/** Resumes at `nowMs`, adding the pause just ended. Not paused: unchanged. */
export function resumeAt(pause: WorkoutPause, nowMs: number): WorkoutPause {
  if (pause.pausedAt == null) return pause;
  return { pausedAt: null, pausedMs: pausedMsAt(pause, nowMs) };
}

/**
 * The length Finish sets on a workout that was paused: its active seconds
 * at `finishedAtIso`, clamped as a duration edit is. Null when it was never
 * paused, so Finish leaves `created_at` alone.
 */
export function finishActiveSeconds(
  createdAtIso: string,
  finishedAtIso: string,
  pause: WorkoutPause | null,
): number | null {
  if (!pause || !hasPausedTime(pause)) return null;
  return clampWorkoutDuration(activeMs(createdAtIso, Date.parse(finishedAtIso), pause) / 1000);
}
