# Close-up around a bone: python3 head.py slug bone "u,u" "dx,dy,dz;..." dist -> /tmp/head_<slug>.png
import asyncio, sys
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
slug,bone=sys.argv[1],sys.argv[2]; PH=[float(x) for x in sys.argv[3].split(',')]; VIEWS=[[float(v) for v in d.split(',')] for d in sys.argv[4].split(';')]; DIST=float(sys.argv[5])
JS='''([s,b,u,d,bone,dist])=>{window.__lab.pose(s,b,u,d);return new Promise(res=>setTimeout(()=>{const g=window.__dbg, mb=g.mb(); const p=new mb.bones[0].position.constructor().setFromMatrixPosition(mb.bones[mb.idx[bone]].matrixWorld);
g.controls.target.copy(p); const v=new p.constructor(...d).normalize().multiplyScalar(dist); g.camera.position.copy(p).add(v); g.controls.update(); setTimeout(()=>res(1),120)},120))}'''
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg=await br.new_page(viewport={'width':420,'height':420}); await pg.goto('file:///home/claude/motion/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        T=420; out=Image.new('RGB',(T*len(PH)*len(VIEWS),T*2),'white')
        for bi,b in enumerate(('male','female')):
            c=0
            for u in PH:
                for d in VIEWS:
                    await pg.evaluate(JS,[slug,b,u,d,bone,DIST]); await pg.locator('#stage').screenshot(path='/tmp/_h.png')
                    t=Image.open('/tmp/_h.png').convert('RGB').resize((T,T)); ImageDraw.Draw(t).text((6,4),f'{b} u{u} {d}',fill='#333'); out.paste(t,(c*T,bi*T)); c+=1
        out.save(f'/tmp/head_{slug}.png'); await br.close()
asyncio.run(main())
