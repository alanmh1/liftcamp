# LiftCamp motion guardrails. Runs every exercise on both bodies and fails anything that breaks a rule
# Alan has had to flag in review. Limits live in qa_limits.json, signed-off exceptions in qa_allow.json.
#
# Usage: python3 qa2.py [slug ...] [--raw] [--accept] [--baseline save|check]
#   --accept : sign off these exercises as they are now; later runs fail them only if they get worse
#   default: all exercises, prints one line per exercise/body and writes qa_report.json + qa_report.md
#   --baseline save : store the current skin positions as the approved look (after Alan signs off)
#   --baseline check: compare against the stored approved look (catches engine changes breaking old work)
import asyncio, sys, json, math, os, gzip
from playwright.async_api import async_playwright

D = '/home/claude/motion'
LIM = json.load(open(f'{D}/qa_limits.json'))
ALLOW = json.load(open(f'{D}/qa_allow.json')) if os.path.exists(f'{D}/qa_allow.json') and os.environ.get('STRICT') != '1' else {}
args = [a for a in sys.argv[1:] if not a.startswith('--')]
RAW = '--raw' in sys.argv
ACCEPT = '--accept' in sys.argv   # sign off the current state of these exercises (after Alan approves them)
BASE = sys.argv[sys.argv.index('--baseline') + 1] if '--baseline' in sys.argv else None
if BASE in args: args.remove(BASE)
EX = json.load(open(f'{D}/exercises.json'))
EXM = {e['slug']: e['motion'] for e in EX}
SPEC = json.load(open(f'{D}/qa_specs.json')) if os.path.exists(f'{D}/qa_specs.json') else {}
slugs = args or [e['slug'] for e in EX]

def ang(v, ref):  # degrees between v and the unit axis ref, ignoring sign
    n = math.sqrt(sum(x * x for x in v)) or 1
    return math.degrees(math.acos(min(1, abs(sum(a * b for a, b in zip(v, ref))) / n)))
HANDLE = {  # expected handle direction -> how far off it is (degrees)
    'sagittal': lambda a: 90 - ang(a, (0, 0, 1)),   # handle in the front-back/up-down plane: no inward tilt
    'across': lambda a: ang(a, (0, 0, 1)),                               # handle across the body
    'vertical': lambda a: ang(a, (0, 1, 0)),
    'level': lambda a: 90 - ang(a, (0, 1, 0)),                           # parallel to the floor
}
def handle_rule(slug):
    sp = SPEC.get(slug, {})
    if 'handle' in sp: return sp['handle'], sp.get('handle_u', [0, 1])
    k, eq = EXM[slug]['keys'][0], EXM[slug].get('equipment', [])
    # only grips the lifter turns freely (dumbbells, rope ends); machines and shaped bars set their own handle angles
    if not any((q['type'] == 'dumbbells' and not q.get('prop')) or q.get('att') == 'rope' for q in eq): return 'any', [0, 1]
    return ('sagittal' if k.get('grip') == 'neu' else 'across'), [0, 1]
def handle_dev(r):
    rule, (u0, u1) = handle_rule(r['slug'])
    if rule == 'any': return 0, ''
    worst, det = 0, ''
    for u, axes in r.get('handle', []):
        if not (u0 - 1e-6 <= u <= u1 + 1e-6): continue
        for sd, a in enumerate(axes):
            if not a: continue
            d = HANDLE[rule](a)
            if d > worst: worst, det = d, f"{'LR'[sd]} handle {d:.0f} deg off {rule} at u{u}"
    return worst, det
def pt(P, name):
    if name in P: return P[name]
    if name + '_l' in P: return [(a + b) / 2 for a, b in zip(P[name + '_l'], P[name + '_r'])]
    raise KeyError(name)
def spec_checks(r):
    """Per-exercise rules from qa_specs.json: where joints should be at a point in the rep. Returns (amount over, detail)."""
    out = []
    pts = {float(u): P for u, P in r.get('pts', {}).items()}
    if not pts: return out
    for c in SPEC.get(r['slug'], {}).get('checks', []):
        if c.get('build') and c['build'] != r['build']: continue
        u = min(pts, key=lambda x: abs(x - c['u'])); P = pts[u]
        if 'seg' in c:   # a segment's angle from vertical
            a, b = pt(P, c['seg'][0]), pt(P, c['seg'][1])
            val = ang([b[i] - a[i] for i in range(3)], (0, 1, 0))
            over = max(val - c.get('vert_max', 1e9), c.get('vert_min', -1e9) - val); what = f"{c['seg'][0]}->{c['seg'][1]} {val:.0f} deg from vertical (want {c.get('vert_min', '')}..{c.get('vert_max', '')})"
        else:
            i = 'xyz'.index(c['axis']); val = pt(P, c['a'])[i] - (pt(P, c['b'])[i] if c.get('b') else 0)
            over = max(val - c.get('max', 1e9), c.get('min', -1e9) - val) * 1000
            what = f"{c['a']}{'-' + c['b'] if c.get('b') else ''}.{c['axis']} = {val * 1000:.0f} mm (want {c.get('min', '')}..{c.get('max', '')} m)"
        out.append((round(over, 1), f"{c['why']}: {what} at u{u}"))
    return out

