# Contact sheets: one image per exercise, 4 camera angles x 3 rep positions x both bodies, with any
# guardrail failures from qa_report.json printed across the top. Review these before anything goes to Alan.
# Usage: python3 sheet.py [slug ...]   -> sheets/<slug>.png
import asyncio, sys, json, os
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright

D = '/home/claude/motion'
EX = json.load(open(f'{D}/exercises.json'))
slugs = sys.argv[1:] or [e['slug'] for e in EX]
REP = {(r['slug'], r['build']): r['fails'] for r in json.load(open(f'{D}/qa_report.json'))} if os.path.exists(f'{D}/qa_report.json') else {}
VIEWS = [('front', [1, 0.2, 0.02]), ('side', [0.1, 0.2, 1]), ('3/4', [1, 0.45, 1]), ('rear 3/4', [-0.8, 0.5, -1])]
PH = [float(x) for x in os.environ['PH'].split(',')] if os.environ.get('PH') else [0, 0.5, 1]
T = 300
try: F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15); FS = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 12)
except Exception: F = FS = ImageFont.load_default()

async def main():
    os.makedirs(f'{D}/sheets', exist_ok=True)
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 480, 'height': 480})
        await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
        for slug in slugs:
            fails = [f'{b}: {f}' for b in ('male', 'female') for f in REP.get((slug, b), [])]
            head = 34 + 16 * len(fails)
            out = Image.new('RGB', (T * 4, head + T * 6), 'white'); dr = ImageDraw.Draw(out)
            dr.text((8, 8), slug + ('   ALL CHECKS PASS' if not fails else f'   {len(fails)} FAILED CHECKS'), fill='black' if not fails else '#b00020', font=F)
            for i, f in enumerate(fails): dr.text((8, 32 + 16 * i), f[:150], fill='#b00020', font=FS)
            for bi, build in enumerate(('male', 'female')):
                for pi, u in enumerate(PH):
                    for vi, (vn, vd) in enumerate(VIEWS):
                        await pg.evaluate('([s,b,u,d])=>window.__lab.pose(s,b,u,d)', [slug, build, u, vd])
                        await pg.wait_for_timeout(60)
                        await pg.locator('#stage').screenshot(path='/tmp/_t.png')
                        t = Image.open('/tmp/_t.png').convert('RGB').resize((T, T))
                        ImageDraw.Draw(t).text((6, 4), f'{build} u{u} {vn}', fill='#333', font=FS)
                        out.paste(t, (vi * T, head + (bi * 3 + pi) * T))
            dr.line([(0, head + 3 * T), (T * 4, head + 3 * T)], fill='#2b63d9', width=3)
            out.save(f'{D}/sheets/{slug}.png'); print('sheet', slug, flush=True)
        await br.close()

asyncio.run(main())
