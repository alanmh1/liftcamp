-- LiftCamp 3D motion demos: phase 1
-- Adds exercises.motion (jsonb) and loads the first motion files. Safe to re-run.
alter table public.exercises add column if not exists motion jsonb;

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing
  from unnest(array['barbell-squat', 'leg-press', 'dumbbell-bench-press']) s
  where not exists (select 1 from public.exercises e where e.slug = s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

update public.exercises set motion = '{"v":1,"equipment":[{"type":"barbell","attach":"back","offset":0.06,"width":0.33}],"tempo":[1.6,0.3,1.2,0.6],"cam":[0,0.78,0],"span":0.95,"keys":[{"t":0,"hip":[0.014,0.963],"torso":9.8,"ankle":[0,0.085,0.15],"kneePole":[1,0.1,0.15]},{"t":0.25,"hip":[-0.142,0.91],"torso":30.6,"ankle":[0,0.085,0.15],"kneePole":[1,0.1,0.275]},{"t":0.5,"hip":[-0.263,0.786],"torso":49,"ankle":[0,0.085,0.15],"kneePole":[1,0.1,0.4]},{"t":0.75,"hip":[-0.321,0.61],"torso":60,"ankle":[0,0.085,0.15],"kneePole":[1,0.1,0.525]},{"t":1,"hip":[-0.303,0.413],"torso":56.4,"ankle":[0,0.085,0.15],"kneePole":[1,0.1,0.65]}]}'::jsonb
where slug = 'barbell-squat' and owner_id is null;

update public.exercises set motion = '{"v":1,"equipment":[{"type":"legPress45"}],"tempo":[2,0.3,1.3,0.6],"cam":[0.25,0.65,0],"span":1.25,"keys":[{"t":0,"hip":[0,0.55],"torso":-45,"ankle":[0.66,1.069,0.16],"foot":135,"kneePole":[-0.25,1,0.35],"elbow":[1,0.2,0.8]},{"t":1,"hip":[0,0.55],"torso":-45,"ankle":[0.395,0.804,0.16],"foot":135,"kneePole":[-0.25,1,0.35],"elbow":[1,0.2,0.8]}]}'::jsonb
where slug = 'leg-press' and owner_id is null;

update public.exercises set motion = '{"v":1,"equipment":[{"type":"bench","x":-0.2,"top":0.44},{"type":"dumbbells"}],"tempo":[1.8,0.3,1.1,0.5],"cam":[-0.1,0.65,0],"span":1.1,"keys":[{"t":0,"hip":[0.15,0.545],"torso":-90,"ankle":[0.55,0.085,0.27],"kneePole":[0.6,1,0.4],"hand":[-0.2,1.12,0.17],"elbow":[0.9,1,1],"handAxis":[0.45,0,1]},{"t":1,"hip":[0.15,0.545],"torso":-90,"ankle":[0.55,0.085,0.27],"kneePole":[0.6,1,0.4],"hand":[-0.155,0.72,0.305],"elbow":[0.9,1,1],"handAxis":[0.45,0,1]}]}'::jsonb
where slug = 'dumbbell-bench-press' and owner_id is null;

select slug, length(motion::text) as motion_bytes from public.exercises where motion is not null order by slug;
