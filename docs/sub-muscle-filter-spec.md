# Sub-muscle filter

Status: agreed 30 Nov 2026. Tester request: filter shoulders by front, side and rear delt, and the same for chest and arm heads. Branch `sub-muscle-filter`, worktree `~/code/liftcamp-sub-muscle-filter`. JS only, OTA-eligible.

## Already done (no SQL to run)

The schema and tags are live in prod. Both files were run in the Supabase SQL editor on 30 Nov 2026 and are kept in docs for the record:

- `docs/sub-muscles-shoulders.sql` adds `exercises.sub_muscles text[] not null default '{}'`, the `exercises_sub_muscles_valid` CHECK constraint, a GIN index, and tags 90 shoulder exercises.
- `docs/sub-muscles-arms-chest.sql` tags 60 chest, 42 biceps and 59 triceps exercises.

Most exercises have an empty array. Tags exist only where an exercise clearly emphasizes one part, at most 2 per exercise, most emphasized first. Plain barbell curls, flat-bench pullovers, Olympic lifts and stretches stay untagged on purpose. One cross-muscle tag exists: Landmine Press is primary `shoulders` with `['front-delts','upper-chest']`.

## Naming

`apps/web/src/lib/submuscle-pages.ts` and `SubmusclePage.tsx` are the web's per-muscle hub pages (/exercises/lats, /exercises/glutes). They are muscle-level, unrelated to this feature, and stay untouched. Name everything new `subMuscle` / `sub-muscles` / `SUB_MUSCLES` so the two never get confused in search.

## 1. Shared vocabulary

New file `packages/shared/src/sub-muscles.ts`, exported from the package index.

```ts
export const SUB_MUSCLES = [
  { key: 'upper-chest',          parent: 'chest',     short: 'Upper chest',  full: 'Upper chest' },
  { key: 'mid-chest',            parent: 'chest',     short: 'Mid chest',    full: 'Mid chest' },
  { key: 'lower-chest',          parent: 'chest',     short: 'Lower chest',  full: 'Lower chest' },
  { key: 'front-delts',          parent: 'shoulders', short: 'Front delts',  full: 'Front delts' },
  { key: 'side-delts',           parent: 'shoulders', short: 'Side delts',   full: 'Side delts' },
  { key: 'rear-delts',           parent: 'shoulders', short: 'Rear delts',   full: 'Rear delts' },
  { key: 'rotator-cuff',         parent: 'shoulders', short: 'Rotator cuff', full: 'Rotator cuff' },
  { key: 'biceps-long-head',     parent: 'biceps',    short: 'Long head',    full: 'Biceps long head' },
  { key: 'biceps-short-head',    parent: 'biceps',    short: 'Short head',   full: 'Biceps short head' },
  { key: 'brachialis',           parent: 'biceps',    short: 'Brachialis',   full: 'Brachialis' },
  { key: 'triceps-long-head',    parent: 'triceps',   short: 'Long head',    full: 'Triceps long head' },
  { key: 'triceps-lateral-head', parent: 'triceps',   short: 'Lateral head', full: 'Triceps lateral head' },
] as const;
```

Helpers:

- `type SubMuscle` (the key union).
- `subMusclesFor(parent: string | null): SubMuscle[]`, in the order above, empty for a parent with none.
- `isSubMuscle(raw): raw is SubMuscle`.
- `subMuscleShortLabel(key)` for the filter chips, where the parent chip is already on screen.
- `subMuscleLabel(key)` (the `full` form) anywhere the parent is not shown.
- `subMuscleList(raw: string[] | null | undefined): SubMuscle[]`, which drops unknown values.

A header comment says the keys must match the `exercises_sub_muscles_valid` CHECK constraint, and that adding a key means adding it in both places.

Tests in `sub-muscles.test.ts`: every key's parent is in `CANONICAL_MUSCLES`, keys are unique, `subMusclesFor('shoulders')` returns the 4 delt keys in order, `subMusclesFor('quads')` and `subMusclesFor(null)` return `[]`, `subMuscleList` drops junk.

## 2. Types and reads

- `packages/shared/src/database.types.ts`: add `sub_muscles: string[]` to the exercises Row, and as optional on Insert and Update.
- `apps/mobile/src/data/workouts.ts`: add `sub_muscles` to both `EXERCISE_FIELDS` strings (the full one around line 210 and the list one around line 219). Add `sub_muscles?: string[] | null` to `ExerciseInfo`. It is optional because a copy cached before this ships has no such field, the same reason `has_incline` is optional.
- Anything else that builds an `ExerciseInfo` by hand (for example the row mapping in `apps/mobile/src/data/custom-exercises.ts` around line 77) passes `sub_muscles` through.

## 3. Library filter

