-- LiftCamp 3D motion demos: loads every finished motion file into exercises.motion.
-- Safe to re-run: it overwrites motion for these slugs only.
alter table public.exercises add column if not exists motion jsonb;

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing
  from unnest(array['good-morning']) s
  where not exists (select 1 from public.exercises e where e.slug = s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

update public.exercises e set motion = v.motion::jsonb
from (values
  ('good-morning', '{"v":1,"equipment":[{"type":"barbell","attach":"back","offset":0.06,"width":0.27}],"tempo":[1.8,0.3,1.3,0.5],"cam":[0,0.85,0],"span":1.1,"keys":[{"t":0,"hip":[0.005,0.954],"torso":0,"ankle":[0,0.085,0.17],"toeOut":10,"kneePole":[1,0.1,0.2],"elbow":[1,0.9,0.85],"elbowW":1,"wristExt":0,"head":[0,0]},{"t":0.25,"hip":[-0.141,0.937],"torso":22,"ankle":[0,0.085,0.17],"toeOut":10,"kneePole":[1,0.1,0.2],"elbow":[1,0.9,0.85],"elbowW":1,"wristExt":0,"head":[13.75,0]},{"t":0.5,"hip":[-0.259,0.903],"torso":44,"ankle":[0,0.085,0.17],"toeOut":10,"kneePole":[1,0.1,0.2],"elbow":[1,0.9,0.85],"elbowW":1,"wristExt":0,"head":[27.5,0]},{"t":0.75,"hip":[-0.324,0.874],"torso":64,"ankle":[0,0.085,0.17],"toeOut":10,"kneePole":[1,0.1,0.2],"elbow":[1,0.9,0.85],"elbowW":1,"wristExt":0,"head":[41.25,0]},{"t":1,"hip":[-0.338,0.862],"torso":78,"ankle":[0,0.085,0.17],"toeOut":10,"kneePole":[1,0.1,0.2],"elbow":[1,0.9,0.85],"elbowW":1,"wristExt":0,"head":[55,0]}]}')
) as v(slug, motion)
where e.slug = v.slug and e.owner_id is null;

select slug, length(motion::text) as motion_bytes from public.exercises where motion is not null order by slug;
