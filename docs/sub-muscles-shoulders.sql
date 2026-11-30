-- LiftCamp sub-muscle tagging, batch 1: schema + shoulders
-- Run in the Supabase SQL editor (liftcamp-prod). Safe to re-run.
--
-- Taxonomy v1 (slug -> parent muscle). Labels live in packages/shared.
--   chest:     upper-chest, mid-chest, lower-chest
--   shoulders: front-delts, side-delts, rear-delts, rotator-cuff
--   biceps:    biceps-long-head, biceps-short-head, brachialis
--   triceps:   triceps-long-head, triceps-lateral-head
--
-- Tagging rule: tag a sub-muscle only where the exercise clearly emphasizes it.
-- Max 2 tags, most emphasized first. Whole-body lifts (jerks, snatches, cleans,
-- get-ups, throws), stretches, mobility drills and serratus/trap work stay untagged.

alter table public.exercises
  add column if not exists sub_muscles text[] not null default '{}';

alter table public.exercises drop constraint if exists exercises_sub_muscles_valid;
alter table public.exercises add constraint exercises_sub_muscles_valid check (
  sub_muscles <@ array[
    'upper-chest','mid-chest','lower-chest',
    'front-delts','side-delts','rear-delts','rotator-cuff',
    'biceps-long-head','biceps-short-head','brachialis',
    'triceps-long-head','triceps-lateral-head'
  ]::text[]
);

create index if not exists exercises_sub_muscles_gin
  on public.exercises using gin (sub_muscles);

