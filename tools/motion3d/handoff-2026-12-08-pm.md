# LiftCamp 3D motion demos: handoff addendum, 8 Dec 2026 (afternoon)

Read handoff-2026-12-08.md first. This covers the session after it.

## What changed
- engine.js: weight clearance (`clearWeights`). Held dumbbells and free bars are moved clear of each body's own leg skin at load. Details in motion-qa.md, last section. `engine.pre9.js` is the engine Alan approved.
- qa_run.py: sharded whole-library QA runner. qa2.py gained a `QA_PART` env var for it.
- tools/ba.py: before/after strips.
- baselines/: all 320 re-saved from the approved engine. The regression check works again.
- Motion JSON is unchanged. Prod is unchanged: 160 exercises, checksum ad9614e3260ca9102b7c473540e3861e.

## Approved by Alan (8 Dec, 2:40pm)
- He approved all 27 moved exercises (review page: https://claude.ai/artifact/PWYLfLt3exu5EqBkLCb7sf). He approved them as a set without per-exercise notes.
- Baselines for the 27 were re-saved from the new engine, so all 320 baselines now match engine.js.
- Main gallery republished on the new engine with the 27 marked "updated".
- engine.pre9.js is the engine before the clearance, kept for reference.
- The loose files in ~/code/liftcamp/tools/motion3d may be older than the tarball: unpacking over the folder was blocked in that session. Restore from the tarball.

## Rounds 2 and 3: approved as a set (8 Dec, 4:14pm)
- Alan chose not to review these individually. Details in motion-qa.md.
- NOT loaded to prod: `motion-hip-machines-2026-12-08.sql` (abductor, adductor). The update was blocked by a permission check in that session; ask Alan before retrying. Until then prod has the old motion for those two and the library checksum differs (local, 160 approved: 3085a3c081d39da78a59d0c87bb5d3cc with the new hip machines).
- Baselines match the current engine for all 160 approved exercises.

## Batch 9: waiting on Alan
- Six kettlebell exercises in the main gallery under "Batch 9 (new)", filter "Only new". Not in prod; `motion-batch9.sql` is ready. After approval: load it, `STRICT=1 python3 qa_run.py <six slugs> --baseline save`.
- Next in the family, in order of how little is assumed: front squats with two kettlebells (rack from the presses, legs from the goblet squat), one-arm row and one-arm floor press (need to know what the free arm does: see the GIF), push press and thruster (press plus a leg dip), kettlebell hang clean and two-arm clean (from alternating-hang-clean, after fixing its bell-in-arm).

## Strict QA state
67 failing exercises at the start, 52 after the weight clearance, 49 after pad fit, 44 after the reach limit, none newly failing. 166 exercises in the tree (160 approved, 6 waiting). The handoff's "about 50" was measured differently or earlier; 67 is what the restored tree gave.

## Agreed plan (Alan, 8 Dec)
1. Make the gate binary: fix the remaining 52 by shared cause, written waivers for the rest. Next groups: side-pad contact (19), hands in handles (14), female forearm stretch at the hang (11).
2. Add missing checks: back-on-floor contact for lying moves, equipment against equipment, hand against head, band against a real surface.
3. Work by family: one parent through all review rounds, then its variations.
4. Review by tags in the gallery (approve or flag per exercise, with body part and issue type).
5. Commit tools/motion3d and split author.mjs by family.
6. Pilot the family approach on kettlebells (36 GIFs waiting, 2 motions done).
Write the form spec in qa_specs.json from the reference before authoring; only 26 of 160 have one.

## Library counts (prod, 8 Dec)
913 library exercises, 546 with a GIF, 160 with motion, 407 with a GIF and no motion.
