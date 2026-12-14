# Big side views: python3 side.py slug [u,...] -> /tmp/side_<slug>.png (male row, female row)
import asyncio, sys
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
D='/home/claude/motion'; slug=sys.argv[1]; PH=[float(x) for x in (sys.argv[2] if len(sys.argv)>2 else '0,0.5,1').split(',')]
VD=[float(x) for x in (sys.argv[3] if len(sys.argv)>3 else '0.1,0.15,1').split(',')]
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width':560,'height':560})
        await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        T=560; out=Image.new('RGB',(T*len(PH),T*2),'white')
        for bi,b in enumerate(('male','female')):
            for pi,u in enumerate(PH):
                await pg.evaluate('([s,b,u,d])=>window.__lab.pose(s,b,u,d)',[slug,b,u,VD]); await pg.wait_for_timeout(60)
                await pg.locator('#stage').screenshot(path='/tmp/_s.png'); t=Image.open('/tmp/_s.png').convert('RGB').resize((T,T))
                ImageDraw.Draw(t).text((6,4),f'{b} u{u}',fill='#333'); out.paste(t,(pi*T,bi*T))
        out.save(f'/tmp/side_{slug}.png'); await br.close()
asyncio.run(main())
