// Deletes old demo clips and posters (default revs v2 and v3) from the exercise-demos bucket through the Storage API.
// Dry run by default: lists what it would delete. Add --delete to delete. Never touches any other rev.
//   node --env-file=apps/web/.env tools/exercise-3d/delete-old-clips.mjs            dry run
//   node --env-file=apps/web/.env tools/exercise-3d/delete-old-clips.mjs --delete   delete
//   REVS=v2 node ...                                                                 only v2
// Needs the project URL (SUPABASE_URL or VITE_SUPABASE_URL) and a secret key (SUPABASE_SECRET_KEY, sb_secret_..., or the
// legacy SUPABASE_SERVICE_ROLE_KEY) in the environment.
const E = process.env, BUCKET = 'exercise-demos';
const url = E.SUPABASE_URL || E.VITE_SUPABASE_URL, key = E.SUPABASE_SECRET_KEY || E.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error(`missing ${!url ? 'the project URL (SUPABASE_URL or VITE_SUPABASE_URL)' : ''}${!url && !key ? ' and ' : ''}${!key ? 'a secret key (SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY)' : ''}`);
  console.error('Copy the secret key from Supabase > Project Settings > API Keys and put it in front of the command: SUPABASE_SECRET_KEY=sb_secret_... node ...');
  process.exit(1);
}
const revs = (process.env.REVS || 'v2,v3').split(',').map((r) => r.trim()).filter((r) => /^v\d+$/.test(r));
if (revs.includes('v4')) { console.error('refusing to delete v4, the live rev'); process.exit(1); }
const re = new RegExp(`-(male|female)-(${revs.join('|')})\\.(mp4|webp)$`);
// New secret keys (sb_secret_...) go in the apikey header only; legacy JWT keys also go in Authorization.
const H = { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
const kind = key.startsWith('sb_secret_') ? 'secret key' : key.startsWith('sb_publishable_') ? 'PUBLISHABLE key (wrong one, needs the secret key)' : key.startsWith('eyJ') ? 'legacy JWT key' : 'unrecognised key';
console.log(`using a ${kind}, ${key.length} characters`);
const names = []; let listed = 0;
for (let offset = 0; ; offset += 1000) {
  const r = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, { method: 'POST', headers: H, body: JSON.stringify({ prefix: '', limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }) });
  if (!r.ok) { console.error('list failed', r.status, await r.text()); process.exit(1); }
  const page = await r.json(); listed += page.length; for (const o of page) if (o.id && re.test(o.name)) names.push(o.name);
  if (page.length < 1000) break;
}
const by = {}; for (const n of names) { const v = n.match(re)[2]; by[v] = (by[v] || 0) + 1; }
console.log(`listed ${listed} objects in ${BUCKET}`);
console.log(`${names.length} files match ${revs.join(', ')}:`, by);
if (!process.argv.includes('--delete')) { console.log('dry run, nothing deleted. Run again with --delete to delete them.'); process.exit(0); }
let done = 0;
for (let i = 0; i < names.length; i += 100) {
  const batch = names.slice(i, i + 100);
  const r = await fetch(`${url}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: H, body: JSON.stringify({ prefixes: batch }) });
  if (!r.ok) { console.error('delete failed', r.status, await r.text()); process.exit(1); }
  done += (await r.json()).length; process.stdout.write(`\rdeleted ${done}/${names.length}`);
}
console.log('\ndone');
