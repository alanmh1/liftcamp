# Which equipment part is the skin inside? python3 tools/pads.py slug [...] [--kind padside,pad,hard,hand] [--min 8]
# Prints, per body, every (kind, part, bone) contact over the limit with the part's shape, size and position.
import asyncio, sys, json
from playwright.async_api import async_playwright
D='/home/claude/motion'; a=sys.argv[1:]
def opt(n,d):
    if n in a: i=a.index(n); v=a[i+1]; del a[i:i+2]; return v
    return d
KINDS=opt('--kind','padside').split(','); MIN=float(opt('--min',8))
JS='''([s,b,sup])=>{const r=window.__lab.run(s,b,{support:sup}); const parts=[]; window.__dbg.equip.traverse(o=>{ if(!o.isMesh||!o.material.uniforms||!o.material.uniforms.uColor) return; let v=true; for(let x=o;x;x=x.parent) if(!x.visible) v=false; if(!v) return; const t=o.geometry.type; if(t!=='BoxGeometry'&&t!=='CylinderGeometry') return; const P=o.geometry.parameters, e=o.matrixWorld.elements; parts.push({t:t[0], dim:(t[0]==='B'?[P.width,P.height,P.depth]:[P.radiusTop,P.height]).map(x=>+x.toFixed(3)), pos:[e[12],e[13],e[14]].map(x=>+x.toFixed(3)), up:[e[4],e[5],e[6]].map(x=>+x.toFixed(2))}); }); return {equip:r.equip, parts}; }'''
async def main():
    spec=json.load(open(f'{D}/qa_specs.json'))
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for n in range(0,len(a),6):
            pg = await br.new_page(viewport={'width':300,'height':300})
            await pg.goto(f'file://{D}/qa_lab_out.html'); await pg.wait_for_function('window.__lab && window.__lab.ready')
            for s in a[n:n+6]:
                for b in ('male','female'):
                    r=await pg.evaluate(JS,[s,b,spec.get(s,{}).get('support')])
                    for v in sorted(r['equip'] if isinstance(r['equip'],list) else r['equip'].values(), key=lambda v:-v['mm']):
                        if v['kind'] in KINDS and v['mm']>=MIN:
                            pt=r['parts'][v['part']]
                            print(f"{s:34} {b[0]} {v['kind']:8} {v['bone']:7} {v['mm']:5.1f}mm u{v['u']:<4} part#{v['part']} {pt['t']} dim{pt['dim']} pos{pt['pos']} up{pt['up']}", flush=True)
            await pg.close()
        await br.close()
asyncio.run(main())
