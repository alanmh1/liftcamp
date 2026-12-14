import asyncio, sys
from playwright.async_api import async_playwright
slug=sys.argv[1]; PH=[float(x) for x in sys.argv[2].split(',')]
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg=await br.new_page(viewport={'width':200,'height':200}); await pg.goto('file:///home/claude/motion/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        for b in ('male','female'):
            row=[]
            for u in PH:
                r=await pg.evaluate('([s,b,u])=>{window.__lab.pose(s,b,u,[0,0,1]);return new Promise(res=>setTimeout(()=>res(window.__lab.handHead(s,b,u)),80))}',[slug,b,u]); row.append(f'u{u}:{r}')
            print(b,' '.join(row))
        await br.close()
asyncio.run(main())
