import { readFileSync } from 'node:fs';
// usage: node mksql.mjs [first last]  -> only exercises first..last (1-based, gallery order); default all
const ALL = JSON.parse(readFileSync('exercises.json', 'utf8'));
const [a, b] = process.argv.slice(2).map(Number);
const ONLY = process.env.SLUGS ? process.env.SLUGS.split(',') : null;
const EX = ONLY ? ALL.filter((e) => ONLY.includes(e.slug)) : a ? ALL.slice(a - 1, b || ALL.length) : ALL;
const q = (s) => "'" + s.replace(/'/g, "''") + "'";
let sql = `-- LiftCamp 3D motion demos: loads every finished motion file into exercises.motion.
-- Safe to re-run: it overwrites motion for these slugs only.
alter table public.exercises add column if not exists motion jsonb;

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing
  from unnest(array[${EX.map((e) => q(e.slug)).join(', ')}]) s
  where not exists (select 1 from public.exercises e where e.slug = s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

update public.exercises e set motion = v.motion::jsonb
from (values
${EX.map((e) => `  (${q(e.slug)}, ${q(JSON.stringify(e.motion))})`).join(',\n')}
) as v(slug, motion)
where e.slug = v.slug and e.owner_id is null;

select slug, length(motion::text) as motion_bytes from public.exercises where motion is not null order by slug;
`;
process.stdout.write(sql);