All in `apps/mobile/src/components/exercises/library-filters.tsx`. The library and the workout's exercise picker both use `FilterChips` and `useLibrarySearch`, so both get this with no changes of their own.

State:

- Add `subMuscle: string | null` to `Filters` and `subMuscle: null` to `NO_FILTERS`.
- Picking a muscle in the Muscle sheet sets `subMuscle: null`. Clearing the Muscle chip clears both.
- `anyFilter` includes `subMuscle`. The custom-only empty-copy check also requires `!filters.subMuscle`.

Matching, in the `rows` memo:

- With `subMuscle` set, an exercise matches when `e.sub_muscles?.includes(filters.subMuscle)`, and the primary-muscle check is skipped. That way Chest then Upper chest still finds Landmine Press.
- Otherwise the muscle check works as it does today.

UI:

- When `filters.muscle` has sub-muscles (`subMusclesFor(filters.muscle).length > 0`), `FilterChips` renders a second horizontal chip row directly under the first. It holds one chip per sub-muscle in vocabulary order, labelled with `subMuscleShortLabel`.
- Single select. Tapping an idle chip selects it and replaces any other. Tapping the active one clears it. Reuse the existing `Chip` look: idle is outlined, active is accent-soft with ×.
- The row gets the same `contentContainerStyle` as the main row so its left edge lines up in the picker, plus `spacing.sm` above it.
- No row for a muscle with no sub-muscles (quads, lats and the rest), and none when no muscle is picked.
- No heading or caption on the row. The active Muscle chip above it is the context.

## 4. Exercise screen and info sheet

`exercise-screen.tsx` (around line 357) and `exercise-info-sheet.tsx` (around line 133) build a muscle label list from the primary muscle plus secondaries. Insert `subMuscleList(exercise.sub_muscles).map(subMuscleLabel)` right after the primary muscle's label, so a face pull reads "Shoulders, Rear delts, Rotator cuff, Upper Back". Body highlights stay as they are. The diagram has no per-head layers.

## 5. Custom exercises

Optional field. A user can leave it blank.

- `packages/shared/src/custom-exercise.ts`: add `subMuscles: SubMuscle[]` to `CustomExerciseDraft` and `[]` to `EMPTY_DRAFT`. `draftToRow` writes `sub_muscles` (only keys whose parent is the draft's `primaryMuscle`, max 2). `rowToDraft` reads it through `subMuscleList`. `draftProblem` gains no new rule.
- Tests in `custom-exercise.test.ts` cover round-tripping sub-muscles through `draftToRow` and `rowToDraft`, dropping a sub-muscle that belongs to another parent, and capping at 2.
- `apps/mobile/src/data/custom-exercises.ts`: `updateCustomExercise`'s patch includes `sub_muscles`. Create already sends the whole row.
- `custom-exercise-sheet.tsx`: a new `ListRow` labelled "Focus", placed between "Main muscle" and "Also works". It shows only when the main muscle has sub-muscles. Its value is the selected short labels joined with ", ", or nothing. It opens a `PickManySheet` titled "Focus" listing `subMusclesFor(primaryMuscle)`. A third pick is ignored while 2 are selected.
- Changing the main muscle clears `subMuscles`.
- The CHECK constraint already rejects unknown keys server-side. No SQL change.

## Out of scope

- Web exercise library and pages.
- Back and leg sub-muscles (lats vs upper back detail, glute med, quad heads).
- Per-head body diagram layers.
- Editing tags from /admin.

## Test steps for Alan (Simulator)

1. Workout tab, then Exercise library. Tap Muscle and pick Shoulders. A second row appears with Front delts, Side delts, Rear delts and Rotator cuff.
2. Tap Rear delts. The list shrinks to rear delt work (Face Pull, Reverse Flyes, Cable Rear Delt Fly and so on) and no overhead presses show.
3. Tap Rear delts again. It clears and the full shoulders list returns.
4. Pick Chest, then Upper chest. Landmine Press is in the list.
5. Pick Biceps. The row shows Long head, Short head, Brachialis. Pick Brachialis and only hammer, reverse and Zottman curls show.
6. Clear the Muscle chip with its ×. The second row disappears.
7. Pick Quads. No second row appears.
8. Start an empty workout, open Add exercise, and repeat steps 1 and 2 in the picker. The second row lines up with the first.
9. Open Face Pull's exercise screen. The muscle line reads Shoulders, Rear delts, Rotator cuff, then the rest.
10. Create a custom exercise with main muscle Triceps. A Focus row appears. Pick Long head, save, then filter Triceps and Long head. The custom exercise shows.
11. Edit that custom exercise and change the main muscle to Chest. Focus clears.
12. Repeat steps 1 to 3 on the Android emulator.
