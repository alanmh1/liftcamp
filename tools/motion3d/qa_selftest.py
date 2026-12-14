# Proves the guardrails work: re-creates bugs Alan caught in review by breaking a copy of an approved
# exercise, and checks that qa2's judge fails each one. Run after changing qa_lab.js or the limits.
import asyncio, json, sys
sys.argv = [sys.argv[0], 'none']
exec(open('/home/claude/motion/qa2.py').read().split('async def main')[0])
from playwright.async_api import async_playwright
CASES = [
  # (name, slug, build, JS that breaks ex.motion, check that must fail)
  # the engine now clamps an out-of-reach foot instead of stretching the leg: this case must NOT fail 'limb'
  ('legs stretch (rear foot out of reach, split squat) [engine guard]', 'bulgarian-split-squat', 'female',
   "m.keys.forEach(k=>{k.ankle.l[0]-=0.35;})", '!limb'),
  ('dumbbells through the thighs (curl)', 'dumbbell-bicep-curl', 'male',
   "m.keys.forEach(k=>{k.hand[2]=0.12;})", 'equip_hard'),
  ('ankles crossing (pull-up)', 'pullups', 'male',
   "m.keys.forEach(k=>{const x=(k.ankle.l[0]+k.ankle.r[0])/2,y=(k.ankle.l[1]+k.ankle.r[1])/2;k.ankle.l=[x,y,0.05];k.ankle.r=[x,y,-0.05];})", 'self'),
  ('sudden jump mid-rep', 'barbell-curl', 'male',
   "const a=m.keys[2];m.keys.splice(3,0,{...JSON.parse(JSON.stringify(a)),t:a.t+0.01,hip:[a.hip[0]+0.05,a.hip[1]]})", 'jerk'),
  ('feet through the floor', 'barbell-squat', 'male',
   "m.keys.forEach(k=>{k.ankle[1]-=0.05;})", 'floor'),
  # round 5 review notes (2026-12-02)
  ('glutes floating in front of the bench (rear delt raise)', 'seated-bent-over-rear-delt-raise', 'male',
   "m.keys.forEach(k=>{k.hip=[k.hip[0]+0.15,k.hip[1]];})", 'seat'),
  ('V-bar into the crotch (pushdown 1-2 in too far)', 'triceps-pushdown-v-bar-attachment', 'female',
   "const P=m.keys.map(k=>k.bar),c=(a,b,d)=>{const ax=a[0],ay=a[1],bx=b[0],by=b[1],cx=d[0],cy=d[1],D=2*(ax*(by-cy)+bx*(cy-ay)+cx*(ay-by));return[((ax*ax+ay*ay)*(by-cy)+(bx*bx+by*by)*(cy-ay)+(cx*cx+cy*cy)*(ay-by))/D,((ax*ax+ay*ay)*(cx-bx)+(bx*bx+by*by)*(ax-cx)+(cx*cx+cy*cy)*(bx-ax))/D]};const E=c(P[0],P[2],P[4]),r=-0.17,q0=m.keys[0].bar,dx=q0[0]-E[0],dy=q0[1]-E[1];m.keys[0].bar=[E[0]+dx*Math.cos(r)-dy*Math.sin(r),E[1]+dx*Math.sin(r)+dy*Math.cos(r)]", 'equip_hard'),
  ('leg extension pad sinking into the thighs', 'leg-extensions', 'male',
   "m.equipment.find(q=>q.type==='thighHold').gap=-0.03", 'equip_padside'),
  ('incline hammer handles turned inward', 'incline-hammer-curls', 'female',
   "m.keys.forEach(k=>{k.gripRoll=35;})", 'handle'),
  ('face pull rope at 45 deg in the fists', 'face-pull', 'male',
   "m.keys.forEach(k=>{k.gripRoll=0;})", 'handle'),
  ('cross body curl stopping short of mid-chest', 'cross-body-hammer-curl', 'male',
   "m.keys.forEach(k=>{k.hand.r[2]+=0.1;k.hand.l[2]-=0.1;})", 'spec'),
]
LINT_CASES = [
  ('EZ bar without the C grip', 'ez-bar-curl', lambda m: [k.pop('thumbC', None) for k in m['keys']], 'EZ bar'),
  ('face pull rope stoppers facing in', 'face-pull', lambda m: [q.pop('stopper', None) for q in m['equipment']], 'rope stoppers'),
]
async def main():
    ok = True
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(); await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        for name, slug, build, js, want in CASES:
            await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
            r = await pg.evaluate(f"([s,b])=>{{const ex=window.__lab.exercises.find(e=>e.slug===s);const m=ex.motion;{js};return window.__lab.run(s,b)}}", [slug, build])
            ALLOW.pop(slug, None)
            fails = judge(r)
            hit = not any(f.startswith(want[1:]) for f in fails) if want.startswith('!') else any(f.startswith(want) for f in fails)
            ok &= hit
            print(f"{'CAUGHT' if hit else 'MISSED'}  {name}: " + ('; '.join(f for f in fails if f.startswith(want)) or str(fails))[:220])
        await br.close()
    import copy
    for name, slug, brk, want in LINT_CASES:
        e = next(x for x in EX if x['slug'] == slug); keep = copy.deepcopy(e['motion']); brk(e['motion'])
        msgs = lint().get(slug, []); e['motion'] = keep
        hit = any(want in x for x in msgs); ok &= hit
        print(f"{'CAUGHT' if hit else 'MISSED'}  {name} (lint): {'; '.join(msgs)}")
    sys.exit(0 if ok else 1)
asyncio.run(main())
