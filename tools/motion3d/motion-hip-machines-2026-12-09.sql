-- LiftCamp 3D motion demos: loads every finished motion file into exercises.motion.
-- Safe to re-run: it overwrites motion for these slugs only.
alter table public.exercises add column if not exists motion jsonb;

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing
  from unnest(array['thigh-abductor', 'thigh-adductor']) s
  where not exists (select 1 from public.exercises e where e.slug = s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

update public.exercises e set motion = v.motion::jsonb
from (values
  ('thigh-abductor', '{"v":1,"equipment":[{"type":"handles","neu":true,"at":[0.06,0.5,0.29,0.72,0.69,0]},{"type":"parts","seat":true,"boxes":[[0.04,0.415,0,0.42,0.08,0.42,0,"pad"],[-0.238,0.858,0,0.07,0.66,0.38,18,"pad"],[0.98,0.725,-0.17,0.3,1.45,0.03,0,"#c3c8cf"],[0.98,0.725,0.17,0.3,1.45,0.03,0,"#c3c8cf"],[0.98,1.5,0,0.32,0.05,0.37,0,"#c3c8cf"],[0.98,0.02,0,0.36,0.04,0.5,0,"#c3c8cf"],[-0.25,0.02,0,0.12,0.04,0.6,0,"#c3c8cf"]],"rods":[[-0.25,0.04,0,0.83,0.04,0,0.045,"#c3c8cf"],[0.04,0.04,0,0.04,0.37,0,0.05,"#c3c8cf"],[-0.14,0.39,0,-0.288,0.758,0,0.035,"#c3c8cf"],[-0.25,0.04,0,-0.14,0.39,0,0.035,"#c3c8cf"],[-0.001,0.441,0.29,0.06,0.39,0.22,0.02,"#c3c8cf"],[-0.001,0.441,-0.29,0.06,0.39,-0.22,0.02,"#c3c8cf"],[0,0.04,0,0,0.29,0,0.045,"#c3c8cf"],[0,0.29,-0.12,0,0.29,0.12,0.04,"#c3c8cf"]]},{"type":"thighPads","mode":"out","hub":true,"pivot":[0,0.29,0.1],"r":0.075,"stack":{"x":0.98,"z":0,"top":1.41}}],"tempo":[1.3,0.3,1,0.5],"cam":[0.3,0.7,0],"span":1.6,"keys":[{"t":0,"hip":[0,0.56],"torso":-18,"ankle":[0.351,0.27,0.349],"foot":20,"toeOut":38,"kneePole":[0.497,1,0.376],"elbow":[1,0.2,0.3],"thumbC":true},{"t":0.333,"hip":[0,0.56],"torso":-18,"ankle":[0.395,0.27,0.27],"foot":20,"toeOut":26,"kneePole":[0.556,1,0.265],"elbow":[1,0.2,0.3],"thumbC":true},{"t":0.667,"hip":[0,0.56],"torso":-18,"ankle":[0.42,0.27,0.192],"foot":20,"toeOut":15,"kneePole":[0.589,1,0.154],"elbow":[1,0.2,0.3],"thumbC":true},{"t":1,"hip":[0,0.56],"torso":-18,"ankle":[0.43,0.27,0.11],"foot":20,"toeOut":4,"kneePole":[0.6,1,0.04],"elbow":[1,0.2,0.3],"thumbC":true}]}'),
  ('thigh-adductor', '{"v":1,"equipment":[{"type":"handles","neu":true,"at":[0.06,0.5,0.29,0.72,0.69,0]},{"type":"parts","seat":true,"boxes":[[0.04,0.415,0,0.42,0.08,0.42,0,"pad"],[-0.238,0.858,0,0.07,0.66,0.38,18,"pad"],[0.98,0.725,-0.17,0.3,1.45,0.03,0,"#c3c8cf"],[0.98,0.725,0.17,0.3,1.45,0.03,0,"#c3c8cf"],[0.98,1.5,0,0.32,0.05,0.37,0,"#c3c8cf"],[0.98,0.02,0,0.36,0.04,0.5,0,"#c3c8cf"],[-0.25,0.02,0,0.12,0.04,0.6,0,"#c3c8cf"]],"rods":[[-0.25,0.04,0,0.83,0.04,0,0.045,"#c3c8cf"],[0.04,0.04,0,0.04,0.37,0,0.05,"#c3c8cf"],[-0.14,0.39,0,-0.288,0.758,0,0.035,"#c3c8cf"],[-0.25,0.04,0,-0.14,0.39,0,0.035,"#c3c8cf"],[-0.001,0.441,0.29,0.06,0.39,0.22,0.02,"#c3c8cf"],[-0.001,0.441,-0.29,0.06,0.39,-0.22,0.02,"#c3c8cf"],[0,0.04,0,0,0.29,0,0.045,"#c3c8cf"],[0,0.29,-0.12,0,0.29,0.12,0.04,"#c3c8cf"]]},{"type":"thighPads","mode":"in","hub":true,"pivot":[0,0.29,0.1],"r":0.075,"stack":{"x":0.98,"z":0,"top":1.41}}],"tempo":[1.3,0.3,1,0.5],"cam":[0.3,0.7,0],"span":1.6,"keys":[{"t":0,"hip":[0,0.56],"torso":-18,"ankle":[0.423,0.27,0.177],"foot":20,"toeOut":13,"kneePole":[0.593,1,0.134],"elbow":[1,0.2,0.3],"thumbC":true},{"t":0.333,"hip":[0,0.56],"torso":-18,"ankle":[0.408,0.27,0.235],"foot":20,"toeOut":21,"kneePole":[0.574,1,0.215],"elbow":[1,0.2,0.3],"thumbC":true},{"t":0.667,"hip":[0,0.56],"torso":-18,"ankle":[0.382,0.27,0.297],"foot":20,"toeOut":30,"kneePole":[0.539,1,0.303],"elbow":[1,0.2,0.3],"thumbC":true},{"t":1,"hip":[0,0.56],"torso":-18,"ankle":[0.351,0.27,0.349],"foot":20,"toeOut":38,"kneePole":[0.497,1,0.376],"elbow":[1,0.2,0.3],"thumbC":true}]}')
) as v(slug, motion)
where e.slug = v.slug and e.owner_id is null;

select slug, length(motion::text) as motion_bytes from public.exercises where motion is not null order by slug;
