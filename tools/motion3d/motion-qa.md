# LiftCamp 3D demos: hand and grip guardrails

Read this before authoring or changing any exercise animation. The goal is that hand problems get caught by a script before anyone has to watch the animation.

## The gate

Run `bash qa_all.sh` (it builds nothing; run `bash build_cmp.sh` first). It plays every exercise on both bodies through two full reps at 1% steps and checks each hand:

| Check | What it measures | Limit |
|---|---|---|
| pen | Deepest hand or finger skin inside the bar or handle (mm) | no worse than -4 |
| jerk | Biggest sudden jump of a fingertip or thumb tip between 1% steps, after removing smooth motion (mm) | 6 or less |
| thumb | Thumb tip to the index finger's base segment (mm) | 40 or less |
| tout | Thumb tip standing off the handle surface (mm) | 38 or less |

A glitch shows up loudly: real flicker scores 10 to 100+ on jerk, a hitchhiker thumb scores well over 40 on tout. The last line printed is the number of failing hands. It must be 0 before an exercise is shown to Alan or added to the SQL.

To check one exercise: `python3 qa.py <slug> [<slug> ...]`.

## Rules the engine enforces (don't undo these)

1. The mesh hand follows the solver's grip frame exactly (`handAt` with k = 1). Blending the hand toward the forearm made the hand-to-bar relationship drift through the rep, which caused the fingers to sink in at one end of the rep.
2. The realistic hand's knuckle line sits 3 cm off the handle surface (`KNUCK` in engine.js). The solver's old 1.4 cm value put the palm inside the bar.
3. Fingers and thumb are solved once the grip settles (about 6 frames in) and then stay fixed relative to the hand for the rest of the exercise (`gripCache`). That is what makes them stationary. Never re-solve fingers per frame.
4. Each finger curls from open until it first touches the handle. There is one continuous search with no branch switching.
5. The thumb is solved with CCD toward a point resting on the index finger's middle segment, then each joint opens just enough to clear the handle.
6. The hand slides off the handle (not rotates) by a smooth maximum of palm and knuckle overlap, capped at 2.5 cm (`seatHand`).
7. The solver's grip loop runs 12 iterations so each frame converges. With 4, the pose depended on the previous frame and flickered.
8. Elbow width (`elbowW`) uses a smooth cost with a pull toward last frame's angle. Its old pick-the-best-candidate rule hopped between solutions.
9. Hand and bar targets are re-placed from the author's shoulder at the authored hip (`Hauth`), not the body's adjusted hip. The old version bent the female's arms on standing exercises.
10. Lateral raises use `neuRef: 'front'` so the dumbbell handle stays front-to-back. Hammer curls keep the default neutral rule (the handle turns with the forearm).

## Authoring rules for new exercises

- Standing exercises use the shared stance: ankles at `STANCE` (shoulder width) with `toeOut: STANCE_TOE` (12 degrees). Pulls use toeOut 8, squats 15. Never leave toeOut at 0.
- Feet direction comes from the sole's long axis, so toeOut means what it says.
- Seated leg-press style keys are scaled to each body's leg length by the engine; author them on the male legs.
- Bars that move toward the torso (rows, curls finishing high) must stop in front of the chest: keep at least 20 cm from the spine line at the touch point (row `FR = 0.2`).
- New equipment with a handle must expose `gripC` and `gripZ` for the hands (barbell, dumbbells and leg press do) so the grip solver and the QA can see it.
- Benches and machines stand on cross feet (a |---| footprint), not a single rail.

## When the QA fails

- pen: check the grip frame first (`KNUCK`, `gripR`), then `seatHand`. Don't paper over it by thinning fingers.
- jerk: find which tip and where (`/tmp/jd3.py`-style frame dump). Per-frame searches with discrete picks are the usual cause. Make them continuous or cache them.
- thumb or tout: look at the thumb from the bottom-right of the hand. The target is on the index finger's middle segment.

# Whole-body guardrails (added 1 Dec 2026)

The hand gate above only looks at hands. `qa2.py` checks everything else Alan kept catching in review. Nothing goes to Alan, into the gallery or into SQL until **both** gates pass and I've looked at the contact sheet.

## Workflow for a new exercise

1. Author it in author.mjs, starting from an approved template (cable tower, bench, lever machine, pull-up rig, dip station, Smith frame). Use a reference video if Alan has one.
2. `node author.mjs && bash build_cmp.sh && bash build_lab.sh`
3. `python3 qa.py <slug>` (hands) and `python3 qa2.py <slug>` (body, equipment, motion). Fix until both pass. Don't raise a limit to make something pass.
4. `python3 sheet.py <slug>` and look at `sheets/<slug>.png` (4 angles x 3 rep positions x both bodies, failures printed on top).
5. Only then publish to Alan. After he approves: `python3 qa2.py <slug> --accept` and `python3 qa2.py <slug> --baseline save`.
6. Any engine.js or body.js change: `python3 qa2.py --baseline check` on everything. A regression over 3 mm on an approved exercise has to be explained or fixed.
7. Every new bug Alan finds becomes a new check or a new case in `qa_selftest.py`.

## Checks (limits in qa_limits.json)

| Check | Catches | Limit |
|---|---|---|
| limb | Arm or leg segment off its normal length (the stretched female legs, long forearms reaching for handles) | 6% |
| limb_range | Segment length changing during the rep | 4% |
| rigid | A machine part that should be solid changing length (dynRod radius >= 12 mm) | 2 mm |
| equip_hard | Skin inside frame, steel, plates, dumbbells (hands excluded, qa.py covers them) | 10 mm |
| equip_pad | Skin sunk into a pad (some is normal sitting) | 36 mm |
| equip_cable | Cable or rope through the body | 3 mm |
| self | Limbs through each other: forearm/upper arm vs thigh/shin, shin vs shin, foot vs foot (thighs may touch) | 8 mm |
| floor | Skin below the floor | 15 mm |
| slide | A planted foot (within 4 mm of the floor) sliding | 15 mm |
| jerk | Any joint or rod end jumping between 1% steps (rope flips, knee pops, elbow flicker) | 6 mm |
| wrist | Wrist bent away from neutral while gripping | 45 deg |
| stretch / squash | Skin edges stretched or squashed vs rest (99.85th percentile; shoulder/lat collapse, candy-wrapping) | x2.9 / x0.25 |
| regression | Skin moved vs the approved baseline (`--baseline check`) | 3 mm |

## Signed-off exceptions

`qa_allow.json` holds the 75 approved exercises' worst values as of 1 Dec 2026. They only fail if they get worse. That file is a record of known flaws, not a list of acceptable ones; see `qa-findings-2026-12-01.md`.

## Self-test

`python3 qa_selftest.py` breaks copies of approved exercises the way past bugs did (legs stretching, dumbbells in thighs, ankles crossing, a jump mid-rep, feet through the floor) and confirms each one fails. Run it after touching qa_lab.js or the limits.

## Files

