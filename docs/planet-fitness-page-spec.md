# Planet Fitness workout plan page

Branch `planet-fitness-page`, worktree `~/code/liftcamp-planet-fitness-page`. Web only (apps/web plus one shared fixture). No mobile changes, no OTA.

## Goal

A guide-length routine page at `/routines/planet-fitness-workout-plan` targeting "planet fitness workout plan" (1,600 searches a month, difficulty 9) and its variants. The routine already exists in the database once Alan runs `docs/planet-fitness-routine.sql`: program name **Smith Machine Full Body**, slug `planet-fitness-workout-plan`, beginner, 3 days a week, equipment `gym`, two variations (Full Body A, Full Body B), `program_order` 41, hidden from onboarding.

Naming rule (decided 3 Dec 2026): the app never says Planet Fitness. The web page names it in the title, H1, breadcrumb and meta, with a not-affiliated line. So the page needs web-only display fields that override the in-app program name.

## Files to bring into the worktree

Untracked files on main's working tree, copy them in first:

- `~/code/liftcamp/docs/planet-fitness-page.json` holds one routine entry. Add it as a new key under `routines` in `docs/routine-guides.json`, verbatim. Then delete the copied `planet-fitness-page.json` from the worktree; don't commit it.
- `~/code/liftcamp/docs/planet-fitness-routine.sql`: commit as `docs/planet-fitness-routine.sql`.
- This spec: commit as `docs/planet-fitness-page-spec.md`.

## Changes

### 1. New optional copy fields (apps/web/src/lib/routine-copy.ts)

Add to both `GuideEntry` and `RoutineCopy`, all optional, and pass them through in the `GUIDES` mapping:

- `title?: string`: the full `<title>`, used verbatim. When set, skip the "Free {name} Workout Routine" builder. Fail the test if it's over 60 characters.
- `heading?: string`: H1 text. Replaces `{routine.program} Workout Routine`.
- `displayName?: string`: the web name for the routine. Use it for the breadcrumb's last item (visible and the BreadcrumbList JSON-LD), the FAQ heading ("{displayName} questions, answered") and any other JSON-LD `name` that uses the program name.
- `disclaimer?: string`: rendered in the hero as its own small muted line (same style as the "3 days a week · …" meta line) directly under that meta line.

Keep `routine.program` ("Smith Machine Full Body") in the CTAs, the sticky CTA and the day cards. Someone who downloads the app finds the routine under that name.

### 2. Route (apps/web/src/routes/routines_.$slug.tsx)

Wire the four fields above. `og:title` follows the title. Every routine without the fields must render exactly as it does today.

### 3. Tests and fixture

- `apps/web/src/lib/routine-copy.test.ts`: the guide count goes from 4 to 5. Add assertions that `title`, `heading`, `displayName` and `disclaimer` match the JSON for entries that have them, and that `title` is 60 characters or fewer.
- `packages/shared/src/__fixtures__/system-templates.json`: add the two Smith Machine Full Body rows in the same shape as the existing rows, so the link checker knows the slug and `rank-programs` and `routine-art` tests see the new program. Use these values: program `Smith Machine Full Body`, program_slug `planet-fitness-workout-plan`, level `beginner`, days_per_week 3, equipment `gym`, program_order 41, hide_from_onboarding true, positions 1 and 2, names `Full Body A` and `Full Body B`. Exercises in order, A: smith-machine-squat 3x8-10, dumbbell-bench-press 3x8-10, wide-grip-lat-pulldown 3x8-10, seated-hamstring-curl 3x10-12, side-lateral-raise 3x12-15, ab-crunch-machine 3x12-15. B: leg-press 3x8-10, smith-machine-romanian-deadlift 3x8-10, seated-cable-rows 3x8-10, dumbbell-shoulder-press 3x8-10, triceps-pushdown 3x10-12, dumbbell-bicep-curl 3x10-12. Match whatever exercise fields the other fixture rows carry (look them up in the fixture's existing rows for the same slugs where possible).
- If adding the program changes any existing routine-art or rank-programs expectation, report which and why. Don't silently update an expectation for a different routine.

### 4. Art, og image, sitemap, llms.txt

- Art and tint are computed from the program list. Report which art key and tint the new routine gets, and whether it duplicates Machines Only's art. Don't add new images.
- Run `pnpm --filter @liftcamp/web og-images` only after Alan confirms the SQL is live (the script reads the live routine list). If it isn't live yet, say so and skip.
- Confirm the sitemap and llms.txt pick up the new slug from the database with no code change. If llms.txt has hand-written routine lines in `src/lib/llms-notes.ts`, add one line for this page using the displayName.

### 5. Checks to run

- `pnpm --filter @liftcamp/web test`
- `pnpm --filter @liftcamp/shared test`
- `pnpm --filter @liftcamp/web build`
- `tsx apps/web/scripts/check-guide-links.ts` if it covers routine guides

When every check passes, commit (including any og-images output), push the branch, then merge it into main and push main so Vercel deploys to production. If any check fails or a test expectation for another routine changed, stop before merging and report. Report anything you had to decide.

## Alan's test steps (production, liftcamp.app)

1. Open `https://liftcamp.app/routines/planet-fitness-workout-plan`.
2. Browser tab reads "Planet Fitness Workout Plan for Beginners (Free 3-Day)".
3. H1 reads "Planet Fitness Workout Plan for Beginners". Breadcrumb reads "Routines › Planet Fitness Workout Plan".
4. Under the "3 days a week · 12 exercises · gym" line, the not-affiliated line shows in small muted text.
5. Sections appear in this order: Who this plan is for, What you'll use (12-row table), Weekly schedule (with the A and B day cards right after it), Sets reps and rest, Using the Smith machine, How to add weight, Swaps when a machine is taken, Common mistakes, then FAQs headed "Planet Fitness Workout Plan questions, answered".
6. The hero button and sticky CTA say Smith Machine Full Body, not Planet Fitness.
7. Click every link in the sections. None 404.
8. Open `/routines/arnold-split` and `/routines/machines-only-workout`. Titles, H1s and breadcrumbs are unchanged from production.
9. View source on the PF page: `og:title` matches the tab title, and the BreadcrumbList JSON-LD uses "Planet Fitness Workout Plan".
10. Check the page on a phone width and in dark mode.
