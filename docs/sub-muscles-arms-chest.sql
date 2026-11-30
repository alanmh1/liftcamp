-- LiftCamp sub-muscle tagging, batch 2: chest, biceps, triceps
-- Run in the Supabase SQL editor (liftcamp-prod) after batch 1. Safe to re-run.
-- Same rule as batch 1: tag only clear emphasis, max 2 tags, most emphasized first.
--
-- Chest:   incline = upper, flat = mid, decline / dips / hands-elevated push-ups /
--          high-to-low cables = lower. Feet-elevated push-ups = upper.
-- Biceps:  arm behind the body (incline, drag, bayesian) or close grip = long head.
--          Arm in front of the body (preacher, spider, concentration, prone incline)
--          or wide grip / palms-out = short head. Neutral or pronated grip = brachialis.
--          Plain standing curls stay untagged (both heads about equally).
-- Triceps: arm overhead or lying extensions = long head. Pushdowns, kickbacks,
--          close-grip presses, dips = lateral head. Reverse-grip work hits the medial
--          head, which isn't in the taxonomy, so it stays untagged.

update public.exercises e
set sub_muscles = t.tags
from (values
  -- CHEST: upper
  ('incline-barbell-bench-press',               array['upper-chest']),
  ('incline-cable-chest-press',                 array['upper-chest']),
  ('incline-dumbbell-press',                    array['upper-chest']),
  ('hammer-grip-incline-db-bench-press',        array['upper-chest']),
  ('incline-dumbbell-bench-with-palms-facing-in', array['upper-chest']),
  ('leverage-incline-chest-press',              array['upper-chest']),
  ('smith-machine-incline-bench-press',         array['upper-chest']),
  ('incline-dumbbell-flyes',                    array['upper-chest']),
  ('incline-dumbbell-flyes-with-a-twist',       array['upper-chest']),
  ('incline-cable-flye',                        array['upper-chest']),
  ('low-cable-crossover',                       array['upper-chest']),
  ('barbell-guillotine-bench-press',            array['upper-chest']),
  ('neck-press',                                array['upper-chest']),
  ('decline-push-up',                           array['upper-chest']),
  ('push-ups-with-feet-elevated',               array['upper-chest']),
  ('push-ups-with-feet-on-an-exercise-ball',    array['upper-chest']),

  -- CHEST: mid (flat presses, flat flyes, standard push-ups)
  ('barbell-bench-press',                       array['mid-chest']),
  ('bench-press-with-bands',                    array['mid-chest']),
  ('cable-chest-press',                         array['mid-chest']),
  ('chain-press',                               array['mid-chest']),
  ('dumbbell-bench-press',                      array['mid-chest']),
  ('dumbbell-bench-press-with-neutral-grip',    array['mid-chest']),
  ('leverage-chest-press',                      array['mid-chest']),
  ('machine-bench-press',                       array['mid-chest']),
  ('one-arm-dumbbell-bench-press',              array['mid-chest']),
  ('smith-machine-bench-press',                 array['mid-chest']),
  ('standing-cable-chest-press',                array['mid-chest']),
  ('wide-grip-barbell-bench-press',             array['mid-chest']),
  ('alternating-floor-press',                   array['mid-chest']),
  ('extended-range-one-arm-kettlebell-floor-press', array['mid-chest']),
  ('leg-over-floor-press',                      array['mid-chest']),
  ('one-arm-kettlebell-floor-press',            array['mid-chest']),
  ('butterfly',                                 array['mid-chest']),
  ('dumbbell-flyes',                            array['mid-chest']),
  ('flat-bench-cable-flyes',                    array['mid-chest']),
  ('one-arm-flat-bench-dumbbell-flye',          array['mid-chest']),
  ('cross-over-with-bands',                     array['mid-chest']),
  ('svend-press',                               array['mid-chest']),
  ('isometric-chest-squeezes',                  array['mid-chest']),
  ('pushups',                                   array['mid-chest']),
  ('push-up-wide',                              array['mid-chest']),
  ('knee-push-up',                              array['mid-chest']),
  ('clock-push-up',                             array['mid-chest']),
  ('pushups-close-and-wide-hand-positions',     array['mid-chest']),
  ('single-arm-push-up',                        array['mid-chest']),
  ('suspended-push-up',                         array['mid-chest']),

  -- CHEST: lower
  ('decline-barbell-bench-press',               array['lower-chest']),
  ('decline-dumbbell-bench-press',              array['lower-chest']),
  ('decline-smith-press',                       array['lower-chest']),
  ('smith-machine-decline-press',               array['lower-chest']),
  ('leverage-decline-chest-press',              array['lower-chest']),
  ('wide-grip-decline-barbell-bench-press',     array['lower-chest']),
  ('decline-dumbbell-flyes',                    array['lower-chest']),
  ('dips-chest-version',                        array['lower-chest']),
  ('cable-crossover',                           array['lower-chest']),
  ('single-arm-cable-crossover',                array['lower-chest']),
  ('cable-iron-cross',                          array['lower-chest']),
  ('incline-push-up',                           array['lower-chest']),
  ('incline-push-up-medium',                    array['lower-chest']),
  ('incline-push-up-wide',                      array['lower-chest']),

  -- BICEPS: long head
  ('alternate-incline-dumbbell-curl',           array['biceps-long-head']),
  ('incline-dumbbell-curl',                     array['biceps-long-head']),
  ('flexor-incline-dumbbell-curls',             array['biceps-long-head']),
  ('lying-supine-dumbbell-curl',                array['biceps-long-head']),
  ('bayesian-cable-curl',                       array['biceps-long-head']),
  ('drag-curl',                                 array['biceps-long-head']),
  ('close-grip-ez-bar-curl',                    array['biceps-long-head']),
  ('close-grip-ez-bar-curl-with-band',          array['biceps-long-head']),
  ('close-grip-standing-barbell-curl',          array['biceps-long-head']),

  -- BICEPS: short head
  ('preacher-curl',                             array['biceps-short-head']),
  ('cable-preacher-curl',                       array['biceps-short-head']),
  ('machine-preacher-curls',                    array['biceps-short-head']),
  ('one-arm-dumbbell-preacher-curl',            array['biceps-short-head']),
  ('two-arm-dumbbell-preacher-curl',            array['biceps-short-head']),
  ('machine-bicep-curl',                        array['biceps-short-head']),
  ('spider-curl',                               array['biceps-short-head']),
  ('dumbbell-prone-incline-curl',               array['biceps-short-head']),
  ('barbell-curls-lying-against-an-incline',    array['biceps-short-head']),
  ('lying-high-bench-barbell-curl',             array['biceps-short-head']),
  ('standing-one-arm-dumbbell-curl-over-incline-bench', array['biceps-short-head']),
  ('concentration-curls',                       array['biceps-short-head']),
  ('standing-concentration-curl',               array['biceps-short-head']),
  ('seated-close-grip-concentration-barbell-curl', array['biceps-short-head']),
  ('wide-grip-standing-barbell-curl',           array['biceps-short-head']),
  ('seated-dumbbell-inner-biceps-curl',         array['biceps-short-head']),
  ('standing-inner-biceps-curl',                array['biceps-short-head']),
  ('high-cable-curls',                          array['biceps-short-head']),
  ('overhead-cable-curl',                       array['biceps-short-head']),
  ('lying-close-grip-bar-curl-on-high-pulley',  array['biceps-short-head']),

  -- BICEPS: brachialis (hammer and reverse grips)
  ('hammer-curls',                              array['brachialis']),
  ('alternate-hammer-curl',                     array['brachialis']),
  ('cable-hammer-curls-rope-attachment',        array['brachialis']),
  ('cross-body-hammer-curl',                    array['brachialis']),
  ('incline-hammer-curls',                      array['brachialis']),
  ('preacher-hammer-dumbbell-curl',             array['brachialis']),
  ('reverse-barbell-curl',                      array['brachialis']),
  ('reverse-barbell-preacher-curls',            array['brachialis']),
  ('reverse-cable-curl',                        array['brachialis']),
  ('reverse-plate-curls',                       array['brachialis']),
  ('standing-dumbbell-reverse-curl',            array['brachialis']),
  ('zottman-curl',                              array['brachialis']),
  ('zottman-preacher-curl',                     array['brachialis','biceps-short-head']),

  -- TRICEPS: long head (overhead and lying extensions)
  ('cable-rope-overhead-triceps-extension',     array['triceps-long-head']),
  ('triceps-overhead-extension-with-rope',      array['triceps-long-head']),
  ('kneeling-cable-triceps-extension',          array['triceps-long-head']),
  ('low-cable-triceps-extension',               array['triceps-long-head']),
  ('standing-low-pulley-one-arm-triceps-extension', array['triceps-long-head']),
  ('standing-dumbbell-triceps-extension',       array['triceps-long-head']),
  ('standing-one-arm-dumbbell-triceps-extension', array['triceps-long-head']),
  ('dumbbell-one-arm-triceps-extension',        array['triceps-long-head']),
  ('seated-triceps-press',                      array['triceps-long-head']),
  ('standing-overhead-barbell-triceps-extension', array['triceps-long-head']),
  ('standing-towel-triceps-extension',          array['triceps-long-head']),
  ('speed-band-overhead-triceps',               array['triceps-long-head']),
  ('sled-overhead-triceps-extension',           array['triceps-long-head']),
  ('cable-incline-triceps-extension',           array['triceps-long-head']),
  ('incline-barbell-triceps-extension',         array['triceps-long-head']),
  ('ez-bar-skullcrusher',                       array['triceps-long-head']),
  ('lying-triceps-press',                       array['triceps-long-head']),
  ('band-skull-crusher',                        array['triceps-long-head']),
  ('cable-lying-triceps-extension',             array['triceps-long-head']),
  ('chain-handle-extension',                    array['triceps-long-head']),
  ('decline-dumbbell-triceps-extension',        array['triceps-long-head']),
  ('decline-ez-bar-triceps-extension',          array['triceps-long-head']),
  ('lying-dumbbell-tricep-extension',           array['triceps-long-head']),
  ('dumbbell-tricep-extension-pronated-grip',   array['triceps-long-head']),
  ('one-arm-pronated-dumbbell-triceps-extension', array['triceps-long-head']),
  ('one-arm-supinated-dumbbell-triceps-extension', array['triceps-long-head']),
  ('lying-close-grip-barbell-triceps-extension-behind-the-head', array['triceps-long-head']),
  ('lying-close-grip-barbell-triceps-press-to-chin', array['triceps-long-head']),
  ('body-tricep-press',                         array['triceps-long-head']),

  -- TRICEPS: lateral head (pushdowns, kickbacks, close-grip presses, dips)
  ('triceps-pushdown',                          array['triceps-lateral-head']),
  ('triceps-pushdown-rope-attachment',          array['triceps-lateral-head']),
  ('triceps-pushdown-v-bar-attachment',         array['triceps-lateral-head']),
  ('single-arm-cable-triceps-pushdown',         array['triceps-lateral-head']),
  ('tricep-dumbbell-kickback',                  array['triceps-lateral-head']),
  ('seated-bent-over-one-arm-dumbbell-triceps-extension', array['triceps-lateral-head']),
  ('seated-bent-over-two-arm-dumbbell-triceps-extension', array['triceps-lateral-head']),
  ('standing-bent-over-one-arm-dumbbell-triceps-extension', array['triceps-lateral-head']),
  ('standing-bent-over-two-arm-dumbbell-triceps-extension', array['triceps-lateral-head']),
  ('close-grip-barbell-bench-press',            array['triceps-lateral-head']),
  ('close-grip-dumbbell-press',                 array['triceps-lateral-head']),
  ('close-grip-ez-bar-press',                   array['triceps-lateral-head']),
  ('close-grip-smith-machine-bench-press',      array['triceps-lateral-head']),
  ('smith-machine-close-grip-bench-press',      array['triceps-lateral-head']),
  ('jm-press',                                  array['triceps-lateral-head']),
  ('tate-press',                                array['triceps-lateral-head']),
  ('dumbbell-floor-press',                      array['triceps-lateral-head']),
  ('floor-press',                               array['triceps-lateral-head']),
  ('floor-press-with-chains',                   array['triceps-lateral-head']),
  ('one-arm-floor-press',                       array['triceps-lateral-head']),
  ('incline-push-up-close-grip',                array['triceps-lateral-head']),
  ('close-grip-push-up-off-of-a-dumbbell',      array['triceps-lateral-head']),
  ('push-ups-close-triceps-position',           array['triceps-lateral-head']),
  ('dips-triceps-version',                      array['triceps-lateral-head']),
  ('parallel-bar-dip',                          array['triceps-lateral-head']),
  ('ring-dips',                                 array['triceps-lateral-head']),
  ('bench-dips',                                array['triceps-lateral-head']),
  ('weighted-bench-dip',                        array['triceps-lateral-head']),
  ('dip-machine',                               array['triceps-lateral-head']),
  ('assisted-dip-machine',                      array['triceps-lateral-head'])
) as t(slug, tags)
where e.slug = t.slug
  and e.owner_id is null;

-- Check: the editor shows the last result, a per-muscle tagged/untagged count.
select primary_muscle,
       count(*) filter (where cardinality(sub_muscles) > 0) as tagged,
       count(*) filter (where cardinality(sub_muscles) = 0) as untagged
from public.exercises
where owner_id is null and archived_at is null
  and primary_muscle in ('chest','biceps','triceps','shoulders')
group by 1 order by 1;
