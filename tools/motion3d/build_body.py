import os
# Build LiftCamp body data from the MakeHuman CC0 base mesh: male + female shapes, merged skeleton,
# skin weights, muscle regions and paint (shorts, top, shoes, hair, eyes). Output: body.json (base64 arrays).
import json, base64, numpy as np
from mh import *
S = 0.1032  # decimeters -> meters, scaled so the male leg (hip joint to ankle) is 0.88 m like the old figure
conv = lambda P: np.stack([P[..., 2], P[..., 1], -P[..., 0]], -1) * S   # MH (x,y,z) -> ours (fwd, up, right)

def bone_map(n):
    side = None
    if n.endswith('.L'): side, base = 0, n[:-2]
    elif n.endswith('.R'): side, base = 1, n[:-2]
    else: base = n
    if base in ('root', 'spine01', 'spine02', 'spine03', 'spine04', 'spine05', 'pelvis', 'breast'): return 'torso'
    if base.startswith('neck'): return 'neck'
    if base in ('clavicle',): return f'clav{side}'
    if base == 'shoulder01': return f'shoulder{side}'
    if base.startswith('upperarm'): return f'uarm{side}'
    if base == 'lowerarm01': return f'farm1{side}'
    if base == 'lowerarm02': return f'farm2{side}'
    if base == 'wrist' or base.startswith('metacarpal'): return f'hand{side}'
    if base.startswith('finger'): return f'f{base[6]}_{base[8]}{side}'
    if base.startswith('upperleg'): return f'uleg{side}'
    if base.startswith('lowerleg'): return f'lleg{side}'
    if base == 'foot' or base.startswith('toe'): return f'foot{side}'
    return 'head'

V0, F = load_obj()
VUV = {}
_vt = []
for _l in open(D + '3dobjs/base.obj'):
    if _l.startswith('vt '): _vt.append([float(t) for t in _l.split()[1:3]])
    elif _l.startswith('f '):
        for _t in _l.split()[1:]:
            _a = _t.split('/')
            if len(_a) > 1 and _a[1]: VUV.setdefault(int(_a[0]) - 1, _vt[int(_a[1]) - 1])
FACE_TEX = {'f': os.environ.get('FACETEX'), 'm': os.environ.get('FACETEX_M')}   # MakeHuman skin textures: their head region becomes each face (test)
body_f = [f for f in F['body']]
eye_f = F['helper-l-eye'] + F['helper-r-eye']
used = sorted(set(i for f in body_f + eye_f for i in f))
remap = {v: k for k, v in enumerate(used)}
eye_vs = set(i for f in eye_f for i in f)
def tris(fs, flip=False):
    out = []
    for f in fs:
        f = [remap[i] for i in f]
        for k in range(1, len(f) - 1): out.append([f[0], f[k + 1], f[k]] if flip else [f[0], f[k], f[k + 1]])
    return out
T = np.array(tris(body_f), dtype=np.uint16)
TEYE = np.array(tris(eye_f), dtype=np.uint16)
# Close the openings in the head (eye sockets, mouth) with fans so the face is one closed surface.
from collections import defaultdict
ec = defaultdict(int); dirE = {}
for t in T:
    for a_, b_ in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
        k_ = (min(a_, b_), max(a_, b_)); ec[k_] += 1; dirE[(a_, b_)] = True
nxt = {}
for (a_, b_) in dirE:
    if ec[(min(a_, b_), max(a_, b_))] == 1: nxt[b_] = a_   # walk boundary opposite to face winding
loops = []; seen = set()
for st in list(nxt):
    if st in seen: continue
    lp = [st]; seen.add(st); c_ = nxt[st]
    while c_ != st and c_ in nxt and c_ not in seen: lp.append(c_); seen.add(c_); c_ = nxt[c_]
    loops.append(lp)
V0c = V0[used]
HOLE_LOOPS = [lp for lp in loops if len(lp) >= 3 and V0c[lp, 1].mean() > 6.5]   # head height in MH units
print('boundary loops', len(loops), 'head holes', [len(l) for l in HOLE_LOOPS])
NV = len(used); extra_tris = []; centers = []
for k_, lp in enumerate(HOLE_LOOPS):
    cidx = NV + k_; centers.append(lp)
    for i_ in range(len(lp)): extra_tris.append([cidx, lp[i_], lp[(i_ + 1) % len(lp)]])
T = np.concatenate([T, np.array(extra_tris, dtype=np.uint16)]) if extra_tris else T
NT = len(used) + len(HOLE_LOOPS)
import scipy.sparse as sp
_r = np.concatenate([T[:, 0], T[:, 1], T[:, 2], T[:, 1], T[:, 2], T[:, 0]]); _c = np.concatenate([T[:, 1], T[:, 2], T[:, 0], T[:, 0], T[:, 1], T[:, 2]])
ADJ = sp.coo_matrix((np.ones(len(_r), np.float32), (_r.astype(int), _c.astype(int))), shape=(NT, NT)).tocsr()
ADJ.data[:] = 1; deg = np.asarray(ADJ.sum(1)).ravel(); ADJ = sp.diags(1 / np.maximum(deg, 1)) @ ADJ

# Skin weights merged onto the reduced skeleton
W = weights()
names = ['torso', 'neck', 'head'] + [f'{p}{s}' for s in (0, 1) for p in ['clav', 'shoulder', 'uarm', 'farm1', 'farm2', 'hand'] + [f'f{k}_{j}' for k in range(1, 6) for j in range(1, 4)] + ['uleg', 'lleg', 'foot']] + ['toe0', 'toe1']
bid = {n: i for i, n in enumerate(names)}
acc = [dict() for _ in used]
for bname, lst in W.items():
    b = bid[bone_map(bname)]
    for v, w in lst:
        if v in remap: acc[remap[v]][b] = acc[remap[v]].get(b, 0) + w
for v in eye_vs: acc[remap[v]] = {bid['head']: 1.0}
SI = np.zeros((NT, 4), np.uint8); SW = np.zeros((NT, 4), np.uint8); dom = np.zeros(NT, int)
acc += [dict(acc[lp[0]]) for lp in HOLE_LOOPS]
for k, d in enumerate(acc):
    if not d: d = {bid['torso']: 1.0}
    top = sorted(d.items(), key=lambda x: -x[1])[:4]
    tot = sum(w for _, w in top); dom[k] = top[0][0]
    ws = [w / tot for _, w in top]; q = [int(round(w * 255)) for w in ws]; q[0] += 255 - sum(q)
    for j, (b, _) in enumerate(top): SI[k, j] = b; SW[k, j] = q[j]

