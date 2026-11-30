# PR types spec (branch pr-types)

Written 30 Nov 2026. Free, no schema change, OTA-eligible.

## Why

Tester Justin, "M - Upper Body", 30 Nov 2026. He did 170 lb × 10 (shown as 77.3 kg) and expected a PR. The app gave no ribbon because his PR bar was 130 lb × 23 from 9 Nov.

Every PR check in the app uses Epley (`oneRepMaxNumeric`) with no rep limit and keeps one running best per exercise:

- 2 Nov, 170 × 8 → 215.3
- 9 Nov, 130 × 23 → 229.7 (PR)
- 30 Nov, 170 × 10 → 226.7 (no PR)

Epley overstates a 23-rep set. `estimatedMaxKg` in strength-standards.ts already returns null past 12 reps and treats a single as its own weight. The PR code never picked up that rule, so strength levels and PRs disagree today.

## The rules

One shared module, `packages/shared/src/pr-rules.ts`. Every surface that decides a PR goes through it.

### 1. Record estimate

`recordEstimate(load, reps)`:
- 1 rep: the load itself.
- 2 to 12 reps: Epley.
- 0, missing, or 13+ reps: null.

Export `RECORD_MAX_REPS = 12` and use it in `estimatedMaxKg` too, so the two can't drift apart.

### 2. Three PR kinds

`type PrKind = "weight" | "reps" | "e1rm"`.

A working set (completed, not a warm-up, not cardio) earns:

- **weight**: its record weight is heavier than every earlier set of the exercise.
- **reps**: an earlier set was done at this same record weight, and this set has more reps than any of them. A first time at a weight earns no reps PR, so drop sets and back-off sets at a new lighter weight stay quiet.
- **e1rm**: `recordEstimate` is non-null and beats every earlier non-null estimate.

A set can earn more than one kind. Any kind gives a PR (ribbon, haptic, counted in `pr_count`).

**Record weight:**
- Weighted exercises: `effectiveLoad`, as now.
- Bodyweight-type exercises (bodyweight plus added load, or assisted): the logged `weight_value` (0 when none). Bodyweight changes over time, so keying on bodyweight plus load would split the same set into different weights. With this rule a plain pull-up's reps PR is "most pull-ups ever". The e1rm kind keeps using `effectiveLoad`, as strength level does.

**Same weight** means equal after rounding to 0.25 in the user's unit (`Math.round(w * 4) / 4`). Sets reach the PR code already converted by `toUserUnit`, so a set logged in lb and later viewed in kg can land on a different key than one logged in kg. That's accepted.

### 3. Baseline API

```ts
type PrBaseline = {
  heaviest: number | null;
  bestEstimate: number | null;
  repsAtWeight: Map<number, number>; // rounded record weight → most reps
};
emptyBaseline(): PrBaseline
judgeSet(b: PrBaseline, set, exercise, bodyweight): PrKind[]   // pure, no mutation
applySet(b: PrBaseline, set, exercise, bodyweight): void        // folds the set into b
baselineFrom(sets, exercise, bodyweight): PrBaseline
```

A running check is `judgeSet`, then `applySet`, set by set in logged order. When `judgeSet` sees an empty baseline it returns `["weight", "e1rm"]` for a set with a non-null estimate and `["weight"]` otherwise. This keeps the first-session behaviour each surface has now: History marks a first session's climbing sets, and the summary filters first sessions out itself.

## Surfaces to move onto pr-rules

Each one has its own Epley loop today. All of them switch.

