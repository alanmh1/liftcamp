# Guardrail findings on the 75 approved exercises (1 Dec 2026)

First run of qa2.py over everything already in prod. These were all approved by eye, so they're subtle, but they're real. They're signed off in qa_allow.json so they don't block work. Fix them, then re-run `--accept`.

## Likely visible (fix first)

1. **Forearms stretched reaching for machine handles (female):** leg extension +29%, hip abductor/adductor +13%; male leg extension +15%. Hands are pinned to handle positions authored for the male body.
2. **Shins stretched on kneeling/hooked legs (female):** one-arm DB row kneeling shin +27%, back extension +22%, split squat back shin up to +23%.
3. **Machine arms changing length:** butterfly arm drops grow 10-13 cm through the rep; standing calf raise posts 6.5 cm; leverage shoulder press arm 7 cm (male only); seated machine row 1-3 cm; hip abductor/adductor struts 1.5-2 cm.
4. **Knee pop:** split squat back knee jumps 15-28 mm in one frame near the top; walking lunge 16 mm.
5. **Feet through the floor:** inverted row heels 4-5 cm (toe region also crumples), pushup family toes 3-5 cm, lunges and single-leg bridge about 2 cm.

## Smaller

6. Dumbbells sink 2-2.5 cm into the thighs at the bottom of curls, hammer curls, DB RDLs, bent-over rows (mostly female).
7. Elbow flicker: about 1 cm back-and-forth in all triceps pushdowns and close-grip pushups.
8. Feet sink 2-4 cm into machine frames: leg extension and seated ham curl base, machine row foot bar, ab crunch foot bar.
9. Pads: ab crunch upper arms about 5 cm into the shoulder pads; barbell hip thrust thighs 4 cm into the bar pad; seated cable row calves 4 cm into the seat.
10. Rear lunge: the stepping foot drags along the floor for the whole step.

## Engine-level

11. **Upper arm squashed 11-13% on every overhead and hanging movement** (presses, pull-ups, chin-ups, straight-arm pulldowns, rope overhead extension). The mesh shoulder lifts with the girdle but the solver's elbow doesn't move with it, so the upper arm gets shorter. This is the most likely root of the recurring shoulder/lat look on overhead work. Fix in body.js once, then re-baseline.