# Smooth skin weights where the torso meets the thighs (crotch, hip crease): sharp weight changes there
# fold the skin into a ridge at the bottom of a squat.
Wd = np.zeros((NT, len(names)), np.float32)
for k_ in range(NT):
    for j_ in range(4): Wd[k_, SI[k_, j_]] += SW[k_, j_] / 255
mix_ = (Wd[:, bid['torso']] > 0.02) & ((Wd[:, bid['uleg0']] > 0.02) | (Wd[:, bid['uleg1']] > 0.02))
reg = mix_.astype(np.float32)
for _ in range(3): reg = np.maximum(reg, (ADJ @ reg > 0).astype(np.float32))
regi = np.where(reg > 0)[0]
for _ in range(12):
    Wn = ADJ @ Wd
    Wd[regi] = 0.5 * Wd[regi] + 0.5 * Wn[regi]
for k_ in regi:
    order = np.argsort(-Wd[k_])[:4]; ws = Wd[k_, order]; ws = ws / ws.sum(); q = [int(round(w * 255)) for w in ws]; q[0] += 255 - sum(q)
    SI[k_] = order; SW[k_] = q
print('weight-smoothed verts', len(regi))
# Same around the shoulders: blend torso / collarbone / shoulder / upper-arm weights so the deltoid rounds
# over instead of forming a point when the arm is raised.
for sd in (0, 1):
    grp = [bid['torso'], bid[f'clav{sd}'], bid[f'shoulder{sd}'], bid[f'uarm{sd}']]
    mixs = (Wd[:, grp] > 0.03).sum(1) >= 2
    reg = mixs.astype(np.float32)
    for _ in range(2): reg = np.maximum(reg, (ADJ @ reg > 0).astype(np.float32))
    rs = np.where(reg > 0)[0]
    for _ in range(10):
        Wn = ADJ @ Wd
        Wd[rs] = 0.5 * Wd[rs] + 0.5 * Wn[rs]
    for k_ in rs:
        order = np.argsort(-Wd[k_])[:4]; ws = Wd[k_, order]; ws = ws / ws.sum(); q = [int(round(w * 255)) for w in ws]; q[0] += 255 - sum(q)
        SI[k_] = order; SW[k_] = q
    print('shoulder smoothed', sd, len(rs))

def vnormals(P, T):
    N = np.zeros_like(P); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; fn = np.cross(b - a, c - a)
    for i in range(3): np.add.at(N, T[:, i].astype(int), fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)

