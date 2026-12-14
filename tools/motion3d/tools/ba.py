# Before/after strips. "Before" is qa_lab_before.html if it exists (a lab bundle built from the earlier engine.js and
# exercises.json), otherwise the current lab with window.__noclr set (weight clearance off).
# python3 tools/ba.py slug [slug ...] [u] -> /tmp/ba_<slug>.png
# Columns: front before, front after, side before, side after. Rows: male, female. Both columns use the same point in the
# rep: the given u, or where the clearance moves the weight most.
import asyncio, sys
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
D='/home/claude/motion'; num=lambda a: a.replace('.','',1).isdigit()
slugs=[a for a in sys.argv[1:] if not num(a)]; U=[float(a) for a in sys.argv[1:] if num(a)]
PEAK='''([s,b])=>{window.__lab.pose(s,b,0,[1,0,0]); const w=window.__dbg.wclr(); if(!w) return 1; let bj=0,bv=-1; w.tab.forEach(T=>T.forEach((v,j)=>{const m=Math.hypot(v[0],v[1]); if(m>bv+1e-4){bv=m;bj=j}})); return bj/w.N}'''
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        T=420
        async def page(off):
            pg = await br.new_page(viewport={'width':T,'height':T})
            await pg.add_init_script(f'window.__noclr = {"true" if off else "false"};')
            import os
            lab = 'qa_lab_before.html' if off and os.path.exists(f'{D}/qa_lab_before.html') else 'qa_lab_out.html'
            await pg.goto(f'file://{D}/{lab}'); await pg.wait_for_function('window.__lab && window.__lab.ready'); return pg
        for n in range(0, len(slugs), 8):   # fresh pages every few exercises (one page crashes after many loads)
            pgs = {True: await page(True), False: await page(False)}
            for slug in slugs[n:n+8]:
                out=Image.new('RGB',(T*4,T*2),'white')
                for bi,b in enumerate(('male','female')):
                    u = U[0] if U else await pgs[False].evaluate(PEAK,[slug,b])
                    for ci,(off,vd,lab) in enumerate([(True,[1,0.15,0.05],'front before'),(False,[1,0.15,0.05],'front after'),(True,[0.1,0.15,1],'side before'),(False,[0.1,0.15,1],'side after')]):
                        pg=pgs[off]
                        await pg.evaluate('([s,b,u,d])=>window.__lab.pose(s,b,u,d)',[slug,b,u,vd]); await pg.wait_for_timeout(150)
                        await pg.locator('#stage').screenshot(path='/tmp/_b.png'); t=Image.open('/tmp/_b.png').convert('RGB').resize((T,T))
                        ImageDraw.Draw(t).text((6,4),f'{b} u{u:.2f} {lab}',fill='#333'); out.paste(t,(ci*T,bi*T))
                out.save(f'/tmp/ba_{slug}.png'); print('ba',slug,flush=True)
            for pg in pgs.values(): await pg.close()
        await br.close()
asyncio.run(main())
