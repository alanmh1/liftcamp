# Load the MakeHuman CC0 base mesh, apply macro targets, compute skeleton joints.
import json, numpy as np
D = '/home/claude/assets/mh/makehuman/data/'
def load_obj():
    V=[]; F={}; g=None; VT=[]
    for line in open(D+'3dobjs/base.obj'):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('g '): g=line.split()[1]
        elif line.startswith('f '):
            F.setdefault(g,[]).append([int(t.split('/')[0])-1 for t in line.split()[1:]])
    return np.array(V), F
def load_target(name):
    d={}
    for line in open(D+'targets/'+(name if '/' in name else 'macrodetails/'+name)+'.target'):
        if line[0] in '#\n': continue
        p=line.split(); d[int(p[0])]=[float(x) for x in p[1:4]]
    return d
def apply(V, terms):
    V=V.copy()
    for name,w in terms:
        for i,dv in load_target(name).items(): V[i]+=w*np.array(dv)
    return V
def build(gender, muscle, lean, arms=0.0, armScale=0.0):
    V,F = load_obj()
    g='male' if gender=='m' else 'female'
    import os
    cauc = os.environ.get('CAUCASIAN_' + gender.upper()) == '1'   # test: face/body from the caucasian base only
    terms=[(f'{r}-{g}-young',(1.0 if r=='caucasian' else 0.0) if cauc else 1/3) for r in ('caucasian','african','asian')]
    terms+=[(f'universal-{g}-young-maxmuscle-averageweight',muscle*(1-lean)),(f'universal-{g}-young-maxmuscle-minweight',muscle*lean)]
    for sd in 'lr':
        terms += [(f'armslegs/{sd}-upperarm-muscle-incr', arms), (f'armslegs/{sd}-lowerarm-muscle-incr', arms),
                  (f'armslegs/{sd}-upperarm-shoulder-muscle-incr', arms * 0.7),
                  (f'armslegs/{sd}-upperarm-scale-depth-incr', armScale),
                  (f'armslegs/{sd}-lowerarm-scale-depth-incr', armScale * 0.8)]
    # Face: a friendly, slightly smiling clay-mascot face (Squatch / Squatchette), built from MakeHuman's face sliders
    terms += FACE[gender]
    # test: wider hips and fuller, rounder glutes for her (env GLUTES=strength, 0 = off)
    import os
    gl = float(os.environ.get('GLUTES', '0'))
    if gender == 'f' and gl:
        terms += [('buttocks/buttocks-volume-incr', 1.0 * gl), ('pelvis/pelvis-tone-incr', 0.6 * gl), ('hip/hip-scale-horiz-incr', 0.35 * gl), ('hip/hip-scale-depth-incr', 0.15 * gl)]
        th = float(os.environ.get('THIGHS', '0'))
        for sd in 'lr':
            terms += [(f'armslegs/{sd}-upperleg-muscle-incr', 0.7 * th), (f'armslegs/{sd}-upperleg-scale-horiz-incr', 0.25 * th), (f'armslegs/{sd}-upperleg-scale-depth-incr', 0.3 * th)]
    V = apply(V, terms)
    if gender == 'f' and gl:
        # extra mass low on the glutes: the volume target again, weighted toward its lower half (fuller under-curve)
        t = load_target('buttocks/buttocks-volume-incr'); idx = np.array(list(t)); D_ = np.array([t[i] for i in idx])
        ys = V[idx, 1]; lo_, hi_ = np.percentile(ys, 5), np.percentile(ys, 95)
        w = np.clip((hi_ - ys) / (hi_ - lo_), 0, 1) ** 1.5
        V[idx] += D_ * (w * float(os.environ.get('LOWGLUTE', '0')))[:, None]
    return V, F
    return apply(V,terms), F
E='expression/units/caucasian/'
both=lambda n,w:[(f'{n.replace("SIDE",sd)}',w) for sd in 'lr']
FACE={
 'm':[(E+'mouth-corner-puller',0.45),(E+'mouth-elevation',0.1),('head/head-square',0.35),('chin/chin-width-incr',0.3),('chin/chin-prominent-incr',0.25),
      ('nose/nose-scale-vert-incr',0.15),('nose/nose-point-width-decr',0.2),('eyebrows/eyebrows-trans-down',0.15)]
     +both('cheek/SIDE-cheek-bones-incr',0.35)+both('eyes/SIDE-eye-scale-incr',0.2)+both('eyes/SIDE-eye-height2-incr',0.2),
 'f':[(E+'mouth-corner-puller',0.5),(E+'mouth-elevation',0.1),('head/head-oval',0.4),('chin/chin-width-decr',0.25),('chin/chin-prominent-incr',0.1),
      ('mouth/mouth-upperlip-volume-incr',0.4),('mouth/mouth-lowerlip-volume-incr',0.45),('nose/nose-scale-horiz-decr',0.25),('nose/nose-point-up',0.25),
      ('nose/nose-volume-decr',0.2),('eyebrows/eyebrows-angle-up',0.2)]
     +both('cheek/SIDE-cheek-volume-incr',0.25)+both('cheek/SIDE-cheek-bones-incr',0.2)+both('eyes/SIDE-eye-scale-incr',0.3)+both('eyes/SIDE-eye-height2-incr',0.3)+both('eyes/SIDE-eye-corner2-up',0.2),
}
def lip_verts():
    s=set()
    for n in ('mouth/mouth-upperlip-volume-incr','mouth/mouth-lowerlip-volume-incr'):
        for i,dv in load_target(n).items():
            if (dv[0]**2+dv[1]**2+dv[2]**2)**0.5 > 0.02: s.add(i)
    return s
def skeleton(V):
    sk=json.load(open(D+'rigs/default.mhskel'))
    J={k:V[v].mean(0) for k,v in sk['joints'].items()}
    bones={}
    for name,b in sk['bones'].items():
        bones[name]=dict(head=J[b['head']],tail=J[b['tail']],parent=b['parent'])
    return bones
def weights():
    return json.load(open(D+'rigs/default_weights.mhw'))['weights']
