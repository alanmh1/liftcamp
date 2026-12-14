// Compact load script per exercise, for sending motion to Supabase through a tool call instead of the full mksql output.
//   node tools/pack_sql.mjs slug...   ->  /tmp/load/<slug>.sql
// A template key plus only the numbers that change; columns that repeat or mirror another column are sent once; t is rebuilt
// as i/N when it is. Check the result with md5(motion::text) against verify_sql.mjs.
import fs from 'fs';
const ex = JSON.parse(fs.readFileSync('exercises.json')); const E = Array.isArray(ex) ? ex : ex.exercises || Object.values(ex);
const leaves = (o, p = [], out = {}) => { if (o !== null && typeof o === 'object') { for (const [k, v] of Object.entries(o)) leaves(v, [...p, k], out); } else out[p.join(',')] = o; return out; };
fs.mkdirSync('/tmp/load', { recursive: true });
for (const s of process.argv.slice(2)) {
  const m = E.find((e) => e.slug === s).motion, { keys, ...head } = m, N = keys.length - 1;
  const tops = new Set(keys.flatMap((k) => Object.keys(k))), odd = [...tops].filter((f) => !keys.every((k) => f in k));
  const strip = (k) => { const c = { ...k }; for (const f of odd) delete c[f]; return c; };
  const L = keys.map((k) => leaves(strip(k))), paths = Object.keys(L[0]).filter((p) => L.some((l) => JSON.stringify(l[p]) !== JSON.stringify(L[0][p])));
  const col = (p) => L.map((l) => l[p]), base = [], map = [];   // map: [path, base column, sign]  (sign 2 = i/N)
  for (const p of paths) { const c = col(p);
    if (p === 't' && c.every((v, i) => v === Math.round(i / N * 1000) / 1000)) { map.push([p, 0, 2]); continue; }
    let hit = -1, sg = 1; base.forEach((b, i) => { if (hit < 0 && b.every((v, j) => v === c[j])) { hit = i; sg = 1; } else if (hit < 0 && c.every((v) => typeof v === 'number') && b.every((v, j) => v === -c[j])) { hit = i; sg = -1; } });
    if (hit < 0) { base.push(c); hit = base.length - 1; } map.push([p, hit, sg]); }
  for (const f of odd) { base.push(keys.map((k) => (f in k ? k[f] : '~'))); map.push([f, base.length - 1, 1]); }
  const rows = keys.map((_, i) => base.map((b) => b[i]));
  const sql = `do $$ declare h jsonb := '${JSON.stringify(head)}'; t jsonb := '${JSON.stringify(strip(keys[0]))}'; mp jsonb := '${JSON.stringify(map)}'; d jsonb := '${JSON.stringify(rows)}'; ks jsonb := '[]'; k jsonb; r jsonb; v jsonb; e jsonb; i int; n int;
begin n := jsonb_array_length(d) - 1; for i in 0..n loop k := t; r := d->i; for e in select * from jsonb_array_elements(mp) loop
 if (e->>2)::int = 2 then v := to_jsonb(trim_scale(round(i::numeric / n, 3))); else v := r->((e->>1)::int); if (e->>2)::int = -1 then v := to_jsonb(-((v#>>'{}')::numeric)); end if; end if;
 if v = '"~"'::jsonb then k := k #- string_to_array(e->>0, ','); else k := jsonb_set(k, string_to_array(e->>0, ','), v, true); end if; end loop; ks := ks || jsonb_build_array(k); end loop;
update public.exercises set motion = h || jsonb_build_object('keys', ks) where slug = '${s}' and owner_id is null; end $$;`;
  fs.writeFileSync(`/tmp/load/${s}.sql`, sql); console.log(s, sql.length, 'cols', base.length, 'of', paths.length + odd.length);
}
