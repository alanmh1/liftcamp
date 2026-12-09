import { describe, expect, it } from "vitest";

import { formatDuration } from "./format-duration";
import { applyPendingOps } from "./pending-overlay";
import {
  WORKOUT_DURATION_MAX_SECONDS,
  WORKOUT_DURATION_MIN_SECONDS,
  clampWorkoutDuration,
  durationFields,
  durationPatch,
  pendingWorkoutStart,
  secondsFromFields,
  startForDuration,
  workoutMinutes,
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
