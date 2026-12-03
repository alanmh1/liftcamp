-- LiftCamp: Smith Machine Full Body, the routine behind /routines/planet-fitness-workout-plan
-- Run in SUPABASE (SQL editor). Written 3 Dec 2026.
--
-- In the app the routine is called "Smith Machine Full Body" (no Planet Fitness
-- name). The web page at /routines/planet-fitness-workout-plan names PF through
-- docs/routine-guides.json. Hidden from onboarding so existing onboarding
-- matches don't change; it shows in the routine browser like any system routine.
--
-- Safe to run twice: the block skips if the slug already exists, and raises
-- if any exercise slug is missing.

-- Section 0: expect 0 rows before the first run.
select program_slug, count(*) as existing_variations
from public.templates
where program_slug = 'planet-fitness-workout-plan'
group by program_slug;

-- Section 1: two variations, 12 exercises, one transaction.
begin;

do $$
declare
  v_id uuid;
  v_missing text;
  v_blurb constant text := 'Uses the Smith machine, dumbbells, cables and the everyday machines a big budget gym has. Alternate A and B, three days a week.';
begin
  if exists (select 1 from public.templates where program_slug = 'planet-fitness-workout-plan') then
    raise notice 'skipping planet-fitness-workout-plan: already present';
    return;
  end if;

  select string_agg(s, ', ') into v_missing
  from unnest(array[
    'smith-machine-squat', 'dumbbell-bench-press', 'wide-grip-lat-pulldown',
    'seated-hamstring-curl', 'side-lateral-raise', 'ab-crunch-machine',
    'leg-press', 'smith-machine-romanian-deadlift', 'seated-cable-rows',
    'dumbbell-shoulder-press', 'triceps-pushdown', 'dumbbell-bicep-curl'
  ]) as s
  where not exists (
    select 1 from public.exercises e
    where e.slug = s and e.owner_id is null and e.archived_at is null
  );
  if v_missing is not null then
    raise exception 'missing exercise slugs: %', v_missing;
  end if;

  -- Full Body A
  insert into public.templates (name, is_system, user_id, program, program_slug, program_blurb, program_order, position, hide_from_onboarding, cover_image_url, level, days_per_week, equipment)
  values ('Full Body A', true, null, 'Smith Machine Full Body', 'planet-fitness-workout-plan', v_blurb, 41, 1, true, null, 'beginner', 3, 'gym')
  returning id into v_id;

  insert into public.template_exercises (template_id, exercise_id, user_id, position, target_sets, target_reps)
  select v_id, e.id, null, v.pos, v.sets, v.reps
  from (values
    ('smith-machine-squat', 0, 3, '8-10'),
    ('dumbbell-bench-press', 1, 3, '8-10'),
    ('wide-grip-lat-pulldown', 2, 3, '8-10'),
    ('seated-hamstring-curl', 3, 3, '10-12'),
    ('side-lateral-raise', 4, 3, '12-15'),
    ('ab-crunch-machine', 5, 3, '12-15')
  ) as v(slug, pos, sets, reps)
  join public.exercises e on e.slug = v.slug and e.owner_id is null;

  -- Full Body B
  insert into public.templates (name, is_system, user_id, program, program_slug, program_blurb, program_order, position, hide_from_onboarding, cover_image_url, level, days_per_week, equipment)
  values ('Full Body B', true, null, 'Smith Machine Full Body', 'planet-fitness-workout-plan', v_blurb, 41, 2, true, null, 'beginner', 3, 'gym')
  returning id into v_id;

  insert into public.template_exercises (template_id, exercise_id, user_id, position, target_sets, target_reps)
  select v_id, e.id, null, v.pos, v.sets, v.reps
  from (values
    ('leg-press', 0, 3, '8-10'),
    ('smith-machine-romanian-deadlift', 1, 3, '8-10'),
    ('seated-cable-rows', 2, 3, '8-10'),
    ('dumbbell-shoulder-press', 3, 3, '8-10'),
    ('triceps-pushdown', 4, 3, '10-12'),
    ('dumbbell-bicep-curl', 5, 3, '10-12')
  ) as v(slug, pos, sets, reps)
  join public.exercises e on e.slug = v.slug and e.owner_id is null;
end $$;

commit;

-- Section 2: check. Expect 2 rows, 6 exercises each.
select t.name, t.program, t.program_order, t.hide_from_onboarding,
       count(te.id) as exercises,
       string_agg(e.slug || ' ' || te.target_sets || 'x' || te.target_reps, ', ' order by te.position) as plan
from public.templates t
join public.template_exercises te on te.template_id = t.id
join public.exercises e on e.id = te.exercise_id
where t.program_slug = 'planet-fitness-workout-plan'
group by t.id, t.name, t.program, t.program_order, t.hide_from_onboarding, t.position
order by t.position;
