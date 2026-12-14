# LiftCamp motion QA: renders every exercise on both bodies through a full rep and flags hand problems.
#   pen    : deepest hand/finger skin inside the bar or handle (mm; negative = phasing through; a few mm
#            at the knuckle crease reads as the skin pressing on the bar)
#   jerk   : biggest sudden jump of any fingertip/thumb tip between 1% steps, beyond smooth motion (mm;
#            a glitch shows up as 10-100+, ordinary arm motion stays under ~5)
#   thumb  : thumb tip distance to the index finger's base segment (mm; tucked beside the index <= 40)
#   tout   : how far the thumb tip stands off the handle surface (mm; resting on the index finger is ~20-35, a hitchhiker thumb is well over 40)
# Usage: python3 qa.py [slug ...]   (default: all). Exit code 1 if anything fails.
import asyncio, sys, json, math
from playwright.async_api import async_playwright
LIMITS = {'pen': -4.0, 'jerk': 6.0, 'thumb': 40.0, 'tout': 38.0}
EXJ = {e['slug']: e for e in json.load(open('/home/claude/motion/exercises.json'))}
slugs = sys.argv[1:] or list(EXJ)
# C grip (thumbC on every key): the thumb wraps the bar opposite the fingers, so the tucked-beside-the-index rule doesn't apply; tout still does
CGRIP = {s for s, e in EXJ.items() if all(k.get('thumbC') for k in e['motion']['keys'])}
async def main():
    bad = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':500,'height':400})
        for slug in slugs:
            for build in ('male', 'female'):
                await pg.goto('file:///home/claude/motion/compare_out.html#'+slug); await pg.reload(); await pg.wait_for_timeout(300)
                if build == 'female': await pg.click('[data-build=female]'); await pg.wait_for_timeout(200)
                frames = []
                await pg.evaluate("()=>{window.__dbgs[1].forceU=0;}")
                # a full rep down and back up, run twice; score the second pass (as on screen, after the first rep)
                frames = await pg.evaluate("()=>{const us=[...Array.from({length:101},(_,k)=>k/100),...Array.from({length:100},(_,k)=>1-(k+1)/100)];us.forEach(u=>window.__dbgs[1].step(u));return us.map(u=>window.__dbgs[1].step(u));}")
                for s in (0, 1):
                    F = [f[s] for f in frames if f and f[s]]
                    if not F: continue
                    pf = min(F, key=lambda f: f['pen']); pen = pf['pen'] * 1000; penAt = pf['penAt']
                    jerk = 0; at = 0; jq = 0
                    for t in range(2, len(F)):
                        if t - 1 == 100: continue   # the turnaround at the bottom of the rep is not a jump
                        for q in range(5):
                            a, b_, c = F[t-2]['tips'][q], F[t-1]['tips'][q], F[t]['tips'][q]
                            j = math.dist([c[i] - 2*b_[i] + a[i] for i in range(3)], [0, 0, 0]) * 1000
                            if j > jerk: jerk, at, jq = j, (t if t <= 100 else 200 - t) / 100, q
                    thumb = max(math.dist(f['tips'][0], f['idx']) for f in F) * 1000
                    tout = max(f['thumbOut'] for f in F) * 1000
                    fails = [n for n, v in (('pen', pen < LIMITS['pen']), ('jerk', jerk > LIMITS['jerk']), ('thumb', thumb > LIMITS['thumb'] and slug not in CGRIP), ('tout', tout > LIMITS['tout'])) if v]
                    bad += bool(fails)
                    print(f"{slug:28} {build:6} {'LR'[s]}  pen {pen:6.1f} ({penAt:7})  jerk {jerk:5.1f} @{at:.2f} ({['thumb','index','middle','ring','pinky'][jq]})  thumb {thumb:5.1f}  tout {tout:5.1f}  {'FAIL '+','.join(fails) if fails else 'ok'}", flush=True)
        await b.close()
    sys.exit(1 if bad else 0)
asyncio.run(main())
