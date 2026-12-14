# Motion pipeline: restore in a fresh session

The whole working tree lives here (liftcamp repo, tools/motion3d/). A new Claude session must NOT rebuild the engine:
stage this folder into the sandbox and keep working.

1. Stage `motion3d-src.tar.gz` from ~/code/liftcamp/tools/motion3d/ (device_stage_files), then in the sandbox:
   mkdir -p /home/claude/motion && tar -xzf <staged tarball> -C /home/claude/motion && cd /home/claude/motion && npm install
2. Chrome for QA/renders: scripts expect /usr/bin/google-chrome and Python playwright + Pillow.
3. Rebuild and check nothing drifted:
   node author.mjs > /dev/null && bash build_lab.sh && bash build.sh
   node mksql.mjs > /tmp/all.sql && node verify_sql.mjs /tmp/all.sql | LC_ALL=C sort | awk '{printf "%s:%s;",$1,$3}' | md5sum
   and in Supabase (mnsigwjyskxfuszeegtp):
   select count(*), md5(string_agg(slug||':'||md5(motion::text)||';', '' order by slug collate "C")) from public.exercises where owner_id is null and motion is not null;
   The two md5s must match (8 Dec: 160 exercises, ad9614e3260ca9102b7c473540e3861e).
4. body.json is the built body (2 MB). Only rebuild it (build_body_live.sh) if the body itself changes; it needs the
   MakeHuman assets from ~/code/makehuman-assets staged at /mnt/user-data/uploads/code/makehuman-assets.

Whole-library QA: `STRICT=1 python3 qa_run.py` (sharded; running qa2.py bare on all exercises crashes Chrome).

After any session that changes engine.js, body.js, author.mjs or the QA lab: re-pack this tarball and write it back here.
   cd /home/claude/motion && tar --exclude=node_modules --exclude=sheets --exclude='bundle*.js' --exclude=index.html --exclude=qa_lab_out.html --exclude=compare_out.html --exclude=__pycache__ -czf /mnt/user-data/outputs/motion3d-src.tar.gz .