def lint():
    """Build-time rules, no rendering. Returns {slug: [problems]}."""
    bad = {}
    for e in EX:
        m, s, msgs = e['motion'], e['slug'], []
        ts = [k['t'] for k in m['keys']]
        if ts[0] != 0 or ts[-1] != 1 or any(b <= a for a, b in zip(ts, ts[1:])): msgs.append('key times must run 0 -> 1 and increase')
        if any(q.get('ez') for q in m.get('equipment', [])) and not all(k.get('thumbC') for k in m['keys']): msgs.append('EZ bar without the C grip (thumbC) on every key')
        if any(q.get('att') == 'rope' for q in m.get('equipment', [])) and s in SPEC and SPEC[s].get('stopper') and not any(q.get('stopper') == SPEC[s]['stopper'] for q in m['equipment']):
            msgs.append(f"rope stoppers should be '{SPEC[s]['stopper']}'")
        if msgs: bad[s] = msgs
    return bad

def measures(r):
    """Worst value per check, with a readable detail. Higher is worse for every check."""
    b, m = r['build'], {}
    def put(check, val, detail):
        if val > m.get(check, (-1e9,))[0]: m[check] = (round(val, 2), detail)
    for seg, (lo, hi) in r['k'].items():
        ref = LIM['limb_base'][b][seg.rstrip('01')]
        dev = max(abs(lo / ref - 1), abs(hi / ref - 1)) * 100
        put('limb', dev, f'{seg} off its normal length by {dev:.0f}% ({lo:.3f}-{hi:.3f} vs {ref})')
        put('limb_range', (hi - lo) / ref * 100, f'{seg} length changes {(hi - lo) / ref * 100:.0f}% during the rep')
    put('rigid', 0, '')
    for rr in r['rigid']: put('rigid', rr['mm'], f"rod{rr['rod']} (r {rr['r']}) changes length {rr['minL']}-{rr['maxL']} m")
    for k in ('hard', 'pad', 'padside', 'cable', 'hand'): put(f'equip_{k}', 0, '')
    for e in r['equip']: put(f"equip_{e['kind']}", e['mm'], f"{e['bone']} {e['mm']} mm inside {e['kind']} part #{e['part']} at u{e['u']}")
    put('self', 0, '')
    for pair, v in r['self'].items(): put('self', v['mm'], f"{pair} {v['mm']} mm into each other at u{v['u']}")
    put('floor', -r['floorMin'], f"skin {-r['floorMin']} mm below the floor ({r.get('floorAt')})")
    for sd in (0, 1): put('slide', r['slide'][sd], f"planted foot{sd} slides {r['slide'][sd]} mm")
    for sd in (0, 1):
        if r.get('palmOut'): put('palm_out', r['palmOut'][sd], f"hand{sd} palm faces outward ({r['palmOut'][sd]}) at u{r.get('palmOutAt')}")
        if r.get('gripGap'): put('grip_gap', r['gripGap'][sd], f"hand{sd} closed {r['gripGap'][sd]} mm away from anything to hold at u{r.get('gripGapAt')}")
    if r.get('handIn'): put('hand_torso', r['handIn']['mm'], f"{r['handIn']['bone']} {r['handIn']['mm']} mm inside the torso at u{r['handIn']['u']}")
    if r.get('bells'): put('equip_equip', r['bells']['v'], f"two bells overlap by {r['bells']['v']} mm at u{r['bells'].get('at')}")
    put('jerk', r['jerk']['v'], f"{r['jerk'].get('what')} jumps {r['jerk']['v']} mm at u{r['jerk'].get('at')}")
    wk = 'wrist_wb' if r.get('wb') else 'wrist'   # body weight through the hands (dips, pull-ups): a stricter limit
    for sd in (0, 1): put(wk, r['wrist'][sd], f"wrist {sd} bent {r['wrist'][sd]} deg while gripping" + (' with body weight on it' if r.get('wb') else ''))
    for sd in (0, 1):
        if r.get('wristRack'): put('wrist_rack', r['wristRack'][sd], f"wrist {sd} bent {r['wristRack'][sd]} deg in the front rack")
    if r.get('seat'):
        g = r['seat']
        put('seat', g['gap'], f"body {'not over the seat/bench' if not g['over'] else str(g['gap']) + ' mm above the seat/bench'} at u{g['u']}")
    put('handle', *handle_dev(r))
    for val, detail in spec_checks(r): put('spec', val, detail)
    put('stretch', r['strain']['hi'], f"skin stretched x{r['strain']['hi']} at {r['strain'].get('hiAt')} u{r['strain'].get('hiU')}")
    put('squash', 1 / max(r['strain']['lo'], 1e-3), f"skin squashed to x{r['strain']['lo']} at {r['strain'].get('loAt')} u{r['strain'].get('loU')}")
    return m

