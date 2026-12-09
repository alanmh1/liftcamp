import { describe, expect, it } from "vitest";

import { formatDuration } from "./format-duration";
import { applyPendingOps } from "./pending-overlay";
import {
  NO_PAUSE,
  WORKOUT_DURATION_MAX_SECONDS,
  WORKOUT_DURATION_MIN_SECONDS,
  clampWorkoutDuration,
  durationFields,
  durationPatch,
  pendingWorkoutStart,
  secondsFromFields,
  startForDuration,
  workoutMinutes,
  activeMs,
  finishActiveSeconds,
  hasPausedTime,
  parseWorkoutPause,
  pauseAt,
  rekeyWorkoutPauseKey,
  resumeAt,
  workoutPauseKey,
  type WorkoutPause,
} from "./workout-duration";
import type { WriteOp } from "./write-queue";

const base = { userId: "u1", enqueuedAt: 0, attempts: 0 };

function update(seq: number, id: string, patch: Record<string, unknown>): WriteOp {
  return { ...base, seq, kind: "update", table: "workouts", id, parents: [], patch };
}

const FINISHED = "2026-12-09T19:30:00.000Z";

describe("startForDuration", () => {
  it("is finished_at minus the duration", () => {
    expect(startForDuration(FINISHED, 45 * 60)).toBe("2026-12-09T18:45:00.000Z");
    expect(startForDuration(FINISHED, 90 * 60)).toBe("2026-12-09T18:00:00.000Z");
  });

  it("round-trips through formatDuration and workoutMinutes", () => {
    const start = startForDuration(FINISHED, 65 * 60);
    expect(formatDuration(start, FINISHED)).toBe("1 h 05 min");
    expect(workoutMinutes(start, FINISHED)).toBe(65);
  });

  it("never moves finished_at", () => {
    expect(Object.keys(durationPatch(FINISHED, 3600))).toEqual(["created_at"]);
  });
});

describe("clamps", () => {
  it("holds at one minute", () => {
    expect(clampWorkoutDuration(0)).toBe(WORKOUT_DURATION_MIN_SECONDS);
    expect(clampWorkoutDuration(-300)).toBe(60);
    expect(clampWorkoutDuration(Number.NaN)).toBe(60);
    expect(startForDuration(FINISHED, 0)).toBe("2026-12-09T19:29:00.000Z");
  });

  it("holds at twelve hours", () => {
    expect(clampWorkoutDuration(13 * 3600)).toBe(WORKOUT_DURATION_MAX_SECONDS);
    expect(startForDuration(FINISHED, 99 * 3600)).toBe("2026-12-09T07:30:00.000Z");
  });

  it("keeps the edges themselves", () => {
    expect(clampWorkoutDuration(60)).toBe(60);
    expect(clampWorkoutDuration(12 * 3600)).toBe(12 * 3600);
  });
});

describe("the sheet's fields", () => {
  it("splits minutes into hours and minutes", () => {
    expect(durationFields(47)).toEqual({ hours: 0, minutes: 47 });
    expect(durationFields(125)).toEqual({ hours: 2, minutes: 5 });
  });

  it("reads empty fields as zero and clamps", () => {
    expect(secondsFromFields("1", "")).toBe(3600);
    expect(secondsFromFields("", "30")).toBe(1800);
    expect(secondsFromFields("", "")).toBe(60);
    expect(secondsFromFields("20", "0")).toBe(12 * 3600);
  });
});

describe("crossing midnight", () => {
  // Finished at 00:30 on 9 Dec, Pacific; logged on that day.
  const finishedAt = "2026-12-09T08:30:00.000Z";
  const server = { id: "w1", workout_date: "2026-12-09", created_at: "2026-12-09T08:00:00.000Z", finished_at: finishedAt };

  it("puts the start on the day before and leaves workout_date alone", () => {
    const patch = durationPatch(finishedAt, 90 * 60);
    expect(patch.created_at).toBe("2026-12-09T07:00:00.000Z"); // 23:00 on 8 Dec, Pacific
    expect("workout_date" in patch).toBe(false);
    const after = applyPendingOps("w1", server, [update(1, "w1", patch)]);
    expect(after?.workout_date).toBe("2026-12-09");
    expect(after?.finished_at).toBe(finishedAt);
    expect(formatDuration(after!.created_at as string, finishedAt)).toBe("1 h 30 min");
  });
});

describe("pendingWorkoutStart", () => {
  it("is undefined with nothing queued", () => {
    expect(pendingWorkoutStart([], "w1")).toBeUndefined();
    expect(pendingWorkoutStart([update(1, "w1", { notes: "x" })], "w1")).toBeUndefined();
  });

  it("takes the last queued start for that workout", () => {
    const ops = [
      update(1, "w1", { created_at: "2026-12-09T18:00:00.000Z" }),
      update(2, "w2", { created_at: "2026-12-01T18:00:00.000Z" }),
      update(3, "w1", { created_at: "2026-12-09T18:30:00.000Z" }),
    ];
    expect(pendingWorkoutStart(ops, "w1")).toBe("2026-12-09T18:30:00.000Z");
  });
});

