import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  NO_PAUSE,
  isPaused,
  parseWorkoutPause,
  pauseAt,
  resumeAt,
  workoutPauseKey,
  type WorkoutPause,
} from '@liftcamp/shared';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * The workout clock's pause, per user and workout, on the phone only
 * (`liftcamp:pause:<userId>:<workoutId>`). The math is in shared
 * (activeMs in workout-duration.ts). Held in memory once read, so the
 * workout screen and Home's resume card agree the moment either changes
 * it. Finish turns the active time into the workout's length and clears
 * the record; Discard clears it (data/workouts). Under the `liftcamp:`
 * prefix, so Start fresh and account deletion clear it with the rest.
 */

const cache = new Map<string, WorkoutPause>();
const loading = new Map<string, Promise<WorkoutPause>>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The pause for a workout: from memory, else read from the phone once. */
export function readWorkoutPause(userId: string, workoutId: string): Promise<WorkoutPause> {
  const k = workoutPauseKey(userId, workoutId);
  const held = cache.get(k);
  if (held) return Promise.resolve(held);
  let pending = loading.get(k);
  if (!pending) {
    pending = AsyncStorage.getItem(k)
      .then((raw) => parseWorkoutPause(raw) ?? NO_PAUSE)
      .catch(() => NO_PAUSE)
      .then((pause) => {
        // A change made while the read was out wins over what it found.
        if (!cache.has(k)) {
          cache.set(k, pause);
          emit();
        }
        loading.delete(k);
        return cache.get(k) ?? pause;
      });
    loading.set(k, pending);
  }
  return pending;
}

async function write(userId: string, workoutId: string, pause: WorkoutPause): Promise<void> {
  const k = workoutPauseKey(userId, workoutId);
  cache.set(k, pause);
  emit();
  try {
    if (pause.pausedAt == null && pause.pausedMs === 0) await AsyncStorage.removeItem(k);
    else await AsyncStorage.setItem(k, JSON.stringify(pause));
  } catch {
    // Memory still has it for this session; only a relaunch would lose it.
  }
}

/** Pauses the clock now. Already paused: nothing changes. */
export async function pauseWorkoutClock(userId: string, workoutId: string): Promise<void> {
  const current = await readWorkoutPause(userId, workoutId);
  if (isPaused(current)) return;
  await write(userId, workoutId, pauseAt(current, Date.now()));
}

/** Resumes the clock now. Not paused: nothing changes. */
export async function resumeWorkoutClock(userId: string, workoutId: string): Promise<void> {
  const current = await readWorkoutPause(userId, workoutId);
  if (!isPaused(current)) return;
  await write(userId, workoutId, resumeAt(current, Date.now()));
}

/** Drops the record, on Finish and Discard. */
export async function clearWorkoutPause(userId: string, workoutId: string): Promise<void> {
  const k = workoutPauseKey(userId, workoutId);
  cache.set(k, NO_PAUSE);
  emit();
  try {
    await AsyncStorage.removeItem(k);
  } catch {
    // A stale record belongs to a workout that is over; nothing reads it.
  }
}

/** Forgets what memory holds, after a guest merge moves the records. */
export function forgetWorkoutPauses(): void {
  cache.clear();
  emit();
}

/**
 * The user's pause for `workoutId`, with pause and resume. `pause` is
 * NO_PAUSE until the phone's record is read. Takes the user id rather than
 * reading auth itself: auth-provider imports guest-merge, which imports
 * this file.
 */
export function useWorkoutPause(
  userId: string | null | undefined,
  workoutId: string | null | undefined,
): {
  pause: WorkoutPause;
  paused: boolean;
  pauseClock: () => void;
  resumeClock: () => void;
} {
  const k = userId && workoutId ? workoutPauseKey(userId, workoutId) : null;
  const pause = useSyncExternalStore(subscribe, () => (k ? (cache.get(k) ?? NO_PAUSE) : NO_PAUSE));

  useEffect(() => {
    if (userId && workoutId) void readWorkoutPause(userId, workoutId);
  }, [userId, workoutId]);

  const pauseClock = useCallback(() => {
    if (userId && workoutId) void pauseWorkoutClock(userId, workoutId);
  }, [userId, workoutId]);
  const resumeClock = useCallback(() => {
    if (userId && workoutId) void resumeWorkoutClock(userId, workoutId);
  }, [userId, workoutId]);

  return { pause, paused: isPaused(pause), pauseClock, resumeClock };
}