-- Shoulders: 90 of 132 system exercises tagged, 42 left at "shoulders" only.
update public.exercises e
set sub_muscles = t.tags
from (values
  -- Front delts: overhead presses
  ('alternating-cable-shoulder-press',        array['front-delts']),
  ('alternating-kettlebell-press',            array['front-delts']),
  ('barbell-shoulder-press',                  array['front-delts']),
  ('cable-shoulder-press',                    array['front-delts']),
  ('dumbbell-one-arm-shoulder-press',         array['front-delts']),
  ('dumbbell-shoulder-press',                 array['front-delts']),
  ('double-kettlebell-push-press',            array['front-delts']),
  ('handstand-push-ups',                      array['front-delts']),
  ('kettlebell-seated-press',                 array['front-delts']),
  ('kettlebell-seesaw-press',                 array['front-delts']),
  ('leverage-shoulder-press',                 array['front-delts']),
  ('machine-shoulder-military-press',         array['front-delts']),
  ('one-arm-kettlebell-military-press-to-the-side', array['front-delts']),
  ('one-arm-kettlebell-para-press',           array['front-delts']),
  ('one-arm-kettlebell-push-press',           array['front-delts']),
  ('pike-push-up',                            array['front-delts']),
  ('push-press',                              array['front-delts']),
  ('seated-barbell-military-press',           array['front-delts']),
  ('seated-cable-shoulder-press',             array['front-delts']),
  ('seated-dumbbell-press',                   array['front-delts']),
  ('see-saw-press-alternating-side-press',    array['front-delts']),
  ('shoulder-press-with-bands',               array['front-delts']),
  ('smith-machine-overhead-shoulder-press',   array['front-delts']),
  ('smith-machine-shoulder-press',            array['front-delts']),
  ('standing-alternating-dumbbell-press',     array['front-delts']),
  ('standing-dumbbell-press',                 array['front-delts']),
  ('standing-military-press',                 array['front-delts']),
  ('standing-palm-in-one-arm-dumbbell-press', array['front-delts']),
  ('standing-palms-in-dumbbell-press',        array['front-delts']),
  ('two-arm-kettlebell-military-press',       array['front-delts']),
  ('landmine-press',                          array['front-delts','upper-chest']),

  -- Front delts + side delts: rotating or behind-the-neck presses
  ('arnold-dumbbell-press',                   array['front-delts','side-delts']),
  ('kettlebell-arnold-press',                 array['front-delts','side-delts']),
  ('bradford-rocky-presses',                  array['front-delts','side-delts']),
  ('standing-bradford-press',                 array['front-delts','side-delts']),
  ('standing-barbell-press-behind-neck',      array['front-delts','side-delts']),
  ('push-press-behind-the-neck',              array['front-delts','side-delts']),

  -- Front delts: front raises
  ('car-drivers',                             array['front-delts']),
  ('front-cable-raise',                       array['front-delts']),
  ('front-dumbbell-raise',                    array['front-delts']),
  ('front-incline-dumbbell-raise',            array['front-delts']),
  ('front-plate-raise',                       array['front-delts']),
  ('front-two-dumbbell-raise',                array['front-delts']),
  ('single-dumbbell-raise',                   array['front-delts']),
  ('standing-dumbbell-straight-arm-front-delt-raise-above-head', array['front-delts']),
  ('standing-front-barbell-raise-over-head',  array['front-delts']),
  ('straight-raises-on-incline-bench',        array['front-delts']),

  -- Mixed raises
  ('alternating-deltoid-raise',               array['front-delts','side-delts']),
  ('side-laterals-to-front-raise',            array['side-delts','front-delts']),
  ('dumbbell-scaption',                       array['side-delts','front-delts']),

  -- Side delts: lateral raises and upright rows
  ('cable-seated-lateral-raise',              array['side-delts']),
  ('crucifix',                                array['side-delts']),
  ('dumbbell-raise',                          array['side-delts']),
  ('iron-cross',                              array['side-delts']),
  ('lateral-raise-with-bands',                array['side-delts']),
  ('machine-lateral-raise',                   array['side-delts']),
  ('one-arm-incline-lateral-raise',           array['side-delts']),
  ('one-arm-side-laterals',                   array['side-delts']),
  ('power-partials',                          array['side-delts']),
  ('seated-side-lateral-raise',               array['side-delts']),
  ('side-lateral-raise',                      array['side-delts']),
  ('standing-low-pulley-deltoid-raise',       array['side-delts']),
  ('upright-barbell-row',                     array['side-delts']),
  ('dumbbell-one-arm-upright-row',            array['side-delts']),
  ('smith-machine-one-arm-upright-row',       array['side-delts']),

  -- Rear delts: reverse flyes, rear raises, rear-delt rows
  ('back-flyes-with-bands',                   array['rear-delts']),
  ('band-pull-apart',                         array['rear-delts']),
  ('barbell-rear-delt-row',                   array['rear-delts']),
  ('bent-over-dumbbell-rear-delt-raise-with-head-on-bench', array['rear-delts']),
  ('bent-over-low-pulley-side-lateral',       array['rear-delts']),
  ('cable-rear-delt-fly',                     array['rear-delts']),
  ('cable-rope-rear-delt-rows',               array['rear-delts']),
  ('dumbbell-lying-one-arm-rear-lateral-raise', array['rear-delts']),
  ('dumbbell-lying-rear-lateral-raise',       array['rear-delts']),
  ('low-pulley-row-to-neck',                  array['rear-delts']),
  ('lying-one-arm-lateral-raise',             array['rear-delts']),
  ('lying-rear-delt-raise',                   array['rear-delts']),
  ('reverse-flyes',                           array['rear-delts']),
  ('reverse-machine-flyes',                   array['rear-delts']),
  ('seated-bent-over-rear-delt-raise',        array['rear-delts']),
  ('single-arm-cable-rear-delt-fly',          array['rear-delts']),
  ('sled-reverse-flye',                       array['rear-delts']),
  ('face-pull',                               array['rear-delts','rotator-cuff']),
  ('reverse-flyes-with-external-rotation',    array['rear-delts','rotator-cuff']),

  -- Rotator cuff
  ('cable-internal-rotation',                 array['rotator-cuff']),
  ('external-rotation',                       array['rotator-cuff']),
  ('external-rotation-with-band',             array['rotator-cuff']),
  ('external-rotation-with-cable',            array['rotator-cuff']),
  ('internal-rotation-with-band',             array['rotator-cuff']),
  ('cuban-press',                             array['rotator-cuff','side-delts'])
) as t(slug, tags)
where e.slug = t.slug
  and e.owner_id is null;

-- Check: expect 90 rows tagged, then the untagged list to eyeball.
select count(*) as tagged
from public.exercises
where owner_id is null and archived_at is null
  and primary_muscle = 'shoulders' and cardinality(sub_muscles) > 0;

select slug
from public.exercises
where owner_id is null and archived_at is null
  and primary_muscle = 'shoulders' and cardinality(sub_muscles) = 0
order by slug;
