# Whole-library QA in shards. One Chrome page crashes after about 80 exercises, so this runs qa2.py on chunks of
# slugs in separate processes (fresh browser each), several at a time, and merges the results into qa_report.json/.md.
# Usage: [STRICT=1] python3 qa_run.py [slug ...] [--chunk 12] [--jobs N] [--baseline check]
# A chunk that crashes or times out is retried one slug at a time, so one bad exercise never hides the rest.
import sys, os, json, subprocess, tempfile, concurrent.futures as cf
D = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[1:]
def opt(name, default):
    if name in argv: i = argv.index(name); v = argv[i + 1]; del argv[i:i + 2]; return v
    return default
CHUNK, JOBS, BASE = int(opt('--chunk', 12)), int(opt('--jobs', os.cpu_count() or 2)), opt('--baseline', None)
slugs = [a for a in argv if not a.startswith('--')] or [e['slug'] for e in json.load(open(f'{D}/exercises.json'))]
tmp = tempfile.mkdtemp(prefix='qa_')
def shard(i, part, solo=False):
    out = f'{tmp}/{i}.json'
    cmd = [sys.executable, f'{D}/qa2.py', *part] + (['--baseline', BASE] if BASE else [])
    try: r = subprocess.run(cmd, env={**os.environ, 'QA_PART': out}, capture_output=True, text=True, timeout=45 * len(part) + 60)
    except subprocess.TimeoutExpired: r = None
    if r is not None and os.path.exists(out):
        return [l for l in r.stdout.splitlines() if l.strip() and ' runs failed' not in l], json.load(open(out))
    if len(part) > 1:   # crashed mid-chunk: redo its slugs one by one
        lines, rep, nbad = [], [], 0
        for j, s in enumerate(part):
            l, p = shard(f'{i}_{j}', [s], True); lines += l; rep += p['report']; nbad += p['nbad']
        return lines, {'report': rep, 'nbad': nbad}
    return [f"{part[0]:36} CRASH  the QA page crashed or timed out on this exercise"], {'report': [], 'nbad': 1}
parts = [slugs[i:i + CHUNK] for i in range(0, len(slugs), CHUNK)]
report, nbad = [], 0
with cf.ThreadPoolExecutor(JOBS) as ex:
    for lines, p in ex.map(lambda a: shard(*a), enumerate(parts)):
        print('\n'.join(lines), flush=True); report += p['report']; nbad += p['nbad']
if not BASE or BASE == 'check':
    json.dump(report, open(f'{D}/qa_report.json', 'w'))
    with open(f'{D}/qa_report.md', 'w') as f:
        f.write(f'# Motion QA report\n\n{len(report)} runs, {nbad} with failures.\n\n')
        for r in report:
            if r['fails']: f.write(f"- **{r['slug']}** ({r['build']}): " + '; '.join(r['fails']) + '\n')
print(f'\n{nbad} of {len(report)} runs failed ({len(slugs)} exercises)')
sys.exit(1 if nbad else 0)
