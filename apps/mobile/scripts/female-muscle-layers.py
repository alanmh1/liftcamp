import json, glob, os, numpy as np
from PIL import Image
from scipy import ndimage as ndi
"""Builds assets/images/muscles-female/ from Gemini images, registered to the male set.

Inputs in SRC (not committed): female_base_front.png and female_base_back.png (the clay figure on
a plain light background, same canvas and pose as the male bases), and one edit per region,
<view>_<region>.png, with that region painted flat magenta (#FF00FF). Any size; they are scaled to 1024.

The blue is taken from the male set: a lookup from clay brightness to painted colour, pooled over
every male primary layer, so the female regions shade the same way. Secondary is the primary at
0.447 alpha, as on the male set. The quads stop where the adductors start. Then run
muscle-layer-bounds.py's logic (done here) for bounds.json.

    python3 apps/mobile/scripts/female-muscle-layers.py <SRC>
"""
import sys
HERE=os.path.dirname(os.path.abspath(__file__))
M=os.path.join(HERE,'..','assets','images','muscles')+'/'
U=F=sys.argv[1].rstrip('/')+'/'
OUT=os.path.join(HERE,'..','assets','images','muscles-female')+'/'; os.makedirs(OUT, exist_ok=True)
REG={'front':['abs','adductors','biceps','chest','delts','forearms','quads'],
     'back':['abductors','calves','forearms','glutes','hamstrings','lats','lower_back','rear_delts','traps','triceps']}
lum=lambda a: a[...,:3].mean(2)

# 1. The blue: a lookup from clay brightness to painted colour, pooled over every male primary layer.
xs=[];ys=[]
for side,regs in REG.items():
    b=np.asarray(Image.open(M+f'base_{side}.png').convert('RGBA')).astype(float)
    for r in regs:
        p=np.asarray(Image.open(M+f'{side}_{r}_primary.png').convert('RGBA')).astype(float)
        k=p[...,3]==255; xs.append(lum(b)[k]); ys.append(p[...,:3][k])
x=np.concatenate(xs); y=np.concatenate(ys)
LUT=np.zeros((256,3))
for i in range(256):
    k=np.abs(x-i)<3
    LUT[i]=np.median(y[k],0) if k.sum()>30 else np.nan
idx=np.arange(256)
for c in range(3):
    ok=~np.isnan(LUT[:,c]); LUT[:,c]=np.interp(idx,idx[ok],LUT[ok,c])
LUT=ndi.uniform_filter1d(LUT,9,axis=0)
mb=np.asarray(Image.open(M+'base_front.png').convert('RGBA')).astype(float)
print('male clay lum median', np.median(lum(mb)[mb[...,3]==255]))

def load(p):
    return np.asarray(Image.open(p).convert('RGB').resize((1024,1024),Image.LANCZOS)).astype(float)

for side,regs in REG.items():
    # 2. Cut the figure out of the background: background is what is near the corner colour and joined to the border.
    im=load(U+f'female_base_{side}.png')
    bgc=np.median(np.concatenate([im[:8].reshape(-1,3),im[-8:].reshape(-1,3),im[:,:8].reshape(-1,3),im[:,-8:].reshape(-1,3)]),0)
    d=np.sqrt(((im-bgc)**2).sum(2))
    near=d<22
    lab,_=ndi.label(near); border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    bg=np.isin(lab,list(border))
    body=~bg; body=ndi.binary_fill_holes(body)
    body=ndi.binary_opening(body,iterations=1)
    body=ndi.binary_erosion(body,iterations=1)
    # keep the largest piece
    lab2,n=ndi.label(body); sizes=ndi.sum(body,lab2,range(1,n+1)); body=lab2==(1+int(np.argmax(sizes)))
    soft=ndi.gaussian_filter(body.astype(float),0.8)
    alpha=np.clip(soft,0,1)
    # unmix the edge from the background so it does not leave a light fringe
    a3=np.maximum(alpha,1e-3)[...,None]
    rgb=np.clip((im-(1-alpha[...,None])*bgc)/a3,0,255)
    rgb[alpha<0.02]=0
    base=np.dstack([rgb,alpha*255]).round().astype(np.uint8)
    Image.fromarray(base,'RGBA').save(OUT+f'base_{side}.png')
    L=lum(rgb)
    print(side,'female clay lum median', np.median(L[alpha>0.99]))
    masks={}
    for r in regs:
        e=load(F+f'{side}_{r}.png')
        hsv_mag=(e[...,0]>150)&(e[...,2]>150)&(e[...,1]<140)&((e[...,0]-e[...,1])>60)
        m=ndi.binary_opening(hsv_mag,iterations=1)
        m=ndi.binary_closing(m,iterations=2)
        m=ndi.binary_fill_holes(m)
        lab3,n=ndi.label(m)
        if n:
            sizes=ndi.sum(m,lab3,range(1,n+1)); keep=[i+1 for i,s in enumerate(sizes) if s>150]; m=np.isin(lab3,keep)
        masks[r]=m
    if side=='front':  # the quads stop where the adductors start, as on the male set
        masks['quads']&=~ndi.binary_dilation(masks['adductors'],iterations=1)
    for r,m in masks.items():
        a=np.clip(ndi.gaussian_filter(m.astype(float),1.2)*1.15-0.075,0,1)*alpha
        col=LUT[np.clip(L,0,255).astype(int)]
        pri=np.dstack([col,a*255]).round().astype(np.uint8)
        sec=np.dstack([col,a*255*0.447]).round().astype(np.uint8)
        pri[a==0]=0; sec[a==0]=0
        Image.fromarray(pri,'RGBA').save(OUT+f'{side}_{r}_primary.png')
        Image.fromarray(sec,'RGBA').save(OUT+f'{side}_{r}_secondary.png')
        print(' ',side,r,int(m.sum()))

from pathlib import Path
layers={}
for p in sorted(Path(OUT).glob('*.png')):
    n=p.stem
    if n.endswith('_primary') or n.endswith('_secondary'):
        b=Image.open(p).getchannel('A').getbbox()
        if b: layers[n]=list(b)
rows=",\n".join(f"    {json.dumps(n)}: {json.dumps(b)}" for n,b in layers.items())
Path(OUT+'bounds.json').write_text('{\n  "source": 1024,\n  "layers": {\n'+rows+"\n  }\n}\n")
