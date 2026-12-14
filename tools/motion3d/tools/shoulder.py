# Shoulder close-ups under engine flags: python3 tools/shoulder.py slug "u,u" [name=js ...] -> /tmp/sh_<slug>.png
# One row per variant (first row is the engine as it is), columns are rep positions x views (rear, rear 3/4, front 3/4).
# A variant is name=<javascript run before load>, e.g. nomush='window.__mush=false'. BODY=female for the female body.
import asyncio, sys, os
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
D='/home/claude/motion'; slug=sys.argv[1]; PH=[float(x) for x in sys.argv[2].split(',')]
VAR=[('current','')]+[tuple(a.split('=',1)) for a in sys.argv[3:]]
BODY=os.environ.get('BODY','male'); BONE=os.environ.get('BONE','shoulder1'); DIST=float(os.environ.get('DIST','0.95'))
VIEWS=[[float(v) for v in d.split(',')] for d in os.environ.get('VIEWS','-1,0.25,0.15;-0.7,0.35,1;0.8,0.3,0.9').split(';')]
JS='''([s,b,u,d,bone,dist])=>{window.__lab.pose(s,b,u,d);return new Promise(res=>setTimeout(()=>{const g=window.__dbg, mb=g.mb(); const p=new mb.bones[0].position.constructor().setFromMatrixPosition(mb.bones[mb.idx[bone]].matrixWorld);
g.controls.target.copy(p); const v=new p.constructor(...d).normalize().multiplyScalar(dist); g.camera.position.copy(p).add(v); g.controls.update(); setTimeout(()=>res(1),150)},120))}'''
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        T=int(os.environ.get('T','360')); out=Image.new('RGB',(T*len(PH)*len(VIEWS),T*len(VAR)),'white')
        for vi,(name,js) in enumerate(VAR):
            pg=await br.new_page(viewport={'width':T,'height':T})
            if js: await pg.add_init_script(js)
            await pg.goto(f'file://{D}/'+os.environ.get('LAB','qa_lab_out.html')); await pg.wait_for_function('window.__lab && window.__lab.ready')
            c=0
            for u in PH:
                for d in VIEWS:
                    await pg.evaluate(JS,[slug,BODY,u,d,BONE,DIST]); await pg.locator('#stage').screenshot(path='/tmp/_sh.png')
                    t=Image.open('/tmp/_sh.png').convert('RGB').resize((T,T)); ImageDraw.Draw(t).text((6,4),f'{name} u{u}',fill='#111'); out.paste(t,(c*T,vi*T)); c+=1
            await pg.close()
        out.save(f'/tmp/sh_{slug}.png'); await br.close()
asyncio.run(main())
