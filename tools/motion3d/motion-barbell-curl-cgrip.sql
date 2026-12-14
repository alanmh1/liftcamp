-- LiftCamp 3D motion demos: loads every finished motion file into exercises.motion.
-- Safe to re-run: it overwrites motion for these slugs only.
alter table public.exercises add column if not exists motion jsonb;

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing
  from unnest(array['barbell-curl']) s
  where not exists (select 1 from public.exercises e where e.slug = s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

update public.exercises e set motion = v.motion::jsonb
from (values
  ('barbell-curl', '{"v":1,"equipment":[{"type":"barbell","width":0.22}],"tempo":[1.5,0.2,1,0.4],"cam":[0,1,0],"span":0.95,"keys":[{"t":0,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.31,1.373],"grip":"sup","thumbC":true},{"t":0.2,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.395,1.267],"grip":"sup","thumbC":true},{"t":0.4,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.417,1.118],"grip":"sup","thumbC":true},{"t":0.6,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.393,0.961],"grip":"sup","thumbC":true},{"t":0.8,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.3,0.832],"grip":"sup","thumbC":true},{"t":1,"hip":[0,0.939],"torso":3,"ankle":[0,0.085,0.17],"toeOut":12,"elbow":[1,0.35,0.1],"bar":[0.157,0.761],"grip":"sup","thumbC":true}]}')
) as v(slug, motion)
where e.slug = v.slug and e.owner_id is null;

select slug, length(motion::text) as motion_bytes from public.exercises where motion is not null order by slug;