qa_lab.js (measurements, bundled to qa_lab_out.html by build_lab.sh), qa2.py (judge + report), qa_limits.json, qa_allow.json, baselines/*.json.gz, sheet.py, qa_selftest.py. Engine hooks: `__dbg.mb()`, `__dbg.equip`, `userData.dyn` on dynRods, `MB.K` limb stretch factors.

## Round 5 additions (2 Dec 2026)

Built from the 11 review notes on batch 5. Before this round the checks caught 2 of them; the self-test now re-creates 8 of them and catches all 8.

| Check | What it catches | Limit |
|---|---|---|
| equip_hard (tightened) | Bar or handle in visible skin (V-bar in the crotch, curl bar in the thighs) | 4 mm (was 10) |
| equip_padside | A pad pressing from the side or above (leg extension hold-down, hip machine pads, chest pads). Pads the body rests on (top face up, or skin within 4 cm of a level pad's top) stay under equip_pad | 8 mm |
| wrist_wb | Wrist bend while the body's weight hangs on or presses through the hands (dips, pull-ups, inverted row) | 25 deg |
| seat | Seated or lying exercises: the lowest trunk skin must rest on the equipment straight below it. Fails if it floats or sits off the edge | 10 mm |
| handle | Free grips only (dumbbells, rope ends). Neutral grips must stay in the sagittal plane (no inward tilt), over/underhand grips across the body; spec can ask for vertical, level or any | 28 deg |
| spec | Per-exercise joint positions or segment angles from qa_specs.json | 0 over |
| lint | Before rendering: key times run 0->1, EZ bar => C grip on every key, rope stopper side matches the spec | must pass |

`qa_specs.json` holds the per-exercise rules. Each rule names the review note it came from. Write one for every new exercise from its reference video or GIF before authoring it; qa2 prints a note for exercises that have none.

The whole-library strict run takes about 3 minutes (174 runs).

## Shoulder fix (2 Dec 2026)

Overhead arms went thin at the shoulder (Alan, triceps extension and every shoulder press). Cause: the upper arm bone turns about its own axis as well as swinging, but the shoulder and collarbone bones only swung, so the skin between them twisted like a candy wrapper. body.js now hands the girdle bones a share of the arm's twist (shoulder 90%, collarbone 36%), faded in from 60 deg of elevation so low-arm exercises are unchanged. The lat corrective is now on by default (4.5 cm at full elevation) and reshaped into the wing: out to the side a hand below the armpit, faded out at the armpit fold (it opened a crack there). Whole-library strict QA is identical before and after. Check overhead work from straight behind (rear.py) as well as the usual sheet.

Update (same day): the lats now have their own helper bone per side (lat0/lat1, added in body.js at load). It runs from the lat's origin low on the side of the back to its insertion on the upper arm just below the shoulder joint, and is aimed and stretched at the arm every frame; back and side skin below the armpit (torso and girdle weighted) hands it up to 60% of its weight, most at armpit height, none on top of the shoulder or at the waist. Together with the outward wing shape (7 cm on him, 5 cm on her at full elevation, centred just under the armpit) the back reads as a V from waist to armpit on overhead work. Whole-library strict QA unchanged.

Update 2 (same day): the lat helper bone is off (its weight share is 0). Aiming it at the arm opened a crease behind the armpit in side view. The deltoid cap shape now fades out for every exercise once the arm is raised forward (it only added a bump there once the girdle took its share of the twist). The lat wing pushes straight out to the side (no backward push), centred a little lower and kept clear of the armpit fold, which removed the dark tick at the back of the armpit. Front squat bar: per-body `male` / `female` {up, offset} on the barbell equipment.

## Weight clearance and QA runner (8 Dec 2026, afternoon)

Strict QA on the 160 approved exercises failed 67 of them. The largest shared cause was hand-held weights inside the legs (equip_hard on uleg): motions are authored against the solver's leg capsules, the skinned thighs are thicker, and the female's hands sit narrower over wider hips.

Engine fix (`clearWeights` in engine.js, called from `load` after `settleSeat`): per body, step through the rep, measure how deep this body's leg skin sits inside each held dumbbell or free bar, and store a level offset per point in the rep (25 points, Catmull-Rom between them) that moves the weight until it rests against the leg (up to 2.5 mm into the skin). The offset is applied to the hand or bar target in `solve`, swinging about the shoulder so the arm keeps its authored reach.

- Switched on only when a quick 9-point look finds the weight more than 3 mm inside the leg. 30 exercises switch on for at least one body; 27 move more than 3 mm.
- Off for keys with `rel`, `contact`, `anchor`, `rack` or `keepZ`, for prop dumbbells, and for bars with `attach` or on Smith rails.
- Equipment opts in by returning `clr()` (dumbbells and barbell do). `window.__noclr = true` before load turns it off; `__dbg.wclr()` returns the table.
- Result: 67 failing exercises down to 52, none newly failing. Approved by Alan on 8 Dec; `engine.pre9.js` is the engine before it.
- Load cost in headless Chrome: about +0.5 s for exercises it switches on for, near zero otherwise. If that matters in the Expo player, precompute the tables per body offline.

`qa_run.py` replaces running qa2.py bare on the whole library: one Chrome page crashes after about 80 exercises, so it runs qa2.py on chunks of 12 in separate processes and merges the reports. A crashed chunk is retried slug by slug. Whole library: about 9 minutes on 2 cores. `STRICT=1 python3 qa_run.py [--baseline check]`.

Baselines: the 4 Dec baselines were stale (every exercise failed the regression check against the approved engine after the 7-8 Dec body changes). All 320 were re-saved on 8 Dec from `engine.pre9.js`, then the 27 that moved were re-saved from the new engine after Alan approved them. Re-save them only after Alan approves a new look, and re-save all of them after any body.js change that alters the mesh.

`tools/ba.py slug [...]` renders before/after strips (front and side, both bodies) for a change that a window flag switches off.

Still failing strict after this (52 exercises), by cause: side-pad contact 19, hard equipment 18 (machine frames against feet, shoulders and arms; pushdown bars against thighs), hands inside handles 14, forearm length changing or stretched 11 (mostly female at the hang: deadlifts, shrug, upright row, overhead rope work), jerk 8, plus smaller groups.

## Pad fit, round 2 (8 Dec 2026, late afternoon) - waiting on Alan

The side-pad group (equip_padside, 19 exercises) is several separate causes, not one. Fixed so far, 49 exercises still fail strict:

- Adjustable bench seat (engine, `fitSeat` on the incline bench, called from `settleSeat`): when the body sits more than 8 mm inside the seat, the seat comes down to meet it (4 mm into the foam, at most 5 cm). The body doesn't move. Switches on for the female on 12 incline or upright bench exercises. `window.__nolift` turns it off.
- Hip machines (author.mjs `hipMachine`): backrest moved back 7 cm so its front face is 10 cm behind the spine line, as on the bench. Adductor legs close to 9 degrees, where the inner pads meet.
- Thigh pads (engine, `fitBody` on thighPads, called from `load`): each pad backs off along its own direction until its own thigh presses 3 mm into it (at most 4 cm). `window.__nofit` turns it off.
- `engine.pre10.js` is the engine before this round (clearance approved, pad fit not yet). `motion-hip-machines-2026-12-08.sql` holds the two changed motions; not loaded.
- `tools/pads.py slug` lists which equipment part the skin is inside, with the part's size and position. `tools/ba.py` uses `qa_lab_before.html` as the "before" when it exists (build it from the earlier engine.js and exercises.json).

The regression check only tracks skin, so equipment that moves (a seat, a backrest) never shows up in it. Worth adding equipment positions to the baseline.

Side-pad failures still open, each its own cause:
- barbell, Smith and machine hip thrust: bar pad or belt 11 to 40 mm into the hip crease.
- ab crunch machine: upper arms 45 mm into the shoulder pads.
- lying hamstring curl: trunk 23 to 30 mm and arms 18 to 28 mm into the bench pads.
- hyperextension: thighs 30 mm into the thigh pad's end, shins and feet 10 to 19 mm into the ankle roller.
- seated cable rows (both) and seated hamstring curl: female calves 35 mm into the seat front.
- preacher curl: armpits 13 to 18 mm into the pad. machine row: chest 10 mm into the chest pad. leverage shoulder press: female back 12 mm into the backrest. barbell shoulder press: female head 21 mm into the backrest.
- alternating hang clean: thigh 13 mm into a part coloured as a pad (check whether it is one).

## Round 3 and batch 9 (8 Dec 2026, evening)

Alan approved rounds 2 and 3 as a set at 4:14pm without reviewing each change ("trust that these small fixes are all valid"). Strict failures: 67 at the start of the day, 44 now, none newly failing. `engine.pre11.js` is the engine before round 3.

Reach limit (engine, `buildReach`, called from `load` before `clearWeights`): where a hand or bar target is further from the shoulder than the arm is long, the forearm stretched to reach it. At load, per body, the stretch is measured through the rep and the target is pulled back toward the shoulder by that much. Only switches on when a forearm is stretched more than 5 mm; a fixed machine handle (pulling doesn't help) is left alone. `window.__noreach` turns it off. It cleared every limb and limb_range failure in the library.
- Tried and backed out: scaling free-bar grip width to each body's shoulders, and clamping every target to arm reach in `solve`. Both moved 76 exercises (the female's hands 6 cm on every bench press and pull-up). Grip width per body is a form decision for Alan.

QA changes to flag to Alan:
- Kettlebell bells are now checked as hard equipment (spheres tagged `userData.qaSphere`). Before, QA only saw boxes and cylinders, so a bell could sit inside an arm or thigh unseen. This surfaced the approved alternating hang clean: bell 27 mm (male) and 41 mm (female) inside the upper arm at the rack.
- Looping motions: the jerk check steps 40 ms of the cycle, never coarser than 1%. A 1% step of a 7 s alternating loop covers twice the time of a 1% step of a 3.5 s rep.
- Weight clearance rests 2 mm into the skin (was 2.5) and samples 48 points on loops; kettlebell pairs are now covered by it.

Batch 9 (waiting on Alan): six kettlebell exercises, all passing strict with specs on both bodies. two-arm-kettlebell-row, alternating-kettlebell-row, two-arm-kettlebell-military-press, kettlebell-seesaw-press, alternating-kettlebell-press, alternating-floor-press. SQL: motion-batch9.sql (not loaded). No baselines saved yet.
- Process used: spec in qa_specs.json first, then derive from an approved parent in author.mjs (`parent(slug)`, `armPath`, `alternate`), changing only the equipment, where the bell hangs (`kb`), and the timing.
- The specs were written from the database descriptions. The sandbox cannot reach the Supabase GIF storage and the GIFs are not on the Mac, so no reference GIF was seen. Download them to the Mac (as tmp-batch8-gifs was) before the next kettlebell batch.
- Spec lesson: joint-position limits in metres are body-size-naive (an elbow 12 cm below the shoulder on the male is 10.6 cm on the female). Write limits that hold on the smaller body, or add ratio checks.
- `alternate()` paces the hand evenly along the path with an ease that starts and stops at rest; the parents' own keys bunch travel into the last step before lockout, which is a whip at loop speeds.

## Shoulder rise trial (8 Dec 2026, evening) - NOT approved, waiting on Alan

Alan's long-standing complaint: with the arm overhead (presses, triceps extensions) the deltoid looks pinched and a deep V opens between the trapezius and the arm (example: dumbbell-one-arm-triceps-extension, rear view).

Finding 1 (fixed in this trial): the solver kept the shoulder joint where it sits with the arm hanging. Overhead, a real shoulder joint rises several centimetres (the shoulder blade turns up, the collarbone lifts). The arm was pivoting about a point that was too low. `buildShrug` in engine.js raises the joint along the spine with upper-arm elevation (0 below 80 degrees, 4.5 cm at 170; body.js adds its own 3 cm), per side, from a table built at load; the hand and whatever it holds rise with it so elbow angles are unchanged. Free hands and free bars only. body.js takes `shrug` per side. `window.__ash = 0` turns it off; the gallery has a "Shoulder rise" button (key R) that flips it in place.
- It makes the V shallower and the trap-to-arm slope fuller. It does not remove the notch.
- Cost: 36 approved exercises move (up to 6 cm at the hands). Skin stretch in the armpit rises from about 2.6 to 3.0-3.1 on the female and trips the 2.9 limit on about 20 runs; nothing visible there in close-ups. If Alan approves the look, sign those off with `--accept`, don't raise the limit.
- A prop held in both hands (seated triceps press) stays where its key puts it; only the shoulders rise.

Finding 2 (not done): the joint should also move toward the neck as it rises, and the trapezius skin has to follow on an arc, as if the collarbone pivoted at the breastbone. Moving only the joint inward (`window.__ain`, off by default) deepened the notch because the trap skin stayed put. body.js moves the girdle bones by translating them (`lift`) plus a share of the arm's swing; the next step is to pose `clav` by rotating about its sternal end by the elevation, carry `shoulder` on it, and re-tune or remove the corrective shapes stacked on top (delt cap, trap lift, trap hold, rear delt, lat hold, armpit fill, delta mush), several of which exist to hide this.

Tried and rejected: extending the delta-mush region into arm-weighted armpit skin (`__mua`) doubled the stretch.

`engine.pre12.js` and `body.pre12.js` are the approved versions. Baselines are the approved look. `tools/shoulder.py` renders shoulder close-ups under any window flags.

## New shoulder skinning proof (8 Dec 2026, evening) - proof only, NOT approved

Alan on the shoulder rise: "better in a way but still bad"; from some angles the deltoid is pinched and joins the torso by a flat flap of skin.

Cause: linear blend skinning. A vertex shared between the torso side and the upper arm is placed at the weighted average of where each bone would put it. With the arm overhead those bones are about 170 degrees apart, so the average lands near the joint axis and the surface collapses to a sheet. Every corrective layer in body.js (delt cap, trap lift and hold, rear delt, lat hold, armpit fill, delta mush) pushes that collapsed skin along its normal; none restores the volume. Changing how the arm's swing is split across clav/shoulder/uarm (`__ca`, `__sa`, `__sb`) moves the collapse but does not remove it (tested three splits).

Proof (body.js, `window.__cor = true` before the body is built): centre-of-rotation skinning (Le and Hodgins 2016) for the CPU-skinned shoulder region. Each vertex gets a centre of rotation worked out once from the rest pose (area-weighted average of the triangles whose skin weights are most like its own, sigma 0.1). Per frame the centre moves by the ordinary blend and the vertex turns about it by the blended bone rotations (quaternions, sign-aligned to the heaviest bone). Arm-led skin that shares weight with the torso side (`ext`) joins the pass-through set so both sides of the seam use the same method; it is not smoothed.
- Looks best so far with an even split of the swing: `__ca = 0`, `__sa = 0`, `__sb = 0.67` (clav 35%, shoulder 67%). The gallery's "New shoulder" button (key N) sets all four.
- Result on dumbbell-one-arm-triceps-extension, male: the arm joins the torso with full volume and a lat sweep, no flap; the trap-to-arm slope is smooth from behind.
- Known flaws: thin dark crease lines round the back of the armpit and along the collarbone on presses (not yet traced: could be the posed normals on `ext`, or the old corrective shapes doubling up now that the collapse they were tuned against is gone). Female body not checked. No QA run with it on. Centres are cached per body; first load of a body costs about 0.3 to 1.7 s more in headless Chrome, and a frame about 2 ms more. `__mua` is broken on its own and should be removed.
- If approved: make it the default, re-tune or delete the corrective shapes one by one with it on, run strict QA and the regression check (every overhead exercise will move), then re-save baselines.

Update (same evening, after Alan's review of the proof): full centre-of-rotation skinning overfilled the deltoid and lat ("twice as big"). Now: the result is a mix of plain blending and centre-of-rotation (`window.__cork`, 0 to 1, default 0.4, read every frame; the gallery has a live "Shoulder volume" slider); the deltoid cap, lat wing and rear deltoid fill shapes are scaled by `window.__corfx` (default 0) while the new skinning is on; and the girdle's share of the arm's twist (`__tw`) defaults to 0 with it on, which removed the creases from the neck to the shoulder blade (the twist share was wringing the skin; blended rotations already carry the twist). Alan at volume 40: "much better, no ugly pinching". A short crease remains at the back of the armpit at lockout. Still to do: female body, strict QA and regression with it on, then make it the default.

## New shoulder is the default (8 Dec 2026, 6:25pm) - approved by Alan ("not perfect but close enough", apply to all)

- body.js: centre-of-rotation skinning is on unless `window.__cor === false`. It fades in with upper-arm elevation per side (`newS`: 0 below 50 degrees, 1 from 100), and so do the even swing split (collarbone 35%, shoulder 67%), the twist share going to 0 and the fill shapes scaling to `__corfx`. Arms-down exercises keep the earlier look. Volume mix `__cork` 0.4. engine.js: shoulder rise 4.5 cm (`__ash`).
- Strict QA, 166 exercises, both bodies: 44 failing before, 54 after, no crashes. All ten new ones are skin stretch in the armpit (15 runs, 2.91 to 3.26 against 2.9; 14 female, plus superman male) except band-assisted-pull-up (male shoulder skin 12 mm into a frame part at the top). The stretch runs are signed off in qa_allow.json (`--accept`, 8 Dec); strict mode still reports them.
- 85 exercises moved more than 3 mm (overhead work 55 to 75 mm at the hands from the shoulder rise; pulldowns and pull-ups 15 to 45 mm; arms-forward work under 10 mm). Baselines re-saved for all of them.
- Open: a short crease at the back of the armpit at lockout; band-assisted-pull-up contact; first load of a body is 0.3 to 1.7 s slower (centres are cached per body after that); `__mua` is dead code; the old fill shapes and twist share now only act below 100 degrees and could be retired after a pass with Alan.
- `engine.pre12.js` / `body.pre12.js` are the versions before the shoulder work.

## 9 Dec 2026: batch 10 (kettlebells, from the reference GIFs)

Alan downloaded the 37 kettlebell reference GIFs to `~/code/liftcamp/tmp-kettlebell-gifs`. Specs were written from them first.

New (169 exercises in the tree, 160 live):
- `front-squats-with-two-kettlebells`: hip path of `front-barbell-squat`, torso a little more upright (TOR table), rack from the kettlebell presses.
- `kettlebell-thruster` (loop, 5.2 s): squat with the bells racked, stand, press, lower.
- `double-kettlebell-push-press` (loop, 4.4 s): 30% dip, press, lower.

How they are built (author.mjs, inside the batch 9 presses block): `sqAt(depth)` gives hip and torso along the squat (Catmull-Rom through the parent keys), `frame(t, depth, press)` keeps the fist where the press path puts it relative to the shoulder and turns the hand offset, elbow pole and bell direction with the torso. `loopKeys(N, depthFn, pressFn)` writes 48 even keys.

QA changes:
- `qa2.py` specs accept `vert_min` next to `vert_max`.
- `qa_lab.js` jerk step for loops is 20 ms (was 40 ms). A single-movement demo is checked at 1% of a stroke, 13 to 18 ms, so 40 ms held a squat inside a loop to a limit about 5 times tighter than the same squat on its own.
- Female lockout stretch (x3.01, armpit) signed off for the thruster and push press, the same sign-off the approved presses carry.

Strict QA: front squat passes on both bodies. Thruster and push press pass on male; female fails strict only on the signed-off armpit stretch.

Reference check of batch 9 against the GIFs (not changed yet, waiting on Alan):
- kettlebell-seesaw-press: reference presses one arm at a time with the other racked, with a slight lean and upward look. Ours moves both arms in opposite directions at once.
- alternating-floor-press: reference has legs straight on the floor. Ours has knees bent (from the dumbbell parent).
- two-arm-kettlebell-row: reference grip looks palms-back. Ours is neutral.

SQL: `motion-batch10.sql` (not loaded). Still not loaded: `motion-hip-machines-2026-12-08.sql`, `motion-batch9.sql`.

Next: fix alternating-hang-clean (bell 27/41 mm inside the shoulder, 32 mm jerk), derive kettlebell-hang-clean and two-arm-kettlebell-clean, then one-arm row and one-arm floor press.

9 Dec, 8:30am: Alan on the push press: not enough push off the ground. Dip deepened from 30% to 48% of the squat (a quarter squat), drive up is faster than the dip (0.75 s vs 0.9 s), press starts mid-drive. Spec dip check now wants the thigh 28 to 55 degrees from vertical.

### 9 Dec, later: push press dip (Alan)
Alan: not enough knee bend to launch the press. Dip is now 50% of the squat depth (was 30%), the leg drive takes 0.7 s, and the bells leave the rack while the legs are still extending. Feet stay flat. Spec dip window is thigh 28 to 55 degrees from vertical at u0.18, lockout at u0.48. Rising onto the toes at the top would need `ballPin` on both feet; not done.

### 9 Dec, later: push press heels (Alan)
Alan: the drive should bring the heels off the floor (nearly a jump) with the toes bent and still on the floor. Heels now rise 26 degrees as the legs finish straightening (u0.29 to 0.43) and settle by u0.62; hips and hands ride up with the feet. Rep is 5.0 s.
- author.mjs `onToes`: the ankle turns about the toe joint (0.14 behind, 0.047 above, measured on the male mesh).
- engine.js, new key option `toePivot: [along, below]` (saved copy before it: engine.pre13.js): moves the ankle and hips for each body's own foot (female 0.12 / 0.046), and owns the ankle-height offset on heel-up frames. Without it the female's toes floated 15 mm. Only keys that carry `toePivot` are affected, so no other exercise changes.
- The engine's `ballPin` was tried first and does not hold the toe joint with toe-out (z drifts 11 mm). Not fixed.

### 9 Dec, later: push press speed (Alan)
Alan: heel motion right but too slow, reads as standing up on the toes. Now a 4.4 s rep: dip 0.9 s, leg drive 0.48 s, heels up in 0.35 s and back down in 0.4 s (the arms take 0.9 s to extend). The spec allows jerk up to 12 mm for this exercise (measured 9.2 male, 10.3 female), with the reason recorded in qa_specs.json.

### 9 Dec: reference fixes on batch 9, and prod load
Alan: match the reference GIFs, and favour breadth over repeated review rounds.
- two-arm-kettlebell-row, alternating-kettlebell-row: grip palms-back (`grip: 'pro'`).
- kettlebell-seesaw-press: now a loop, one arm presses while the other stays racked, small shift away from the working arm, head tips up 10 degrees. (The engine has no torso side-lean: `roll` is read from keys but not used.)
- alternating-floor-press: legs straight on the floor (ankle [0.88, 0.1, 0.12], foot 75).
All four pass strict QA on both bodies. Baselines saved.

Prod (Alan said "load them"): 169 exercises now have motion, every md5 checked against `verify_sql.mjs`. Loaded: thigh-abductor, thigh-adductor, the six batch 9 exercises (with the fixes above) and the three batch 10 exercises. The app's player still needs the engine from this tarball (clearance, shoulder, `toePivot`) to match the gallery.
`tools/pack_sql.mjs slug...` writes a compact load script per exercise to /tmp/load (template key + only the numbers that change), about a third the size of the mksql output.

### 9 Dec: batch 11 (one bell, one arm), 172 exercises in the tree
- engine.js: kettlebell `n: 2` accepts `side: 'l' | 'r'` (one bell in that hand, the other hand free), like dumbbells.
- author.mjs `oneArm(k)`: left arm hangs from the shoulder (0.88 of full hang; at 0.94 and above the male reach table stretched the forearm 28 to 40% on the jerk, cause not found).
- one-arm-kettlebell-military-press-to-the-side, one-arm-kettlebell-push-press (same timing and heel lift as the double), one-arm-kettlebell-jerk (dip, drive, drop under into a second dip with the arm locked, stand, lower; 5.2 s).
- All pass strict QA on both bodies. Jerk spec allows jerk 12 mm and fist-in-handle 6.5 mm (measured 5.4 on male at the catch).
- SQL: motion-batch11.sql, NOT loaded. These need the new engine in the app (the old player has no one-hand kettlebell).
- Reference notes for later: kettlebell-seated-press is seated on the floor in a straddle with one bell; double-kettlebell-jerk is a split jerk (lunge catch).

### 9 Dec pm: batch 12, 174 exercises in the tree
- Alan approved #169 to #171 (one-arm military press, push press, jerk). Not loaded: they need the new engine (one-hand kettlebell).
- New, pass strict QA on both bodies first time: one-arm-kettlebell-row (#163; staggered stance, left hand flat on the left thigh) and one-arm-kettlebell-floor-press (#174; left arm on the floor, palm down). SQL: motion-batch12.sql, not loaded.
- Cleans PARKED. `wip-cleans-author.mjs.txt` (full author.mjs with a shared clean generator) and `wip-cleans-specs.json`. Four attempts failed the same way: bell 55 to 70 mm inside the forearm or shoulder while it turns into the rack, fist up to 38 mm inside the handle, and a 20 to 30 mm forearm jump at u0.32. The engine ties the bell's direction to the hand's handle axis, so the bell cannot turn round the wrist the way a real one does; it needs the handle axis keyed through the turn (hang: handAxis [0,0,1]; rack: free) or an engine option for the handle turning in the fist. The live #112 alternating-hang-clean is unchanged.
- Kettlebell count: 53 in the library, 38 with a GIF. 11 live in 3D, 5 more built and not loaded, 22 with a GIF still to do.
- Library with a GIF and no 3D (prod, 9 Dec): body only 100, dumbbell 70, barbell 67, cable 47, kettlebells 27, other 25, machine 16, smith 16, medicine ball 11, exercise ball 6, e-z bar 5, bands 5, foam roll 3. Total 398.

### 9 Dec pm: cleans fixed (Alan: fix the clean first, then the 22 kettlebells, then dumbbells). 177 exercises in the tree
The parked note above is superseded; the wip files are removed.
- Cause: the bell's direction was a world direction. On the way to the rack the forearm turns over under the fist, so a bell left pointing down ends up inside the forearm, and blending toward the rack direction flipped it (100 to 160 mm jumps).
- engine.js (saved copy before: engine.pre14.js): kettlebell equipment option `free: degrees` with key `kbTurn: { l: [w], r: [w] }`. The bell is placed relative to the hand: at w 0 out past the fist along the forearm's line, turning about the handle over the back of the hand by up to `free` degrees at w 1. Free grips now pass the forearm direction to the equipment (`gp.apply(axis, fore)`). Only equipment with `free` is affected.
- author.mjs: one generator (`cleanArm`, `cleanKey`, `DIP`, `UP`, `cleanLoop`). Stance and hinge from the old hang clean; fist rises close to the body, comes into the rack from in front; elbow leads up and out, then drops under; `kbTurn` starts at 30% of the pull; `free` 80 degrees (100 put the racked bell 15 to 40 mm into the shoulder).
- kettlebell-hang-clean (one bell), two-arm-kettlebell-clean, alternating-hang-clean (#112 rebuilt in place) and double-kettlebell-alternating-hang-clean (same motion; the library lists it twice). All pass strict QA on both bodies. Baselines saved.
- SQL: motion-batch12.sql (these four plus the one-arm row and floor press), NOT loaded. All need the new engine in the app; #112 in prod still has the old motion.
- Kettlebells with a GIF still to do: 19.

### 9 Dec pm: clean feedback (Alan)
- Pull too slow ("casually lifting"): dip 0.7 s, leg drive 0.48 s, pull to the rack 0.57 s (was 1.25 s), starting while the legs still drive. Rep 4.4 s. Spec allows jerk 26 mm on the four cleans (the swinging bell; reason recorded).
- Male bell hovered about an inch over the delt at the rack: `free` is now [male, female] = [94, 80] degrees. Male rests on the shoulder; female unchanged.
- #174 and #175 (and #112): the two bells overlapped at the hang. Two-bell versions hang at z 0.17 (was 0.09). QA never compared equipment with equipment, so it passed: new check `equip_equip` in qa_lab.js / qa2.py (tagged spheres pairwise, limit `equip_equip_mm` 0). All 13 two-bell exercises pass it.
- 9 Dec: #177 one-arm floor press, resting shoulder mangled (Alan). The resting arm's elbow pole pointed into the floor ([0,-1,-0.2]), twisting the upper arm; now out to the side ([0.3,0.3,-1]).

### 9 Dec pm: batch 13, 180 exercises in the tree
- `armP(s, p, wide)`: 0 hang, 1 rack, 2 overhead (the press path past the rack, bell kept on the back of the forearm).
- one-arm-kettlebell-clean-and-jerk (7.2 s loop; clean, pause in the rack, jerk with a catch dip, lower in two stages). Passed strict QA on both bodies first run.
- one-arm-kettlebell-snatch, double-kettlebell-snatch: own arm path `snArm` (one line from hang to lockout; going by way of the rack put a 41 mm corner in it). Hang at z 0.17 for both (at 0.09 the forearm jumped 37 mm passing the torso). Pass strict QA; the double's female armpit stretch (x3.02) is signed off like the other overhead work.
- kettlebell-sumo-high-pull: tried once from sumo-deadlift + one bell in both hands, set aside: bar out of reach at the bottom (forearm 9% long), bell 62 mm into the thigh, wrists 59 degrees, elbows not above the hands. Spec saved at /tmp only; needs its own pose work.
- SQL: motion-batch13.sql, not loaded.
- Kettlebells with a GIF still to do: 16.

### 9 Dec, 4:20pm: Alan approved everything up to #180 and asked for the deploy
How the site uses this work (apps/web): a copy of engine.js + body.js in `apps/web/src/lib/exercise-3d/` (byte-for-byte), `apps/web/public/3d/body.json`, a manifest `apps/web/src/lib/exercise-demos.json` (slug -> seconds, rendered, rev), and per exercise and body an MP4 loop + WebP poster in the Supabase bucket `exercise-demos`, rendered by `tools/exercise-3d/render.mjs` from `tools/exercise-3d/gallery.html` (this gallery build) and `exercises.json` (slug, name, period = tempo sum, walk). Spec: docs/exercise-3d-web/exercise-3d-web-spec.md. Before today the site had demos for 139 exercises (rev v2).

Done by Claude, on branch `motion-3d-batches-9-13` (commit 0eb7a851, not pushed: the device shell cannot push):
- engine.js and body.js copied into the web app (body.json unchanged, same md5).
- manifest and tools/exercise-3d/exercises.json now list 180 exercises, all rev v3 (computed the way render.mjs does).
- tools/exercise-3d/gallery.html replaced with the 180-exercise build (gitignored).
- llms-notes says 180.
- Web tests could not run in the device shell (native binaries built for macOS).

Left for Alan, in this order: render v3 on the Mac (the sandbox takes 36 s a clip, over 2 hours for 360), upload out/*.mp4 and *.webp to the bucket, merge the branch to main and push. Then Claude loads the motion data: `motion-deploy-2026-12-09.sql` (11 new + rebuilt #112), or packed per exercise with `node tools/pack_sql.mjs`. The data must go after the new engine is live: the old player draws the one-hand and free-bell exercises wrong.

Batch 14 in progress, not part of the deploy: `wip-batch14-author.mjs.txt` (Arnold press fails: bell 50 to 70 mm into the head at the start; seated press on the floor passes strict QA on both bodies). Their specs are already in qa_specs.json.

### 9 Dec, 6:25pm: deploy complete
- Alan rendered v3 on the Mac (360 clips). His Homebrew ffmpeg has no libwebp, so every poster failed; Claude made the 360 posters from each clip's first frame with the device shell's ffmpeg. `out/exercise-demos.json` came out empty for the same reason and was not used.
- 720 files uploaded to the `exercise-demos` bucket and checked from SQL (`storage.objects`): 180 slugs x 4 files, none tiny, right mime types. The 556 v2 files are still there as a rollback.
- Branch merged to main and pushed (0eb7a851). Live site confirmed serving v3 clips.
- Motion data: Alan ran motion-deploy-2026-12-09.sql in the SQL editor. All 12 md5s match. Prod has 180 exercises with motion, every one with clips.
- Later cleanup, Alan's call: delete the v2 clips; commit tools/motion3d (still untracked); branch motion-3d-batches-9-13 can be deleted.

### 9 Dec evening: muscle highlight smoothing (Alan: highlights look pixelated)
- Cause: each vertex has one muscle id, and the mesh is 21,520 vertices a body, so every highlight edge ran along triangle edges in a staircase. A primary muscle's edge also passed through the secondary colour on the way out (a pale rim).
- body.js (saved copy before: body.pre15.js): at load, each muscle's coverage is smoothed over the surface for 3 passes (welded vertices, so seams don't stop it); every vertex gets its 4 strongest muscles and shares (`musId`, `musW`). Shader: `vCov` (share of lit muscles) draws the edge at about 40%, `vMus / vCov` picks the colour. `window.__musK` before load sets the passes (0 = old look).
- No geometry change: QA and baselines unaffected. Load cost is small (21k vertices x 16 muscles x 3 passes).
- In the gallery only. Not on the site: it needs the web app's body.js replaced and all clips re-rendered (v4).

### 9 Dec evening: muscle map 2 (Alan: add the missing groups, fix lower back and kneecap gaps; reference chart supplied)
- `tools/muscle_patch.py` rewrites `muscle` / `muscleW` in body.json from `body.premus.json` (the builder's output; the MakeHuman sources are not in the sandbox, so build_body.py itself was not changed). After any body rebuild: `cp body.json body.premus.json && python3 tools/muscle_patch.py`.
- New ids: 17 adductors (in the library, 55 exercises; Thigh Adductor used to light nothing), 18 rear delts (also lit by "shoulders"), 19 obliques, 20 hip flexors. Names added to MUSCLE_IDS; `MUSCLE_N` = 21; shader and engine arrays widened from 17.
- Quads and hamstrings now run down to the top of the knee. Lower back is one rounded patch (it had a notch from the upper-back kite's tail and lobes at the pelvis).
- Alan: no shins; rhomboids stay grouped with upper back / lats. Rear delts, obliques and hip flexors are for later: the library does not name them yet (`sub_muscles` has rear-delts on 17 exercises, as `{rear-delts}`).
- Debug: `window.__mus = { adductors: 1, obliques: 0.5 }` before load lights any muscles.
- About 550 of 16,000 vertices changed per body. Geometry untouched; QA unaffected.
- Site: needs body.js, engine.js AND apps/web/public/3d/body.json replaced, and clips re-rendered.

### 9 Dec evening: delt heads from sub_muscles (Alan: yes, read the column)
- engine.js `load`: `muscles.sub` (array). rear-delts -> "shoulders" lights only the rear delt region (18); front-delts / side-delts -> only the front and side of the cap (10, name "front delts"). Both named -> both. Other sub names (chest parts, triceps heads, rotator cuff) are ignored: no regions for them.
- Gallery data: muscles.json has `sub` for the 29 exercises in 3D that tag a delt head (copied from prod `sub_muscles`); exercises.js passes it through.
- Site (for the next deploy, reminder in Alan's Todoist for 10 Dec): `getExerciseMotion` must return `sub` from `sub_muscles` and the viewer must pass it in the muscles object; `StageMuscles` in engine.d.ts gains `sub?: string[]`. The rendered clips pick it up from the gallery build.
- 9 Dec evening: thigh pads not touching on the adductor (Alan). `fitBody` on thighPads only ever backed a pad off; it now also steps a clear pad in 4 mm at a time until it touches, then settles at a 3 mm press (range -6 to +4 cm). Applies to the abductor too. Engine only: no motion data change.
- 9 Dec evening: #74 thigh-abductor and #75 thigh-adductor, awkward wrist (Alan). The side grips were level while the forearm comes down to them at 43 to 54 degrees, so the wrist was bent. Grips now tilt up and forward, square to the forearm (axis [0.72, 0.69, 0]); the stubs that hold them meet each grip at its lower back end (they ran into the middle of the grip, which was the long-standing 17 to 19 mm fingers-in-handle failure). Both exercises now pass strict QA on both bodies for the first time. Motion data changed: motion-hip-machines-2026-12-09.sql, NOT loaded (goes with the next deploy so clips and viewer match).

### 9 Dec night: batch 14, remaining kettlebells (Alan: tackle the remaining KB exercises tonight)
Built, strict QA passing on both bodies, baselines saved, in the gallery as #181 to #188. NOT in prod (`motion-batch14.sql` generated, not loaded; load it only after the web redo, because three of them need tonight's engine).
- New exercises are queued with `addLate` inside the kettlebell block and appended after it, so #1 to #180 keep their numbers.
- #181 kettlebell-seated-press: on the floor, legs straight and wide, one bell, free arm out to the side.
- #182 kettlebell-arnold-press: `free` bell plus `gripRoll` 180 -> 0, so the fist turns and the bell comes round the outside of the forearm (a keyed bell direction can only go over or under the fist: 70 mm into the forearm). Start elbow direction z +0.15 (at -0.1 there was a 7 mm jolt at u0.93).
- #183 double-kettlebell-jerk: split catch as the reference shows, using the approved dumbbell lunge's legs under the rack/press arms (`armsOn`). Allow jerk 26 (front foot shoots forward). Female lockout stretch x3.01 signed off with qa2 --accept, same as the push press, thruster and snatch.
- #184 bottoms-up-clean-from-the-hang-position: keyed bell direction swings forward and up through 180 degrees; hang at x +0.12, z 0.09 (other places put the bell 4 to 7 mm into the thigh in the dip). Palm faces forward at the top (reference has it facing in). Allow jerk 20.
- #185 kettlebell-sumo-high-pull: sumo deadlift stance, `{type:'kettlebell'}` on `bar`, `kb` straight down. Elbow direction stays out-and-back the whole way (swapping sides flipped the arm, 150 to 480 mm jumps). Hands top out at chest height with the elbows at ear height; allow wrist 75 (two hands on one short handle) and jerk 8.5.
- #186 kettlebell-pistol-squat: new equipment option `prop: true` on the kettlebell (placed at key `bell`, not gripped; `kb` is handle-to-bell direction). Held by its body in cupped hands, handle pointing forward and down. Full-squat hip path on the right leg, left leg straight out. Spec checks hip below knee (the thigh "angle from vertical" folds back past level).
- #187 alternating-renegade-row: plank on two bells; new key `lineY` gives the plank rule the supporting hands' height (it read the right hand, which leaves the floor). Neutral grip, `neuRef: 'front'`.
- #188 plyo-kettlebell-pushups: one static bell (`prop`), flat hands, body crosses 0.26 m between halves, hands hop. Allow jerk 8, slide 18.
- Engine additions tonight (saved copy before: engine.pre16.js; all inert unless a key or equipment asks for them): `lineY`; kettlebell `prop`; kettlebell `kbSide` / `kbShift` keys and `noClr` (hand-to-hand pass, used only by the shelved lunge pass-through).
- Regression: 22 kettlebell and related exercises checked against baselines with the new engine. Only kettlebell-swing (jerk, known) and goblet-squat female (hand 10.9 mm into the dumbbell at u0) fail, and both fail the same way on engine.pre16.js.

Not built (8 of the 16 with a GIF):
- Need the torso to bend sideways or twist, which the solver cannot do (torso lives in the side-view plane only; `roll` is read and unused): kettlebell-windmill, advanced-kettlebell-windmill, double-kettlebell-windmill, bent-press, kettlebell-turkish-get-up-squat-style, extended-range-one-arm-kettlebell-floor-press. Same wall will come up for side bends, Russian twists, wood chops.
- lunge-pass-through: shelved in `wip-lunge-pass-through.mjs.txt` (hands do not reach under the front thigh: forearms stretch 65 to 70%, bell jumps 256 mm at the hand-over, mirrored half's foot slides 70 mm).
- kettlebell-figure-8: not started; same hand-over plus reaching round the legs.
- 10 Dec: #181 seated press, free arm (Alan: cocked at a weird angle with the shoulder flared). The hand target was 0.42 m from the shoulder, so the arm bent, and the elbow direction pointed out and back. Now set from the shoulder: straight, out to the side and down at about 45 degrees, a little forward, as the reference. Strict QA passes on both bodies; baseline and motion-batch14.sql regenerated.
- 10 Dec: #182 Arnold press (Alan, with the reference clip). (1) Free arm now held out from the side to balance. (2) Path has a middle position, the bottom of an ordinary press (elbow out to the side, fist beside the head) at 45% of the stroke: the arm lowers to it first and only then swings in to the chin, with the fist turning over during that swing only. It was one arc straight across. 13 keys. (3) Bell angle, below.
- 10 Dec: bell resting on the back of the hand (Alan: it floats; true for every exercise with this grip). Measured: the ball meets the back of the hand at about 116 degrees round from the forearm on the male (118 is 6 mm in, 125 is 14 to 17 mm in), 120 on the female. The rack angle (`free` 94 / 80) is smaller because the bell rests on the shoulder there, and the same angle was being used overhead, where it left a gap. Engine (saved copy before: engine.pre17.js): equipment `freeOver: [male, female]`; `kbTurn` from 1 to 2 carries the bell on from the rack angle to it. Author: OVER = [116, 118] on every `free` bell; jerk and clean and jerk go to 2 on the way overhead, snatches late in the pull (earlier made the handle jump 33 mm). Arnold press uses free [116, 120] throughout. The keyed presses (military press family) already sit at 114 degrees overhead, so they are unchanged. Cleans unchanged (they stop at the rack).
- Changed live exercises, so they must be reloaded with the web redo: one-arm-kettlebell-jerk, one-arm-kettlebell-snatch, double-kettlebell-snatch, one-arm-kettlebell-clean-and-jerk. They are in motion-batch14.sql with the 8 new ones (12 updates). All pass with baselines re-saved; the cleans, military press and double jerk check clean against their old baselines.

### 10 Dec morning: Alan's review of batch 14 (reference clips and GIFs in each case)
- #183 double jerk. Rack is now palms-in with the bells outside the forearms (`free` [116, 120], kbTurn 1, gripRoll 90 -> 0 with the press). Sequence: dip, drive, a real jump (both feet 0.12 m off the floor), legs move to the split in the air (left forward, right back: the lunge's legs mirrored with half the forward travel removed), arms lock as the feet land, recover with a small step, lower. `plant: 'r'` is needed (without it the per-body fit swapped anchor feet in mid-air and the female body jumped 106 mm). No ballPin: it is not blended between keys, so a moving pin stair-steps; the back ankle is raised 16 mm in the split instead. QA's slide check counts any foot within 4 mm of the floor, so both feet stay lifted for the whole of their travel.
- #184 bottoms-up clean, rebuilt as a swing clean: hang, hinge and hike the bell back under the hips (kettlebell swing's hinge, stance 0.3), hip drive, bell swings up to stand upside down over the fist with the elbow tucked and the palm facing in. `free` with kbTurn 0 throughout (the bell stays in line with the forearm, which is bottoms-up once the forearm points up) plus gripRoll 0 -> 90.
- #185 sumo high pull. Legs stand first, then the arms pull; arms lower first, then the squat (pull over p 0 to 0.46, squat over 0.42 to 1). Arms hang dead straight at the bottom and standing (reach 0.555). Knees track over the toes (kneePole z 1.2 -> 0.55, toeOut 32 -> 26): from behind, the thighs had been splayed almost flat to the sides, which is what read as bulging. Hip 12 mm short of locked at the top (dead straight, the knee direction was undefined and the leg jumped 13 mm).
- #186 pistol squat, rebuilt, and a second variant. `kettlebell-pistol-squat` = single rack (one bell, other arm straight out in front); `kettlebell-double-rack-pistol-squat` = a bell on each shoulder. Bells gripped by the handle in the palms-in rack. Depth 0.8 of the full squat (thigh a little below level) so the torso clears the thigh and the glutes keep their shape. Free leg straight (0.985 of full length). New engine key `freeLeg`: a shorter body pulls that foot in along the same line instead of sitting its hips down to reach it (that rule threw the female 240 to 330 mm). The double-rack slug has NO row in the library yet, so it is gallery-only until Alan adds one. It sits at #187, which moves the renegade row to #188 and the plyo push-up to #189.
- #188 renegade row: supporting arms locked straight and stacked over the handles (reach 1.0, was 0.97), elbow direction back toward the feet.
- #189 plyo push-up, rebuilt bottom to bottom: short load, explosive press (cubic, fastest at take-off), flight on a parabola with the hands off and the body crossing over, landing ridden straight down. The body swings about the feet as one line (hip = ankle + leg length along the torso angle). 1.4 s a side. Allow jerk 30, slide 24.
- Engine saved before these: engine.pre17.js. New: `freeOver`, `freeLeg`. Regression: 11 existing exercises (cleans, snatches, jerk, military press, lunges, full squat, push-up, sumo deadlift) check clean against baselines.
- 10 Dec, 10am: #183 jerk again (Alan: floating for a split second before and after the lunge). The jump had a plateau at the top and the recovery lifted both feet and the hips together. Now the jump is a single parabola, 0.4 s in the air, 11 cm, with the legs splitting evenly across it; the recovery is two ordinary steps (front foot back over u 0.5 to 0.6, back foot forward over 0.6 to 0.7), each foot lifted 4 cm on its own while the other stays planted and the hips never rise. Front and back feet are sampled from the lunge separately (dF, dR), hips from their mean. Allow jerk 60 (feet cover 0.45 m each way in the flight).
- 10 Dec, 10am: #186 / #187 pistol squats (Alan: spine looks bent, legs shifted to one side). Removed the 5 cm sideways hip offset (the torso does not follow hip z) and set the feet evenly at z +0.13 / -0.13.
- 10 Dec, 10:05am: #188 renegade row elbows (Alan: bending forward, in front of the shoulder and wrist, which no arm does). Checked with side close-ups at u 0.06 / 0.12 / 0.18. The resting elbow direction [1, 0.2, 0.15] makes the elbow tuck back toward the feet as the arm bends; both earlier values ([-0.3, 0.2, 1], then [-1, 0, 0.15]) sent it forward half way up the row. Lesson for plank-position arms: judge the elbow from a side close-up mid-stroke, not from the end poses, which looked fine with all three.
- 10 Dec, 10:20 to 11am: #189 plyo push-up (Alan: hand was flat on top of the handle; handle should run along the body; the upper body should hop right over the bell from side to side with the feet more or less planted).
  - Grip: the bell is now a gripped kettlebell (`KB2` with the key `kbSide`, first real use of the hand-over option). Whichever hand is on it holds the handle in a fist, neutral grip (`neuRef: 'front'`), handle along the body; the other hand is flat on the floor. `kbShift` keeps the bell standing on the floor while both hands are in the air, and the new equipment option `axisFix: [1, 0, 0]` keeps its handle direction fixed whatever the free hand does.
  - Hop: the body centre moves 0.27 m either side of the bell, so the bell sits outside the chest under each hand in turn (inside the shoulder line the chest came down on it). Depth 0.5.
  - Engine bugs found doing this (all fixed, engine.pre17.js is the copy before): (1) the plank `line` rule rebuilt `k.hip` without its z, so a plank never left the centre line; (2) leg roots were fixed at +-hipZ and ignored the hips' sideways position, so a sideways hip offset slid the torso off the legs (this was the pistol squat's "bent spine"); (3) the `line` rule now accepts per-side ankles and pivots about their midpoint. Hands, by design, are carried sideways with the hip offset, so they are authored relative to the body.
  - Feet: with straight legs and no way to turn the body about the feet, they cannot stay put through a 0.54 m hip crossing (the engine dragged them and they sank). They shuffle half as far as the hips (13 cm each way) on their toes. Lifting them at all un-bends the toes and they dig in 28 to 33 mm, so they stay down. Allow slide 600, floor 19 (trailing toe edge), jerk 70 (the hand opens as it leaves the handle).
  - Regression after the engine fixes: seesaw press (the only other exercise with a sideways hip offset, 12 mm), six push-up variants, plank, renegade row, both pistol squats and the lunge all check clean against baselines.
- 10 Dec, 10:40 to 11:25am: #189 plyo push-up, third pass (Alan: palms twisted outward on the handle; half way across both arms should hang straight down beside the handle; the catching hand landed flat and snapped shut a frame later).
  - Palms: `neuRef: 'front'` turns the palm OUT in a plank, because the body's front faces the floor there. Now `'palmIn'` on the plyo push-up and the renegade row.
  - Mid-hop: hands are authored in world z and come together either side of the handle (7.5 cm each side, 7 cm above it) at the half-way point; a hand in the air is never further below the shoulder than the arm is long; flight height 0.9. Open hands turn palm-in with the fingers down in flight (`flat` blended).
  - Bell: each body's hands are placed under its own shoulders (the male's grip lands 12 cm ahead of the authored spot, the female's 6 cm behind), so a fixed bell position was wrong and the bell jumped 136 mm at take-off. Now the bell stands where it was last held (`restZ: 0` keeps it on the centre line), `kbSide: 'none'` in flight, and the hidden twin bell rides with the shown one. `kbShift` is no longer used by this exercise.
  - Catch: from 72% of the way through the flight the catching hand is the holder with `kbLoose` (takes its grip shape, bell left standing), so it lands already gripping.
- NEW GLOBAL QA CHECK, `palm_out` (limit 0.6 in qa_limits.json; measured in qa_lab.js, reported by qa2.py in strict and normal runs). For a gripping hand, the palm side is where the fingers curl to (fingertip offset from the knuckle, less its part along the hand); its component along the outward side axis is recorded, 1 = palm facing straight out from the body. Validated: the plyo push-up Alan flagged scores 0.69 / 0.71 and fails; fixed it scores -0.98. Across all 189 exercises (both bodies) every other exercise is at 0.30 or below, so 0.6 has a wide margin, and exactly one more was caught:
  - #21 standing-calf-raises (live): left palm faced straight out, 0.95. The pad handles used the same axis for both hands; now mirrored per hand in the engine (`calfPads`). Both palms -0.97. Engine-only fix, no motion data change; it reaches the site with the next engine copy and re-render.
  - It does not see open or flat hands (no curl to read) or a straight arm rotated at the shoulder with the hand flat.
- Full run, all 189, normal mode: 28 exercises have at least one failing check (46 body runs). None are from batch 14. All 46 fail identically on engine.pre16.js (the engine before last night), so none come from the engine changes of 9 and 10 Dec. They are older open items (bell or pad contact, a few jerks) that have no sign-off recorded; list in /tmp at the time, regenerate with a full run.

## 10 Dec 2026: batch 15, dumbbells (#190 to #250)

61 of the 70 dumbbell exercises without a motion are built (index 189 on in exercises.json). SQL in `motion-batch15.sql`, not loaded. Reference GIFs are in `~/code/liftcamp/tmp-dumbbell-gifs` on the Mac.

Not built, and why:
- Body lying on its side, which the solver cannot do: one-arm-incline-lateral-raise, lying-rear-delt-raise, external-rotation, dumbbell-lying-pronation, dumbbell-lying-supination.
- Torso side bend or twist: dumbbell-side-bend, spell-caster.
- Not started: calf-raise-on-a-dumbbell, dumbbell-seated-one-leg-calf-raise.

Open with Alan: #221 dumbbell-incline-shoulder-raise (an incline serratus punch; the rig cannot slide the shoulder blades, so it is faked with a 5 cm arm straighten, and the lockout shows the lat and trap skin fault). Keep or pull.

### Form rules Alan set today (constants near the top of author.mjs)
- Dumbbell presses: elbows 30 to 45 degrees forward of the shoulder line. `PRESS_FWD` 52 (overhead), `PRESS_TUCK` 50 (bench, incline, decline). The band and kettlebell presses that were built on the old dumbbell paths are approved as they are and read the old paths from `LEG[...]`.
- Dumbbell side laterals: arms rise 12 degrees in front of straight out (`LAT_FWD`), elbows slightly bent, and the wrists tip the front of the dumbbell down at the top (`latPour`, gripRoll to -16).
- Inner-biceps curls: upper arms stay down, neutral grip at the bottom turning palms-up and outward at the top. The incline version keeps a constant palms-up grip and elbows pointing at the floor.
- Deep hinges: keep the stance and the knee direction narrow. A wide `kneePole` z splays the thighs and widens the hips.
- Use the standard `bench` for every bench. No one-off pads.
- Upright-row variants stop with the elbows level with the shoulders. Higher, the shoulder and upper-lat skin caves in.

### Things learned
- The elbow key is in the torso's frame: `[x, y, z]` = x down the torso toward the hips, y toward the back, |z| out to the side. On a leaning or lying body work the world direction out first.
- `neuRef: 'key'` + `handAxis` sets the handle direction only. Which way the palm faces came out right with `[-sin, 0, cos]` style vectors (see around-the-worlds); check with a close-up.
- The male mesh is not the author body (his solver skeleton is the female's, scaled). Anything authored against the author's shoulder (a pad under the arm, a bench top under the forehead) misses on him unless it is fitted.
- Strict QA passing says nothing about contact that should be there (arm on pad, hand on thigh, forehead on bench). Look at both bodies for every exercise with a rest or support.

### Engine changes (engine.pre18.js to engine.pre21.js are the copies before each)
- Equipment `restZ` (bell on a fixed line): a non-author body slides sideways so the hand nearer the line lands where it was authored (plyo push-up: the female's fist closed 6 cm beside the handle).
- Key `wristPin`: the hand target is where the wrist stays; `wristExt` then swings the hand and the dumbbell about it (wrist curls). Free dumbbells now take their position in `apply`, after the arm is solved.
- `parts` option `shFit { phi, boxes, rods }`: listed parts move by this body's shoulder minus the author's (preacher pad).
- `bench` options `z`, `flip` (mirrored front to back, for chest-down work), `fit` (follows the shoulder like shFit), `adj { male, female }` (last nudge per body). Builds now carry `bname`.

### QA additions
- `grip_gap`: while a hand grips, the space inside its curled fingers must hold some part of the equipment. Good grips measure 2.5 to 7 mm, rope ends 9.5 to 12, the bad plyo case 10.8. Limit is 999 (not enforced) until rope grips are handled; the sweep of all exercises is half done (`/tmp/gg*.txt` at the time).
- `hand_torso`: hand skin closer to the spine line than the torso's thin half-depth. It found a real fault (live one-arm triceps extension, the female's fingers inside her waist, now fixed) but misses a hand half sunk into the stomach, because the core is thinner than the belly. Limit 999 until the core is made to follow the real front depth.
- Changes to live exercises from today are in `motion-live-updates-2026-12-10.sql` (not loaded): the six dumbbell presses, both lateral raises, preacher-curl (pad fit), dumbbell-one-arm-triceps-extension (hand on hip), plyo-kettlebell-pushups.
- NOT DONE at the end of 10 Dec: regression baselines were saved before the review fixes, so they are stale for the batch 15 exercises and the live ones listed above. Re-save them (`STRICT=1 python3 qa_run.py <slugs> --baseline save`, about 20 at a time; a larger run alongside anything else ran out of memory) before using `--baseline check` on those.
- (later, 10 Dec) Tucked dumbbell presses keep a neutral wrist: `verticalPress(..., turn = true)` sets the handle to the upper arm's direction seen from above (`neuRef: 'key'`). Resting hand on the stomach lies in line with its forearm.
- (10 Dec, second review round) `shrug` on the keys where the elbows are at or above the shoulders fills the divot between trap and delt and smooths the upper traps (#215, #216, Cuban press at 0.04; less at full lockout or the lockout stretch check trips). Worth trying on the other overhead presses. Resting hands: use `flat` with a direction in line with the forearm, and look at both bodies (hand on hip `onHip`, hand under the bench on #227). Preacher pad sits 0.36 down the arm, 0.11 under it. QA has a `wristDev` measure (handle against the forearm): 0 on curls, about 46 degrees on the upright rows from `axisPull` (an earlier approved choice), 10 to 14 on the overhead presses. Not enforced.
- (11 Dec) Concentration curls, standing and the live seated one: `handAxis` was set without `neuRef: 'key'`, so it did nothing and the handle turned about the forearm through the curl. With `neuRef: 'key'` the handle stays on the elbow's hinge line (normal of the swing plane). The sign of the vector decides which way the palm faces; the palm check catches the wrong one. Key `bulk: [lats, rear delts]` scales his lat wing per exercise (#221 uses 0.3).
- (11 Dec) Overhead presses: the block just before the final write in author.mjs (`PRESS_SHRUG`) adds `shrug` to 19 presses (dumbbell, band, kettlebell) from the hand height over the shoulder, up to 0.04, eased to 15% of that at lockout, and moves the hands up by the same amount so the arms keep their authored shape. Left out: leverage-shoulder-press (hands on the machine), the kettlebell jerks, snatches and clean and jerk. `motion-live-updates-2026-12-10.sql` now covers these too.

## 11 Dec, later: Alan's review of #232 to #250

- **Lying on a flat bench (engine, `settleSeat`)**: the body settled on whichever skin touched first, which on the female was the glutes, so her upper back hovered about 2 cm. Upper-back skin is now measured separately and the body comes down until it rests, with the glutes allowed up to 14 mm into the foam (`gluteSink` on the exercise overrides). Applies to all 22 flat-bench lying exercises, live ones included. Strict QA on all 22: only the known skullcrusher finger (older failure) and female lockout stretch.
- **#232 straight-arm pullover**: grip rebuilt. The right hand grips the handle (standard one-dumbbell grip, so the dumbbell sits in the hand on every body), handle square to the arms; the left hand closes over the right hand's fingers. A `prop` dumbbell with two gripping hands does not work: with `prop` the hand target is the wrist and each hand curls round its own invisible handle.
- **#233 decline extension**: neutral grip (`grip: 'neu', neuRef: 'palmIn'`).
- **#235 one-arm pronated lying extension**: own path. Upper arm stays upright, forearm folds across so the dumbbell comes down over the upper chest toward the other shoulder; free hand holds the working upper arm. End point `[-0.3, 0.95, -0.04]` clears the head and the holding forearm on both bodies.
- **#236 supinated**: lowers beside the head on the same side (from the video).
- **#238 / #239 / #240**: resting hand placed from the body's own knee or hip (`handKnee`, flat palm). #239 arm finishes 14° further back.
- **#241 squat to bench**: bench pad height per body (`topAdj`).
- **#244 push-up off a dumbbell**: `pinHands` + `atHands` keep the hands fixed at the centre of the dumbbell's side. Spec allows 10 mm fingertip overlap and an 8 mm forearm step.
- **#245 to #248 seated wrist curls**: forearm placed from this body's knee (`handKnee`), resting hand flat on the knee.
- **#249 / #250 kneeling wrist curls**: standard bench turned crosswise (`turn`, `tx`), `rel: 'surface'` keeps the forearms on the pad, feet flat.
- **Dumbbell clean**: 60-key loop, drive from the squat carries the dumbbells to the shoulders. **Single-leg RDL**: free leg's toe touches at the bottom, slight knee bend.
- Lesson: a render helper given an unknown bone name hangs until timeout. Use `neck`, `torso`, `hand0`/`hand1`, `shoulder1`.

## 11 Dec, 11:30: second pass on Alan's notes

- **#232 pullover, corrected**: Alan wanted the grip from his reference, not a neutral grip on the bar. The dumbbell hangs upright; both palms press up under its top plate, fingers turned in 45° so they cross beyond the bar; left hand 12 mm lower so its fingers lie under the right's. `bellRel` places the dumbbell from the hands on every body. For a `flat` hand the target is the palm centre (not the wrist). The `under` offset was found by eye (-0.012): the palm skin sits about 5 cm above the flat target along the palm normal. Plate radius 0.075 for this exercise so the palms fit under it. Spec allows 16 mm hand overlap with the bar.
- **#235 / #236**: holding hand no longer passes through the biceps. Palm on the front of the working upper arm, fingers cupped round it (`flat` + `cup`).
- **#247 / #248**: resting hand cups the knee (`cup`, `cupF [22,25,15]`, palm tipped 30° forward).
- **#249 / #250**: toes tucked under on the floor (push-up foot: `foot -72`, `ballPin`, ankle 0.15 up), forearm centre 2.5 cm above the pad top so it rests on the pad on both bodies.
- Open: glute shape in deep hip hinges (#239). Not started; see reply to Alan.

## 11 Dec, 11:45: third pass

- **#232**: palms raised to touch the plate's underside (`under` 0.012).
- **#235 / #236**: holding hand set 2.7 cm off the arm's axis line and curled less (`cupF [22,16,8]`); fingertips now about 46 mm from the upper-arm axis, at the skin.
- **#249 / #250, engine `settle: 'knees'`**: the hips move until the lowest thigh/shin skin rests on the floor, per body (feet stay on their own targets). The female's shoulders end lower, so the bench takes `topAdj { female: -0.04 }`, and `rel: 'surface'` hands now follow a bench's `topAdj`.
- **#235 / #236 (11:47)**: holding hand moved a further 2.5 cm off the arm along the palm normal; the triceps bulges into the fingers as it flexes otherwise.
- **11 Dec 11:55**: handoff written, `HANDOFF-2026-12-11.md`. `motion-all-250-2026-12-11.sql` covers all 250 in one file.

## 11 Dec, afternoon: glute shape in deep hip hinges (body.js)

Alan's note on #239: in a deep hinge the glutes went flat and angular, seen from the side and from behind. Cause confirmed: glute and upper-hamstring skin is split between `lumbar` (pelvis) and `uleg0/1`, and plain blending of two frames 130 to 150° apart pulls that skin in toward the hip joint (#239 is at 148° hip flexion on the male, 133° on the female).

- **Half-angle helper per hip (`hip0`, `hip1`)**. Glute and upper-hamstring vertices that share pelvis and thigh weight give an equal share from both (`__ghk`, 0.4 of the smaller weight each) to the helper. Below 80° of hip flexion the helper's matrix is the plain average of pelvis and thigh, so the mesh is identical to before (0.00 mm on standing poses and on normal sitting). From 80° to 110° it turns into the pelvis rotated half the flexion about the hip joint. Sagittal flexion only: a sumo stance's spread and turn stay out of it.
- **Glute fill (morph shapes 8 and 9)**. Glute skin pushed back and slightly down, nothing sideways, fading at the cleft, the fold and about 4 cm above the hip joint. 0 below 60° of flexion, full at 120°. Male 10 mm, female 11 mm.
- Hip flexion is exposed as `mb.hipFlex` (radians, per side). Knobs for sweeps: `__ghk`, `__gg0/__gg1` (helper ramp), `__glk` (fill amount), `__gly`, `__gdn`, `__gtop`, `__glo`, `__gfb0/__gfb1`, `__gy0/__gy1`.
- **Tuning that the first regression run forced**. With the helper starting at 45° it pushed the glute 6 to 8 mm deeper into seat pads (leg extensions, seated hamstring curl over the 36 mm pad limit) and lifted the male 11 mm off the leg press seat. Full-swing rotation and a 0.5 share overstretched sumo deadlift and concentration curl skin (x3.04, x2.93). A male fill of 16 mm and a fill reaching 11 cm above the hip pushed into the leg press side pad. All fixed by the settings above.
- **Regression**: strict QA on all 250 in groups of 18, then every failing exercise re-run on the old body (`body.pre-glute.js`). No new failures and no new kinds of failure: 105 failing runs before and after, all pre-existing. Leg press male seat gap went from 4.7 mm to about 0 mm.
- `qa2.py` takes `INIT='<js>'` to run QA under engine flags (A/B against the old behaviour without a second tree).
- Rows (about 72° flexion) and seated work are unchanged by design. The effect shows on RDLs, good mornings, the bent-over extensions, deep squats and the clean.
- **15:20, Alan: dark patch in the glute cleft** (read as an anus in rear views of hinges). The outline is a dark shell pushed out along the normals; when the cheeks close over the cleft in a hinge, one side's shell showed through the other as a dark diamond. Outline width is now 0 along the cleft (fading back in by 4.5 cm out to each side, `__ocz`), from the top of the shorts down to the crotch. Present before the glute change too, on both bodies. The dark wedge between the thighs below it is the shorts' crotch, left as is.

### 11 Dec, 3:45pm: deploy part 1a (branch motion-3d-250, commit 43b4f1f2, not pushed)
- engine.js, body.js, body.json copied into the web app; md5s match this tree (8b3f7060, ac321214, be57dfd3). tools/exercise-3d/gallery.html is this gallery build (gitignored).
- Sub-muscles wired through: getExerciseMotion selects sub_muscles and returns `sub`; ExerciseDemo passes it; StageMuscles has `sub?: string[]`. Web typecheck clean (tsc --noEmit in apps/web).
- Manifest and tools/exercise-3d/exercises.json: 250 exercises, rev v4, seconds by render.mjs's own formula. Seven 3.6 s exercises go from 2 reps (7.21 s) to 3 reps (10.79 s): 9 / 3.6 is exactly 2.5 in JS and Math.round takes it up. The v4 render produces the same.
- llms-notes: 250 lifts.
- Part 1b pre-check: all 250 slugs have a library row (owner_id is null), including kettlebell-double-rack-pistol-squat. motion-all-250-2026-12-11.sql will not abort.

### 12 Dec, 8:25am: deploy of all 250 complete
- Alan rendered v4 on the Mac (WORKERS=8, 500 clips). Posters failed again (no libwebp); Claude made the 500 posters from each clip's first frame with the device shell's ffmpeg. Files moved to tools/exercise-3d/out/upload-v4/.
- 1,000 files in the exercise-demos bucket, checked from SQL: 250 slugs x 4, smallest clip 97 KB, smallest poster 8 KB, video/mp4 and image/webp, all at the bucket root.
- motion-3d-250 merged to main and pushed (38a3f73f, includes render.mjs WORKERS). Live site serves v4 (checked kettlebell-double-rack-pistol-squat).
- Alan ran motion-all-250-2026-12-11.sql in the SQL editor. 250 library rows have motion; all 250 md5(motion::text) match verify_sql.mjs.
- Left for Alan (1c): delete v2/v3 clips from the bucket, delete branches motion-3d-batches-9-13 and motion-3d-250, commit tools/motion3d, close the Todoist task.

### 14 Dec: branded floor, Rings chosen
- engine.js: optional branded floor (`createStage(el, { floor })` or `stage.setFloor(k)`), off by default so the site is unchanged. Styles `rings`, `tile`, `spot`; the lockup is the logo tile plus the word from liftcamp-wordmark.png (alpha mask embedded, about 8 KB). Six lockups on a 1.36 m ring, tops pointing away from the lifter so the far side reads upright.
- Alan picked Rings (navy disc, two thin ring lines, full-colour tile, gold word). Gallery defaults to Rings; the picker keeps the others.
- For the next render (v5): pass `floor: 'rings'` where the web viewer and render page create the stage, replace tools/exercise-3d/bg.png with bg-rings.png, and set the web demo box background to the Rings gradient (radial-gradient(120% 95% at 50% 0%, #24395a, #0b1424 70%)). Bundle with the next batch of new exercises.