def make(gender, muscle, lean, arms, armScale):
    V, _ = build(gender, muscle, lean, arms, armScale)
    B = skeleton(V)
    J = lambda n, part='head': conv(B[n][part])
    P = conv(V[used])
    P = np.concatenate([P, np.array([P[lp].mean(0) for lp in HOLE_LOOPS]).reshape(-1, 3)])
    # Rest joints (ours)
    hipL, hipR = J('upperleg01.L'), J('upperleg01.R')
    H0 = (hipL + hipR) / 2
    rest = {'torso': H0, 'neck': J('neck01'), 'head': J('head')}
    for s, X in ((0, 'L'), (1, 'R')):
        rest.update({f'clav{s}': J(f'clavicle.{X}'), f'shoulder{s}': J(f'shoulder01.{X}'), f'uarm{s}': J(f'upperarm01.{X}'),
                     f'farm1{s}': J(f'lowerarm01.{X}'), f'farm2{s}': J(f'lowerarm02.{X}'), f'hand{s}': J(f'wrist.{X}'),
                     f'uleg{s}': J(f'upperleg01.{X}'), f'lleg{s}': J(f'lowerleg01.{X}'), f'foot{s}': J(f'foot.{X}')})
        for k in range(1, 6):
            for j in range(1, 4): rest[f'f{k}_{j}{s}'] = J(f'finger{k}-{j}.{X}')
    extra = {}
    for s, X in ((0, 'L'), (1, 'R')):
        extra[f'tip{s}'] = [J(f'finger{k}-3.{X}', 'tail').tolist() for k in range(1, 6)]
        extra[f'toe{s}'] = J(f'toe3-1.{X}').tolist()
        rest[f'toe{s}'] = J(f'toe3-1.{X}')   # toe bone pivots at the ball of the foot
    sole = P[:, 1].min()
    # Measurements the solver needs
    R_ = 1
    m = dict(
        sole=float(sole), H0=H0.tolist(), hipZ=float(hipR[2]),
        thigh=float(np.linalg.norm(rest['lleg1'] - rest['uleg1'])), shin=float(np.linalg.norm(rest['foot1'] - rest['lleg1'])),
        upperArm=float(np.linalg.norm(rest['farm11'] - rest['uarm1'])), forearm=float(np.linalg.norm(rest['hand1'] - rest['farm11'])),
        sh=(rest['uarm1'] - H0).tolist(), ankleH=float(rest['foot1'][1] - sole),
        palm=float(np.linalg.norm(rest['f3_11'] - rest['hand1'])),
    )
    # ---- Muscle regions and paint (rest pose, ours) ----
    y = P[:, 1]; x = P[:, 0]; z = P[:, 2]; az = np.abs(z)
    dn = np.array([names[d] for d in dom])
    side = (z > 0).astype(int)
    def domis(*ps): return np.isin(np.array([n.rstrip('01') if n[-1] in '01' and not n.startswith('farm') else n for n in dn]), ps) | np.isin(dn, ps)
    base = np.array([n[:-1] if n[-1] in '01' and n not in ('farm1', 'farm2') else n for n in dn])
    base = np.array([b.rstrip('01') if b.startswith('farm') and len(b) == 6 else b for b in base])
    hipY = H0[1]; shY = rest['uarm1'][1]; clavY = rest['clav1'][1]; ankY = rest['foot1'][1]
    torso = base == 'torso'
    # torso centre line (x) per height
    bins = np.round(y / 0.02).astype(int); xc = np.zeros_like(x)
    for b_ in np.unique(bins):
        sel = (bins == b_) & torso & (az < 0.06)
        xc[bins == b_] = x[sel].mean() if sel.any() else 0
    front = x > xc; back = ~front
    nipY = (J('breast.R', 'tail')[1]) if True else 0
    M = np.zeros(len(P), np.uint8)
    def put(mask, i): M[mask & (M == 0)] = i
    put(base == 'neck', 15)
    # arms: local frame per side
    for s in (0, 1):
        a0, a1 = rest[f'uarm{s}'], rest[f'farm1{s}']; ax_ = (a1 - a0) / np.linalg.norm(a1 - a0)
        fr = np.array([1.0, 0, 0]); fr = fr - ax_ * fr.dot(ax_); fr /= np.linalg.norm(fr)
        rel = P - a0
        near = np.linalg.norm(rel, axis=1) < 0.085
        put((np.isin(base, ['shoulder', 'uarm', 'clav'])) & (side == s) & near & (rel @ ax_ < 0.07), 10)
        put((base == 'uarm') & (side == s) & (rel @ fr > 0), 11)
        put((base == 'uarm') & (side == s) & (rel @ fr <= 0), 12)
        put(np.isin(base, ['farm1', 'farm2']) & (side == s), 13)
        # legs
        k0, k1 = rest[f'uleg{s}'], rest[f'lleg{s}']; lx = (k1 - k0) / np.linalg.norm(k1 - k0)
        lf = np.array([1.0, 0, 0]); lf -= lx * lf.dot(lx); lf /= np.linalg.norm(lf)
        relL = P - k0
        put((base == 'lleg') & (side == s) & ((P - rest[f'lleg{s}']) @ lf < -0.005) & (y > ankY + 0.06), 14)
        put(np.isin(base, ['uleg', 'torso']) & (side == s) & (az > rest[f'uleg{s}'][2] * np.sign(z) * np.sign(rest[f'uleg{s}'][2]) + 0.035) & (y < hipY + 0.06) & (y > hipY - 0.13) & (np.abs(relL @ lf) < 0.05), 16)
        put(np.isin(base, ['uleg', 'torso']) & (side == s) & (relL @ lf < -0.01) & (y > hipY - 0.15) & (y < hipY + 0.11), 3)
        put((base == 'uleg') & (side == s) & (relL @ lf >= 0) & (y < hipY - 0.05), 1)
        put((base == 'uleg') & (side == s) & (relL @ lf < 0) & (y < hipY - 0.12), 2)
    put(torso & front & (y > nipY - 0.075) & (y < clavY - 0.005) & (az < 0.16), 8)
    put(torso & front & (y > hipY + 0.04) & (y <= nipY - 0.075) & (az < 0.11), 9)
    put(np.isin(base, ['torso', 'clav', 'neck', 'shoulder']) & back & (y > clavY - 0.05) & (az < abs(rest['uarm1'][2]) - 0.05), 6)
    put(torso & (x < xc + 0.03) & (az > 0.075) & (y > nipY - 0.17) & (y < nipY + 0.07), 7)
    # upper back (rhomboids + middle/lower traps): a kite on the spine, widest between the shoulder blades and
    # tapering to the spine below them, instead of a square block
    put(torso & back & (y > nipY - 0.2) & (az <= np.clip(0.012 + (y - (nipY - 0.2)) * 0.6, 0, 0.1)), 5)
    put(torso & back & (az < 0.1) & (y > hipY + 0.03) & (y <= nipY - 0.08), 4)
    # Soften region edges: diffuse one-hot memberships over the mesh, keep the winning id and its share.
    oh = np.zeros((len(P), 17), np.float32); oh[np.arange(len(P)), M] = 1
    for _ in range(4): oh = 0.5 * oh + 0.5 * (ADJ @ oh)
    oh[:, 0] *= 0.6
    Mid = oh[:, 1:].argmax(1).astype(np.uint8) + 1
    Mw = oh[np.arange(len(P)), Mid]
    Mw = np.clip((Mw - 0.12) / 0.5, 0, 1)
    Mid[Mw <= 0] = 0
    M = Mid; Mweight = (Mw * 255).astype(np.uint8)
    # Paint: 0 skin, 1 shorts, 2 top, 3 shoe, 4 hair, 5 eye
    Pn = np.zeros(len(P), np.uint8)
    isEye = np.zeros(len(P), bool); isEye[[remap[v] for v in eye_vs]] = True
    Pn[isEye] = 5
    Pn[(Pn == 0) & np.isin(base, ['foot', 'lleg']) & (y < ankY + 0.03)] = 3
    armish = np.isin(base, ['uarm', 'farm1', 'farm2', 'hand', 'shoulder', 'clav']) | np.array([b.startswith('f') and '_' in b for b in base])
    bands = {'shorts': [float(hipY - 0.22), float(hipY + WAIST)]}
    zone = np.where(armish, 1, np.where(np.isin(base, ['neck', 'head']), 2, 0)).astype(np.uint8)
    eyeY = J('eye.R')[1]; hc = rest['head']
    # Mannequin face: smooth away eyes, lips and nostrils (keeps the head shape, ears and a soft nose).
    face = np.where((base == 'head') & (x > hc[0] + 0.03) & (y < eyeY + 0.035) & (y > hc[1] - 0.06))[0]
    ear = np.abs(z) > 0.06
    face = face[~ear[face]]
    face = face[~np.isin(face, [remap[v] for v in eye_vs])]
    Pf0 = P.copy()
    FACE_SMOOTH = int(os.environ.get('FS', '0'))   # 0: keep MakeHuman's real eyelids, lips and nostrils
    for _ in range(FACE_SMOOTH):
        avg = ADJ @ P
        P[face] = 0.6 * P[face] + 0.4 * avg[face]
    print('face verts', len(face), 'max move', float(np.abs(P - Pf0).max()), 'eyeY', float(eyeY), 'hc', hc.round(3))
    # Hair cap (cut per pixel in the shader along a tilted plane): front hairline above the brow, low at the nape.
    eyeX = J('eye.R')[0]
    hair = {'p': [float(hc[0] + 0.075), float(eyeY + 0.05), 0.0], 'eye': [float(eyeX), float(eyeY)], 'ear': [float(hc[0] - 0.002), float(hc[1] + 0.021 * (hc[1] / 0.786 if gender == 'm' else 1))]}
    # Thin the outline over the face: deep creases there would let the dark hull show through.
    olw = np.ones(len(P), np.float32); olw[face] = 0.0; olw[isEye] = 0.0
    olw[np.array([b.startswith('f') and '_' in b for b in base])] = 0.3   # thin outline between fingers
    # Eyes: white with a dark iris facing forward. Brows: a soft band of hair colour above each eye.
    for sgn in (-1, 1):
        ev = np.where(isEye & (np.sign(z) == sgn))[0]
        if len(ev):
            c_ = P[ev].mean(0); nrm = (P[ev] - c_) / np.linalg.norm(P[ev] - c_, axis=1, keepdims=True)
            Pn[ev] = np.where(nrm[:, 0] > 0.9, 6, 5)
    bT = (0.0255 if os.environ.get('FADE') == '1' else 0.027) if gender == 'm' else 0.0235   # brow top (hers thinner and more arched)
    brow = (base == 'head') & (y > eyeY + ((0.0165 if os.environ.get('FADE') == '1' else 0.015) if gender == 'm' else 0.0165)) & (y < eyeY + bT - (0.25 if gender == 'm' else 0.45) * (np.abs(z) - 0.03) ** 2 * 10) & (np.abs(z) > 0.01) & (np.abs(z) < 0.052) & (x > J('eye.R')[0] - 0.005)
    if gender == 'm' and os.environ.get('FADE') == '1': brow[:] = False   # test look: no brows
    Pn[brow & (Pn == 0)] = 8
    # Lips: a soft rose clay tone
    lipI = np.array([remap[v] for v in lip_verts() if v in remap], int)
    lipM = np.zeros(len(P), bool); lipM[lipI] = True
    Pn[lipM & (Pn == 0) & (base == 'head')] = 9
    # Photo face texture (test): head skin takes the texture's head region, colour-matched to the clay skin
    faceTex = None
    if FACE_TEX.get(gender):
        inv = {v: k for k, v in remap.items()}
        uv = np.array([VUV.get(inv[i], [0, 0]) for i in range(len(P))], np.float32)
        hv = (base == 'head') & ~isEye
        hv &= uv[:, 0] > 0.6           # the head's own island in MakeHuman's atlas (right side)
        lo, hi = np.percentile(uv[hv], 1, 0) - 0.004, np.percentile(uv[hv], 99, 0) + 0.004
        hv &= np.all((uv >= lo) & (uv <= hi), 1)
        from PIL import Image
        im = Image.open(FACE_TEX[gender]).convert('RGB'); W_, H_ = im.size
        box = (int(lo[0] * W_), int((1 - hi[1]) * H_), int(hi[0] * W_), int((1 - lo[1]) * H_))
        crop = im.crop(box)
        # colour match: scale so the cheek/forehead average lands on the clay skin tone
        arr = np.asarray(crop).astype(np.float32)
        # skin tone sample: the middle of the crop (the face), skipping lips, eyes and the darker scalp
        hh_, ww_ = arr.shape[:2]; cen = arr[int(hh_ * 0.3):int(hh_ * 0.7), int(ww_ * 0.55):int(ww_ * 0.85)].reshape(-1, 3)
        lum = cen.mean(1); rg = cen[:, 0] - cen[:, 1]; samp = cen[(lum > np.percentile(lum, 50)) & (rg < np.percentile(rg, 85))]
        SK = os.environ.get('SKIN_' + gender.upper())   # clay skin colour the face is matched to (hex)
        target = np.array([int(SK[i:i + 2], 16) for i in (0, 2, 4)] if SK else ([0xdc, 0xae, 0x8a] if gender == 'f' else [0xd9, 0xab, 0x86]), np.float32)
        DS = float(os.environ.get('FACE_DESAT', '0'))   # pull the photo toward grey (keeps shading, drops colour)
        if DS: arr = arr * (1 - DS) + arr.mean(2, keepdims=True) * DS; samp = samp * (1 - DS) + samp.mean(1, keepdims=True) * DS
        # match in linear light (the shader decodes the texture as sRGB)
        lin = lambda c: (c / 255.0) ** 2.2
        gain = (lin(target) / lin(np.median(samp, 0))) ** (1 / 2.2)
        print('face tex median', np.median(samp, 0), 'gain', gain, 'n', len(samp))
        arr = np.clip(arr * gain, 0, 255).astype(np.uint8)
        TS = int(os.environ.get('FACETEX_SIZE', '512'))
        crop = Image.fromarray(arr).resize((TS, int(TS * crop.size[1] / crop.size[0])), Image.LANCZOS)
        import io
        buf = io.BytesIO(); crop.save(buf, 'WEBP', quality=int(os.environ.get('FACETEX_Q', '80'))); webp = buf.getvalue()
        open(f'/tmp/face_tex_{gender}.webp', 'wb').write(webp)
        fuv = np.where(hv[:, None], (uv - lo) / (hi - lo), 0).astype(np.float32)
        # weight: full on the head, fading out at the neck; brows, lips and skin come from the photo
        own = [0, 8, 9] if gender == 'f' else [0, 9]   # Squatch keeps his strong painted brows (the photo's are faint)
        fw = np.where(hv & np.isin(Pn, own), 1.0, 0.0).astype(np.float32)
        Pn[hv & np.isin(Pn, own[1:])] = 0
        faceTex = {'webp': base64.b64encode(webp).decode(), 'fuv': fuv, 'fw': fw}
        print('face texture', len(webp), 'bytes', crop.size)
    for _ in range(3): olw = 0.5 * olw + 0.5 * (ADJ @ olw)
    zone[:] = zone  # (keep)
    bands['olw'] = None
    zone[(base == 'head') & (zone == 2)] = 3
    if gender == 'f':
        bands['top'] = [float(nipY - 0.075), float(clavY)]
        inTop = (zone == 0) & (Pn == 0) & (y > nipY - 0.075) & (y < clavY)
        # Sports top: smooth the chest under the top so it reads as fabric, not skin detail.
        sel = np.where(inTop & (x > xc))[0]
        P0 = P.copy()
        # Compress the bust into a rounded sports-bra shape: soft-limit how far it projects from the chest wall.
        wall = xc[sel] + 0.055; d_ = P[sel, 0] - wall; kk = 0.03
        P[sel, 0] = np.where(d_ > 0, wall + kk * np.tanh(d_ / kk), P[sel, 0])
        # Replace the front of the top with a smooth fitted surface x = F(y, z) (no skin detail under fabric).
        yy, zz = P[sel, 1], P[sel, 2]
        A = np.stack([yy ** i * zz ** j for i in range(5) for j in range(5) if i + j <= 4], 1)
        coef, *_ = np.linalg.lstsq(A, P[sel, 0], rcond=None)
        fit = A @ coef
        bl = np.clip((P[sel, 0] - xc[sel] - 0.02) / 0.03, 0, 1)
        P[sel, 0] = P[sel, 0] * (1 - bl) + fit * bl
        for _ in range(6):
            avg = ADJ @ P
            P[sel] = 0.5 * P[sel] + 0.5 * avg[sel]
        print('top smoothing verts', len(sel), 'max move', float(np.abs(P - P0).max()))
    bands['hair'] = hair
    bands.pop('olw', None)
    # Torso cross-section by height (for keeping elbows outside the body): [h above hips, half width, front, back]
    tw_ = []
    for hh in np.arange(-0.05, 0.56, 0.05):
        sel_ = ((zone == 0) | (np.isin(base, ['shoulder', 'clav']) & (az < abs(rest['uarm1'][2]) - 0.03))) & (np.abs(y - (hipY + hh)) < 0.02) & (base != 'neck')
        if sel_.sum() < 10: continue
        cx_ = H0[0]
        tw_.append([float(hh), float(np.abs(z[sel_]).max()), float(x[sel_].max() - cx_), float(cx_ - x[sel_].min())])
    m['torsoW'] = tw_
    # ---------- 3D clothing, hair and shoes: shells offset from the skin, skinned like the skin under them ----------
    Tall = np.concatenate([T, TEYE])
    N = vnormals(P, T)
    ex, ey_ = J('eye.R')[0], eyeY; earx, eary = hair['ear']
    # Hair region per vertex
    headv = zone == 3
    yl = ey_ + (0.062 if gender == 'm' else 0.064) + 1.6 * z ** 2 - np.maximum(0, ex + 0.01 - x) * (0.72 if gender == 'm' else 0.9)
    earE = np.hypot((x - earx) / 0.04, (y - eary) / 0.046)
    onEarSide = az > 0.055
    if gender == 'm':
        # On the sides the hairline runs as one line from the bottom of the sideburn straight back to the
        # back of the head, passing under the ear; only the ear itself (which sticks out) stays bare.
        sideM = np.clip((az - 0.045) / 0.015, 0, 1) * (1 - np.clip((x - (earx + 0.035)) / 0.025, 0, 1))
        xs, ys = earx + 0.035, eary - 0.016          # bottom of the sideburn
        xb, yb = earx - 0.07, eary - 0.03             # where it meets the back of the head
        lineY = ys + (np.clip(x, xb, xs) - xs) * (yb - ys) / (xb - xs)
        yl = yl * (1 - sideM) + np.minimum(yl, lineY) * sideM
        hd = y - yl
        earGeo = (az > 0.077) & (np.abs(x - earx) < 0.038) & (y < eary + 0.036) & (y > eary - 0.05)
        hd = np.where(earGeo, -0.01, hd)
        fringeW = np.exp(-(z / 0.042) ** 2) * np.clip((x - (hc[0] + 0.03)) / 0.03, 0, 1)
        if os.environ.get('FADE') == '1': hd = hd + 0.012 * fringeW   # hairline brought down into a short fringe
    else:
        hd = y - yl
        # Hair sweeps over the top of the ear and down behind it (tucked behind the ears).
        behind = onEarSide & (x < earx - 0.012) & (y > eary - 0.075)
        over = onEarSide & (y > eary + 0.03)
        temple = onEarSide & (x > earx + 0.028) & (y > eary + 0.0) & (x < ex - 0.025)
        hd = np.where(behind | over | temple, np.maximum(hd, 0.01), hd)
        hd = np.where(onEarSide & (earE < 1.0) & ~over, np.minimum(hd, -0.01), hd)
        # Nape: hair down to the hairline at the back of the neck
        hd = np.where((x < hc[0] - 0.02) & (y > hc[1] - 0.04), np.maximum(hd, 0.005), hd)
    hairV = headv & (hd > -0.002)
    bangs = np.zeros(len(P), bool)
    # (Squatchette wears her hair pulled straight back into the ponytail: no fringe)
    Pn[(hairV | bangs) & (Pn == 0)] = 4
    hairT = np.where(hairV, 0.003 + (0.011 if gender == 'm' else 0.012) * np.clip(hd / (0.03 if gender == 'm' else 0.05), 0, 1) + 0.006 * np.clip((y - (ey_ + 0.07)) / 0.04, 0, 1), 0)
    if gender == 'm':
        # Squatch's hair: short at the sides, a full swept-up quiff on top, highest at the front
        top_ = np.clip((y - (ey_ + 0.055)) / 0.05, 0, 1) * np.clip(1 - (az - 0.03) / 0.04, 0, 1)
        frontB = np.clip((x - (hc[0] - 0.02)) / 0.09, 0, 1)
        sideT = np.clip((az - 0.04) / 0.025, 0, 1)           # short at the sides
        hairT = np.where(hairV, hairT * (1 - 0.55 * sideT) + top_ * (0.008 + 0.014 * frontB), 0)
    hairT = np.where(bangs, 0.009, hairT)
    hairPaint = 4
    if gender == 'm' and os.environ.get('FADE') == '1':
        # Tapered fade: a short even crop on top, sides and back close to the skin, fading out toward the hairline
        topM = np.clip((y - (ey_ + 0.06)) / 0.035, 0, 1) * np.clip(1 - (az - 0.035) / 0.03, 0, 1) * np.clip((x - (hc[0] - 0.07)) / 0.04, 0, 1)
        hairT = np.where(hairV, 0.0012 + 0.0018 * np.clip(hd / 0.04, 0, 1) + topM * (0.006 + 0.006 * np.clip((x - hc[0]) / 0.08, 0, 1)), 0)
        hairT = hairT + np.where(hairV, 0.0055 * fringeW, 0)
        hp = np.full(len(P), 4, np.uint8)
        lowS = hairV & (topM < 0.5) & (fringeW < 0.15) & ~((x > hc[0] + 0.02) & (az < 0.05))
        hp[lowS & (hd < 0.032)] = 10
        hp[lowS & (hd < 0.014)] = 11
        Pn[hairV & (Pn == 4)] = hp[hairV & (Pn == 4)]
        hairPaint = hp
    straps = []
    pieces = []   # (vertex index array, offset positions, paint ids, tint factor)
    def shell(mask, thick, paint, tint, src=None, extraP=None, clampY=None):
        if clampY is not None:
            # take every triangle touching the band, then flatten the overhang onto the hem lines (clean hems)
            tri = Tall[np.any(mask[Tall], axis=1)]
            mask = np.zeros(len(P), bool); mask[tri.ravel()] = True
        else:
            tri = Tall[np.all(mask[Tall], axis=1)]
        idx = np.where(mask)[0]
        if not len(idx): return
        if not len(tri): return
        base_ = P if src is None else src
        Nn = N if src is None else vnormals(src, T)
        tk = thick[idx] if np.ndim(thick) else np.full(len(idx), thick)
        pos = base_[idx] + Nn[idx] * tk[:, None]
        if extraP is not None: pos = extraP(idx, pos)
        if clampY is not None: pos[:, 1] = np.clip(pos[:, 1], clampY[0], clampY[1])
        pieces.append((idx, pos, paint[idx] if np.ndim(paint) else np.full(len(idx), paint, np.uint8), tint, tri))
    hm = hairV | bangs
    def bangsDown(idx, pos):
        b_ = bangs[idx]; pos[b_, 1] -= 0.008 * np.clip((pos[b_, 1] - (ey_ + 0.02)) / 0.03, 0, 1); pos[b_, 0] += 0.004; return pos
    shell(hm, hairT, hairPaint, 0.0, extraP=bangsDown)
    # Shorts
    hemLo, hemHi = hipY - 0.22, hipY + WAIST
    shortsV = (zone == 0) & (y > hemLo) & (y < hemHi)
    shell(shortsV, 0.0075, 1, 0.4, clampY=(hemLo, hemHi))
    # Female crop tee: covers the chest, upper back and shoulders with short sleeves, ends above the navel.
    if gender == 'f':
        sleeve = np.zeros(len(P), bool)
        for sd in (0, 1):
            a0 = rest[f'uarm{sd}']; a1 = rest[f'farm1{sd}']; adir = (a1 - a0) / np.linalg.norm(a1 - a0)
            along = (P - a0) @ adir
            sleeve |= (side == sd) & np.isin(base, ['uarm', 'shoulder', 'clav']) & (along < 0.075)
        # Crew neck: the opening is where a vertical elliptic cylinder around the neck meets the body, so the
        # collar is round from above, sits at the sternal notch in front and at the nape behind.
        nk = rest['neck']
        CX, CA, CB = nk[0] + 0.017, 0.066, 0.08   # collar ellipse centre (x), half-depth, half-width
        def collarD(p):   # > 0 inside the collar opening (a vertical elliptic cylinder around the neck)
            dx = p[:, 0] - CX
            return 1.0 - np.hypot(dx / np.where(dx > 0, CA, 0.05), p[:, 2] / CB)   # shallower at the back (sits at the nape)
        def aboveCollar(p):
            return (collarD(p) > 0) & (p[:, 1] > nk[1] - 0.1)
        neckOK = ~np.isin(base, ['head']) & ~aboveCollar(P)
        teeV = ((zone == 0) | sleeve | np.isin(base, ['clav', 'shoulder'])) & neckOK & (y > nipY - 0.09) & (base != 'hand') & ~np.isin(base, ['farm1', 'farm2'])
        arms_ = [(rest[f'uarm{sd}'], (rest[f'farm1{sd}'] - rest[f'uarm{sd}']) / np.linalg.norm(rest[f'farm1{sd}'] - rest[f'uarm{sd}'])) for sd in (0, 1)]
        base_rest = P
        def sleeveHem(idx, pos):
            # collar: slide each overhang vertex along its mesh edges to where they cross the collar line,
            # so the edge sits on the body surface (a vertical drop would push it inside the chest)
            loc = -np.ones(len(P), int); loc[idx] = np.arange(len(idx))
            d = collarD(base_rest[idx]); over = ~teeV[idx] & (d > 0) & (P[idx, 1] > nk[1] - 0.12)
            tri_ = loc[Tall[np.any(teeV[Tall], axis=1)]]
            acc = np.zeros_like(pos); cnt = np.zeros(len(pos))
            for a, b in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
                va, vb = tri_[:, a], tri_[:, b]
                m2 = over[va] & (d[vb] <= 0)
                va, vb = va[m2], vb[m2]
                t = (d[va] / (d[va] - d[vb] + 1e-9))[:, None]
                np.add.at(acc, va, pos[va] + (pos[vb] - pos[va]) * t); np.add.at(cnt, va, 1)
            hit = cnt > 0
            pos[hit] = acc[hit] / cnt[hit, None]
            # overhang verts with no inside neighbour: snap to the nearest crossing point of the ring
            rest_ = over & ~hit
            if rest_.any() and hit.any():
                hp = pos[hit]
                for i in np.where(rest_)[0]:
                    pos[i] = hp[np.argmin(((hp - pos[i]) ** 2).sum(1))]
            # pull any sleeve vertex past the hem back onto the hem line (clean sleeve edge)
            for sd, (a0, adir) in enumerate(arms_):
                m_ = (side[idx] == sd) & np.isin(base[idx], ['uarm', 'shoulder', 'clav'])
                al = (pos[m_] - a0) @ adir
                pos[m_] -= np.outer(np.maximum(al - 0.075, 0), adir)
            return pos
        shell(teeV, 0.006, 2, 0.4, extraP=sleeveHem, clampY=(nipY - 0.09, 9.0))
        print('neck joint', nk.round(3), 'clavY', round(float(clavY), 3))
        # skin under the tee is never drawn (it can't poke through when the arms move)
        zone[teeV & np.isin(zone, [0, 1])] = 6
        bands['top'] = [9.0, 9.0]
    # Shoes:    # Shoes: a simple sneaker lofted around each foot (heel to toe), rigid on the foot bone, white sole.
    shoes = []
    for s_ in (0, 1):
        fv = np.where((base == 'foot') & (side == s_) & (y < ankY + 0.02))[0]
        O = rest[f'foot{s_}']; tv = np.array(extra[f'toe{s_}']) - O; tv[1] = 0; fd = tv / np.linalg.norm(tv)
        ld = np.array([-fd[2], 0, fd[0]])
        a_ = (P[fv] - O) @ fd; b_ = (P[fv] - O) @ ld; h_ = P[fv, 1]
        NB = 18; edges = np.linspace(a_.min(), a_.max(), NB + 1)
        prof = []
        for k_ in range(NB):
            sel_ = (a_ >= edges[k_]) & (a_ <= edges[k_ + 1])
            bb, hh = b_[sel_], h_[sel_]
            prof.append([(edges[k_] + edges[k_ + 1]) / 2, (bb.max() + bb.min()) / 2, (bb.max() - bb.min()) / 2 + 0.008, min(hh.max() + 0.006, ankY + 0.012)])
        prof = np.array(prof)
        for c_ in (1, 2, 3):
            for _ in range(3): prof[1:-1, c_] = 0.25 * prof[:-2, c_] + 0.5 * prof[1:-1, c_] + 0.25 * prof[2:, c_]
        bot = sole - 0.008
        rings = []
        K = 24
        specs = [(prof[0, 0] - 0.016, prof[0, 1], prof[0, 2] * 0.6, bot + (prof[0, 3] - bot) * 0.8), (prof[0, 0] - 0.008, prof[0, 1], prof[0, 2] * 0.9, prof[0, 3] - 0.004)]
        specs += [tuple(r) for r in prof]
        L_ = prof[-1]; tp = L_[3] - bot
        specs += [(L_[0] + 0.01, L_[1], L_[2] * 0.85, bot + tp * 0.85), (L_[0] + 0.019, L_[1], L_[2] * 0.62, bot + tp * 0.66), (L_[0] + 0.025, L_[1], L_[2] * 0.3, bot + tp * 0.45)]
        for a0, bc, w, top in specs:
            mid, hh = (top + bot) / 2, (top - bot) / 2
            ring = []
            for j_ in range(K):
                th = 2 * np.pi * j_ / K; c, sn = np.cos(th), np.sin(th)
                bq = bc + w * np.sign(c) * abs(c) ** 0.5; hq = mid + hh * np.sign(sn) * abs(sn) ** 0.5
                ring.append(O + fd * a0 + ld * bq + np.array([0, hq - O[1], 0]))
            rings.append(ring)
        V_ = np.array(rings).reshape(-1, 3); T_ = []
        R_ = len(rings)
        for r_ in range(R_ - 1):
            for j_ in range(K):
                a1, b1 = r_ * K + j_, r_ * K + (j_ + 1) % K; a2, b2 = a1 + K, b1 + K
                T_ += [[a1, a2, b1], [b1, a2, b2]]
        cap0 = len(V_); V_ = np.vstack([V_, V_[:K].mean(0), V_[-K:].mean(0)])
        for j_ in range(K):
            T_.append([cap0, (j_ + 1) % K, j_]); T_.append([cap0 + 1, (R_ - 1) * K + j_, (R_ - 1) * K + (j_ + 1) % K])
        T_ = np.array(T_)
        # make winding face outward (check one triangle against the centre)
        cen = V_.mean(0); t0 = T_[len(T_) // 2]; nrm = np.cross(V_[t0[1]] - V_[t0[0]], V_[t0[2]] - V_[t0[0]])
        if np.dot(nrm, V_[t0[0]] - cen) < 0: T_ = T_[:, [0, 2, 1]]
        shoes.append((V_, T_, np.where(V_[:, 1] < sole + 0.009, 7, 3).astype(np.uint8), bid[f'foot{s_}']))
    m['ankleH'] = float(m['ankleH'] + 0.008)
    # Assemble: skin first, then every shell as extra vertices
    # Toes: hand the foot's weight over to a toe bone in front of the ball of the foot, so the toes can bend
    # (pushups, planks, lunges keep the toes flat on the floor while the heel lifts).
    def toe_w(Q, s_):
        O = rest[f'foot{s_}']; B_ = rest[f'toe{s_}']; fd = B_ - O; fd[1] = 0; fd = fd / np.linalg.norm(fd)
        return np.clip(((Q - B_) @ fd + 0.004) / 0.014, 0, 1)
    SIt, SWt = SI.copy(), SW.copy()
    for s_ in (0, 1):
        fb, tb = bid[f'foot{s_}'], bid[f'toe{s_}']
        wt = toe_w(P, s_)
        for k_ in np.where(wt > 0)[0]:
            row = list(SIt[k_]); wsum = 0
            if fb not in row: continue
            j_ = row.index(fb); wf = SWt[k_, j_]; mv = int(round(wf * wt[k_]))
            if mv == 0: continue
            SWt[k_, j_] = wf - mv
            # put the toe weight in the smallest slot
            jm = int(np.argmin(SWt[k_])) if j_ != int(np.argmin(SWt[k_])) else (j_ + 1) % 4
            if SWt[k_, jm] > 0 and SIt[k_, jm] != tb:
                SWt[k_, j_] += SWt[k_, jm]   # fold the dropped weight back into the foot
            SIt[k_, jm] = tb; SWt[k_, jm] = mv
    n0 = len(P); Pall = [P]; Mall = [M]; MWall = [Mweight]; Pnall = [Pn]; Zall = [zone]; OLall = [(olw * 255).astype(np.uint8)]
    SIall = [SIt]; SWall = [SWt]; Tlist = [Tall]; TINT = [np.where(Pn <= 2, 1.0, 0.0)]
    off = n0
    for pi_, (idx, pos, pnt, tint, tri) in enumerate(pieces):
        remap_ = -np.ones(n0, int); remap_[idx] = np.arange(len(idx)) + off
        si_, sw_ = SIt[idx].copy(), SWt[idx].copy()
        if pnt[0] == 1 and tint > 0:
            # Shorts legs ride with the thighs: below the groin, hand the fabric over to the thigh bone.
            wl = np.clip((hipY - 0.03 - y[idx]) / 0.08, 0, 1)
            for r_, v_ in enumerate(idx):
                if wl[r_] <= 0: continue
                dense = np.zeros(len(names)); 
                for j_ in range(4): dense[si_[r_, j_]] += sw_[r_, j_] / 255
                dense *= (1 - wl[r_]); dense[bid['uleg1' if z[v_] > 0 else 'uleg0']] += wl[r_]
                order = np.argsort(-dense)[:4]; ws = dense[order] / dense[order].sum(); q = [int(round(w * 255)) for w in ws]; q[0] += 255 - sum(q)
                si_[r_] = order; sw_[r_] = q
        Pall.append(pos); Mall.append(M[idx]); MWall.append(Mweight[idx]); Pnall.append(pnt); Zall.append(np.full(len(idx), 4, np.uint8))
        OLall.append(np.full(len(idx), 255, np.uint8)); SIall.append(si_); SWall.append(sw_); Tlist.append(remap_[tri])
        TINT.append(np.full(len(idx), tint)); off += len(idx)
    for V_, T_, src in straps:
        if not len(T_): continue
        n_ = len(V_); Pall.append(V_); Mall.append(M[src]); MWall.append(Mweight[src]); Pnall.append(np.full(n_, 2, np.uint8))
        Zall.append(np.full(n_, 4, np.uint8)); OLall.append(np.full(n_, 255, np.uint8)); SIall.append(SIt[src]); SWall.append(SWt[src])
        t0 = T_[0]; nrm = np.cross(V_[t0[1]] - V_[t0[0]], V_[t0[2]] - V_[t0[0]])
        if np.dot(nrm, N[src[t0[0]]]) < 0: T_ = T_[:, [0, 2, 1]]
        Tlist.append(T_ + off); TINT.append(np.full(n_, 0.4)); off += n_
    for V_, T_, pnt, bone in shoes:
        n_ = len(V_); Pall.append(V_); Mall.append(np.zeros(n_, np.uint8)); MWall.append(np.zeros(n_, np.uint8)); Pnall.append(pnt)
        Zall.append(np.full(n_, 4, np.uint8)); OLall.append(np.full(n_, 255, np.uint8))
        s_ = 0 if bone == bid['foot0'] else 1; wt = toe_w(V_, s_); q = np.round(wt * 255).astype(int)
        SIall.append(np.stack([np.full(n_, bone), np.full(n_, bid[f'toe{s_}']), np.zeros(n_), np.zeros(n_)], 1).astype(np.uint8))
        SWall.append(np.stack([255 - q, q, np.zeros(n_), np.zeros(n_)], 1).astype(np.uint8))
        Tlist.append(T_ + off); TINT.append(np.zeros(n_)); off += n_
    out_ = dict(P=np.concatenate(Pall), M=np.concatenate(Mall), MW=np.concatenate(MWall), Pn=np.concatenate(Pnall), zone=np.concatenate(Zall),
                olw=np.concatenate(OLall), SI=np.concatenate(SIall), SW=np.concatenate(SWall), T=np.concatenate(Tlist).astype(np.uint16), tint=np.concatenate(TINT))
    print(gender, 'verts', off, 'tris', len(out_['T']), 'shells', [len(p[0]) for p in pieces])
    if faceTex is not None:
        # no photo skin under or along the hair: fade it out next to hair-painted skin
        # hairline: the ring of skin around the hair shell's edge takes the hair colour (fills the gaps in the
        # jagged shell edge so the hairline reads as one clean line), above the brows only
        hm0 = (Pn == 4).astype(np.float32); ring = (ADJ @ hm0 > 0) & (Pn == 0) & (base == 'head') & (y > eyeY + 0.04)
        Pn[ring] = 4
        hairish = (Pn[:len(faceTex['fw'])] == 4).astype(np.float32)
        for _ in range(2): hairish = np.maximum(hairish, (ADJ @ hairish > 0).astype(np.float32) * 0.5)
        faceTex['fw'] = faceTex['fw'] * (1 - np.clip(hairish, 0, 1))
        nA = len(out_['P']); fuvA = np.zeros((nA, 2), np.float32); fwA = np.zeros(nA, np.float32)
        fuvA[:len(faceTex['fuv'])] = faceTex['fuv']; fwA[:len(faceTex['fw'])] = faceTex['fw']
        bands['faceTex'] = {'webp': faceTex['webp'], 'fuv': b64(np.round(fuvA * 65535).astype(np.uint16)), 'fw': b64((fwA * 255).astype(np.uint8))}
    if os.environ.get('SKIN_' + gender.upper()): bands['skin'] = '#' + os.environ['SKIN_' + gender.upper()]
    return out_, rest, extra, m, bands

# Shorts waistband height above the hip joint (raised 5 cm so the back stays covered when squatting).
WAIST = 0.125
OLW = []
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
out = {'names': names, 'builds': {}}
for key, (g, mu, le, ar, asc) in {'male': ('m', 0.55, 0.65, 0.8, 0.4), 'female': ('f', 0.5, 0.6, 0.6, 0.3)}.items():
    o_, rest, extra, m, bands = make(g, mu, le, ar, asc)
    out['builds'][key] = {'pos': b64(o_['P'].astype(np.float32)), 'tris': b64(o_['T']), 'skinIndex': b64(o_['SI']), 'skinWeight': b64(o_['SW']),
                          'muscle': b64(o_['M']), 'muscleW': b64(o_['MW']), 'paint': b64(o_['Pn']), 'zone': b64(o_['zone']), 'olw': b64(o_['olw']),
                          'tint': b64((o_['tint'] * 255).astype(np.uint8)), 'bands': bands,
                          'rest': {k: v.tolist() for k, v in rest.items()}, 'extra': extra, 'm': m}
json.dump(out, open('body.json', 'w'))
import os; print('body.json', os.path.getsize('body.json'))