LIMIT = {'limb': 'limb_pct', 'limb_range': 'limb_range_pct', 'rigid': 'rigid_mm', 'equip_hard': 'equip_hard_mm', 'equip_pad': 'equip_pad_mm',
         'equip_cable': 'equip_cable_mm', 'equip_hand': 'equip_hand_mm', 'self': 'self_mm', 'floor': 'floor_mm', 'slide': 'slide_mm', 'palm_out': 'palm_out', 'hand_torso': 'hand_torso_mm', 'grip_gap': 'grip_gap_mm', 'jerk': 'jerk_mm', 'wrist': 'wrist_deg',
         'equip_padside': 'equip_padside_mm', 'wrist_wb': 'wrist_wb_deg', 'wrist_rack': 'wrist_rack_deg', 'seat': 'seat_gap_mm', 'handle': 'handle_deg', 'equip_equip': 'equip_equip_mm'}
def limit(check):
    if check == 'stretch': return LIM['strain_hi']
    if check == 'squash': return 1 / LIM['strain_lo']
    if check == 'spec': return 0
    return LIM[LIMIT[check]]

def judge(r):
    """Fails = over the house limit, unless this exercise was signed off at a worse value (then only if it got worse)."""
    out, acc = [], ALLOW.get(r['slug'], {}).get(r['build'], {})
    for check, (val, detail) in measures(r).items():
        lim = limit(check)
        # a spec can allow more for one check where the movement itself needs it (front rack: wrists bent back), with a reason
        sa = SPEC.get(r['slug'], {}).get('allow', {})
        if check in sa: lim = max(lim, sa[check])
        if check in acc: lim = max(lim, acc[check]['val'] * 1.05 + 0.5)
        if val > lim: out.append(f'{check}: {detail}' + (' (worse than signed off)' if check in acc else ''))
    return out

def base_path(slug, build): return f'{D}/baselines/{slug}.{build}.json.gz'

def base_check(r):
    p = base_path(r['slug'], r['build'])
    if not os.path.exists(p): return ['baseline missing']
    old = json.load(gzip.open(p, 'rt'))
    worst, where = 0, ''
    for u, pts in r['base'].items():
        o = old['base'].get(u)
        if not o or len(o) != len(pts): return ['baseline shape changed']
        for i, (a, b) in enumerate(zip(pts, o)):
            d = math.dist(a, b) / 10
            if d > worst: worst, where = d, f"{r['baseBones'][i]} @u{u}"
    return [f'regression {worst:.1f}mm at {where}'] if worst > LIM['regress_mm'] else []

async def main():
    report, nbad = [], 0
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 480, 'height': 480})
        if os.environ.get('INIT'): await pg.add_init_script(os.environ['INIT'])   # engine flags for A/B runs, e.g. INIT='window.__ghk=0'
        await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        LB = lint()
        for slug in slugs:
            if slug in LB: print(f"{slug:36} LINT  " + ' | '.join(LB[slug])); nbad += 1
            if slug not in SPEC: print(f"{slug:36} note: no spec in qa_specs.json, generic checks only")
            for build in ('male', 'female'):
                r = await pg.evaluate('([s,b,o])=>window.__lab.run(s,b,o)', [slug, build, {'support': SPEC.get(slug, {}).get('support')}])
                if 'error' in r: print(slug, build, r['error']); nbad += 1; continue
                if ACCEPT:
                    m = measures(r)
                    ALLOW.setdefault(slug, {})[build] = {c: {'val': v, 'detail': d} for c, (v, d) in m.items() if v > limit(c)}
                fails = judge(r)
                if BASE == 'save':
                    os.makedirs(f'{D}/baselines', exist_ok=True)
                    json.dump({'base': r['base']}, gzip.open(base_path(slug, build), 'wt'))
                elif BASE == 'check': fails += base_check(r)
                nbad += bool(fails)
                b = r.pop('base'); r.pop('baseBones'); r.pop('pts', None); r.pop('handle', None)
                r['fails'] = fails; report.append(r)
                print(f"{slug:36} {build:6} {'FAIL  ' + ' | '.join(fails) if fails else 'ok'}", flush=True)
                if RAW: print(json.dumps({k: v for k, v in r.items() if k != 'fails'})[:1500])
        await br.close()
    if os.environ.get('QA_PART'): json.dump({'report': report, 'nbad': nbad}, open(os.environ['QA_PART'], 'w')); sys.exit(1 if nbad else 0)   # one shard of qa_run.py: it merges the parts
    json.dump(report, open(f'{D}/qa_report.json', 'w'))
    if ACCEPT: json.dump(ALLOW, open(f'{D}/qa_allow.json', 'w'), indent=1)
    with open(f'{D}/qa_report.md', 'w') as f:
        f.write(f'# Motion QA report\n\n{len(report)} runs, {nbad} with failures.\n\n')
        for r in report:
            if r['fails']: f.write(f"- **{r['slug']}** ({r['build']}): " + '; '.join(r['fails']) + '\n')
    print(f'\n{nbad} of {len(report)} runs failed')
    sys.exit(1 if nbad else 0)

asyncio.run(main())