describe("activeMs", () => {
  const START = "2026-12-09T18:00:00.000Z";
  const at = (min: number) => Date.parse(START) + min * 60_000;

  it("is wall time with no pause", () => {
    expect(activeMs(START, at(25), NO_PAUSE)).toBe(25 * 60_000);
  });

  it("subtracts a finished pause", () => {
    expect(activeMs(START, at(40), { pausedAt: null, pausedMs: 10 * 60_000 })).toBe(30 * 60_000);
  });

  it("freezes while paused", () => {
    const pause = pauseAt(NO_PAUSE, at(20));
    expect(activeMs(START, at(20), pause)).toBe(20 * 60_000);
    expect(activeMs(START, at(35), pause)).toBe(20 * 60_000);
    expect(activeMs(START, at(90), pause)).toBe(20 * 60_000);
  });

  it("adds up several pause and resume cycles", () => {
    let p: WorkoutPause = NO_PAUSE;
    p = pauseAt(p, at(10));
    p = resumeAt(p, at(15)); // 5 paused
    p = pauseAt(p, at(30));
    p = resumeAt(p, at(42)); // 12 paused
    expect(p).toEqual({ pausedAt: null, pausedMs: 17 * 60_000 });
    expect(activeMs(START, at(60), p)).toBe(43 * 60_000);
    p = pauseAt(p, at(60));
    expect(activeMs(START, at(75), p)).toBe(43 * 60_000);
  });

  it("ignores a second pause or resume", () => {
    const p = pauseAt(NO_PAUSE, at(10));
    expect(pauseAt(p, at(20))).toBe(p);
    expect(resumeAt(NO_PAUSE, at(20))).toBe(NO_PAUSE);
  });

  it("never goes below zero", () => {
    expect(activeMs(START, at(-5), NO_PAUSE)).toBe(0);
    expect(activeMs(START, at(5), { pausedAt: null, pausedMs: 60 * 60_000 })).toBe(0);
  });

  it("knows when any time was paused", () => {
    expect(hasPausedTime(NO_PAUSE)).toBe(false);
    expect(hasPausedTime({ pausedAt: null, pausedMs: 1 })).toBe(true);
    expect(hasPausedTime(pauseAt(NO_PAUSE, at(1)))).toBe(true);
  });
});

describe("finishActiveSeconds", () => {
  const START = "2026-12-09T18:00:00.000Z";
  const iso = (min: number) => new Date(Date.parse(START) + min * 60_000).toISOString();

  it("is null for a workout never paused", () => {
    expect(finishActiveSeconds(START, iso(60), NO_PAUSE)).toBeNull();
    expect(finishActiveSeconds(START, iso(60), null)).toBeNull();
  });

  it("is the active time after resumed pauses", () => {
    expect(finishActiveSeconds(START, iso(60), { pausedAt: null, pausedMs: 15 * 60_000 })).toBe(45 * 60);
  });

  it("stops counting at the pause when finished while paused", () => {
    const pause = { pausedAt: iso(50), pausedMs: 5 * 60_000 };
    expect(finishActiveSeconds(START, iso(80), pause)).toBe(45 * 60);
  });

  it("is clamped like a duration edit", () => {
    expect(finishActiveSeconds(START, iso(30), { pausedAt: iso(0), pausedMs: 0 })).toBe(WORKOUT_DURATION_MIN_SECONDS);
  });

  it("gives a patch whose length every surface shows as the active time", () => {
    const finishedAt = iso(90);
    const seconds = finishActiveSeconds(START, finishedAt, { pausedAt: null, pausedMs: 20 * 60_000 });
    expect(seconds).toBe(70 * 60);
    const { created_at } = durationPatch(finishedAt, seconds!);
    expect(created_at).toBe(iso(20));
    expect(formatDuration(created_at, finishedAt)).toBe(formatDuration(iso(0), iso(70)));
  });
});

describe("pause storage", () => {
  it("keys by user and workout", () => {
    expect(workoutPauseKey("u1", "w1")).toBe("liftcamp:pause:u1:w1");
  });

  it("moves a guest's keys to the account, and no one else's", () => {
    expect(rekeyWorkoutPauseKey("liftcamp:pause:g1:w1", "g1", "a1")).toBe("liftcamp:pause:a1:w1");
    expect(rekeyWorkoutPauseKey("liftcamp:pause:u2:w1", "g1", "a1")).toBeNull();
    expect(rekeyWorkoutPauseKey("liftcamp:rest:w1", "g1", "a1")).toBeNull();
  });

  it("reads what it stores and drops what it cannot read", () => {
    const p = { pausedAt: "2026-12-09T18:00:00.000Z", pausedMs: 1200 };
    expect(parseWorkoutPause(JSON.stringify(p))).toEqual(p);
    expect(parseWorkoutPause(null)).toBeNull();
    expect(parseWorkoutPause("{")).toBeNull();
    expect(parseWorkoutPause(JSON.stringify({ pausedAt: "nope", pausedMs: -5 }))).toEqual(NO_PAUSE);
  });
});