1. `packages/shared/src/pr.ts` `computePrSetIds`: History ribbons, `markPrSets` in progress.ts, the Profile PR timeline. Same signature, still returns set ids.
2. `packages/shared/src/finish-stats.ts` `exercisePrSetIds`: workout screen ribbons, PR haptic, `pr_count` and `pr_exercise_ids` on the workout row. It takes `priorBestOrm: number | null` today. Change it to a `PrBaseline | null`.
3. `apps/mobile/src/data/workouts.ts` prior-best lookup (around line 420, returns `priorBestOrm`): return a `PrBaseline` built with `baselineFrom` over the same rows. Keep `finishedSessions` and `known` as they are.
4. `packages/shared/src/summary-prs.ts` `summaryPrs`: see section 4.
5. `packages/shared/src/exercise-progress.ts`: the Records "Estimated max" and the Estimated max chart series use `recordEstimate`. A session with no set of 12 reps or fewer leaves no estimated-max point. Heaviest, most reps and volume stay as they are.
6. `apps/mobile/src/components/workout/exercise-card.tsx` `bestSet` (collapsed card's best set): use `recordEstimate`. If no set qualifies, fall back to the heaviest set.

Leave the progression engine, starting weights and `one-rep-max-model.ts` as they are. They predict weights and don't decide records.

## 4. Summary card

`summaryPrs` keeps one row per exercise, and the rest of the summary-prs spec stands. Changes:

- An exercise has a PR when any of this workout's working sets earns a kind against the baseline from earlier finished workouts. With no earlier history there's still no summary PR.
- **Shown set:** the set with the most kinds earned. Ties go to the heavier record weight, then the higher reps.
- `SummaryPr` gains `kinds: PrKind[]` for the shown set.
- **Chip, by priority:**
  - weight: "+5 lb" over the old heaviest.
  - reps: "+2 reps" over the old most reps at that weight.
  - e1rm only: no chip, as today.
- **previous:** for a weight PR, the old heaviest set. For a reps PR, the old best set at that weight. For e1rm only, the old best estimate set.
- **gain**, for sorting: the largest relative gain among the kinds earned. Weight is new/old − 1, reps is new reps/old reps − 1, e1rm is new estimate/old − 1.
- The row's sub-label names the kind ("Heaviest yet", "Most reps at 170 lb", "Best estimated max"), picking the first earned in that order. Copy has no em dashes and no colons.

Copy text keeps marking the shown set " · PR".

## 5. Copy

The Estimated max info sheet (exercise screen) gets one line: "Based on sets of 12 reps or fewer. Past that, the estimate isn't reliable enough to call a max."

## 6. Stored counts

`workouts.pr_count` and `pr_exercise_ids` are written at finish. Old rows keep their old counts. No backfill. The feed shows whatever was stored. History, Profile and the exercise screen recompute live, so they move to the new rules right away. Justin's 9 Nov ribbon goes away and today's set gets one.

## Tests (vitest, packages/shared)

`pr-rules.test.ts`:

1. Justin's sequence in lb, one set per session in order: 170×8, 130×23, 170×10.
   - 130×23 earns nothing. It's lighter, a first time at 130, and the estimate is null.
   - 170×10 earns reps and e1rm, against 170×8's 215.3.
2. 100×13 then 100×14 earns reps. Neither set has an estimate.
3. 100×5 then 105×3 earns weight only. 105×3 estimates 115.5, under 100×5's 116.7. Assert `["weight"]`.
4. A 1-rep set's estimate equals its load.
5. Bodyweight exercise with bodyweight 180: 0×8, then 0×10 at bodyweight 175. The second earns reps.
6. Drop set: 100×8, then 80×10 in the same session. The 80 set earns nothing.
7. Weights 77.27 and 77.3 round to the same key. 77.0 and 77.5 don't.
8. Empty baseline: the first set gets `["weight","e1rm"]`. A 15-rep first set gets `["weight"]`.
9. Warm-ups and incomplete sets earn nothing and don't change the baseline.

Update the existing tests that assert the old running-Epley result (pr, summary-prs, finish-stats, working-sets, units, prior-row-match, exercise-progress) to the new expectations. Don't delete cases.

`strength-standards.test.ts` must pass unchanged after `estimatedMaxKg` imports `RECORD_MAX_REPS`.
