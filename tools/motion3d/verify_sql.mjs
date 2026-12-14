// usage: node verify_sql.mjs file.sql  -> slug, bytes, md5 in the same form Postgres prints for md5(motion::text). Compare against prod to confirm a load.
import fs from 'fs'; import crypto from 'crypto';
const sql = fs.readFileSync(process.argv[2],'utf8');
const re = /\('([a-z0-9-]+)', '(\{.*\})'\)/g; let m;
const ser = v => Array.isArray(v) ? '['+v.map(ser).join(', ')+']' : v && typeof v==='object' ? '{'+Object.keys(v).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)|| (a<b?-1:a>b?1:0)).map(k=>JSON.stringify(k)+': '+ser(v[k])).join(', ')+'}' : JSON.stringify(v);
while ((m = re.exec(sql))) { const s = ser(JSON.parse(m[2])); console.log(m[1], Buffer.byteLength(s), crypto.createHash('md5').update(s).digest('hex')); }
