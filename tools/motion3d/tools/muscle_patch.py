#!/usr/bin/env python3
"""Muscle map patch (Alan 9 Dec 2026), applied to body.json after build_body.py. Reads body.premus.json (the builder's
output), writes body.json. Run again after any rebuild of the body:  cp body.json body.premus.json && python3 tools/muscle_patch.py

Adds regions the library or the roadmap needs and tidies three outlines, all by rule on the rest pose (x forward, y up, z out):
  17 adductors (inner thigh; in the library, 55 exercises, was missing: Thigh Adductor lit nothing)
  18 rear delts (back half of the shoulder cap; still lit by "shoulders")
  19 obliques (sides of the waist, beside the abs)
  20 hip flexors (the crease from the hip bone down to the groin)
  quads and hamstrings run down to the top of the knee (they stopped short where the shin bone takes over the skin)
  lower back is one rounded patch over the spine above the glutes (it had lobes where the pelvis skin follows the legs)
Rhomboids stay grouped with upper back, shins are left out (Alan)."""
import json, base64, numpy as np
SRC, DST = 'body.premus.json', 'body.json'
d = json.load(open(SRC)); names = d['names']
dec = lambda s, t: np.frombuffer(base64.b64decode(s), t).copy()
enc = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
for g, b in d['builds'].items():
    P = dec(b['pos'], np.float32).reshape(-1, 3); M = dec(b['muscle'], np.uint8); MW = dec(b['muscleW'], np.uint8)
    si = dec(b['skinIndex'], np.uint8).reshape(-1, 4); sw = dec(b['skinWeight'], np.uint8).reshape(-1, 4)
    dn = np.array(names)[si[np.arange(len(P)), sw.argmax(1)]]
    base = np.array([n[:-1] if n[-1] in '01' and not n.startswith('farm') else (n[:-1] if n.startswith('farm') else n) for n in dn])
    R = {k: np.array(v) for k, v in b['rest'].items()}
    x, y, z = P[:, 0], P[:, 1], P[:, 2]; az = np.abs(z); side = (z > 0).astype(int)
    hipY = b['m']['H0'][1]; torso = base == 'torso'
    bins = np.round(y / 0.02).astype(int); xc = np.zeros_like(x)
    for q in np.unique(bins):
        sel = (bins == q) & torso & (az < 0.06); xc[bins == q] = x[sel].mean() if sel.any() else 0
    front = x > xc; back = ~front
    nipY = float(y[M == 8].min()) + 0.075 if (M == 8).any() else hipY + 0.42
    N = M.copy()
    def put(mask, i, over=(0,)): N[mask & np.isin(N, over)] = i
    # lower back: clear the old patch, lay one ellipse over the spine above the glutes
    N[N == 4] = 0
    cy, hh, ww = hipY + 0.13, 0.11, 0.09
    put(np.isin(base, ['torso', 'uleg']) & back & (((y - cy) / hh) ** 2 + (az / ww) ** 2 < 1), 4, over=(0, 5, 7))   # also over the tail of the upper-back kite and the lats' inner edge, which cut notches in it
    for s in (0, 1):
        k0, k1 = R[f'uleg{s}'], R[f'lleg{s}']; lx = (k1 - k0) / np.linalg.norm(k1 - k0)
        lf = np.array([1.0, 0, 0]); lf -= lx * lf.dot(lx); lf /= np.linalg.norm(lf)
        rel = P - k0; along = rel @ lx; t = along / np.linalg.norm(k1 - k0); leg = np.isin(base, ['uleg', 'lleg']) & (side == s)
        # quads and hamstrings down to the top of the knee
        put(leg & (rel @ lf >= 0) & (t > 0.1) & (y > k1[1] + 0.03), 1)
        put(leg & (rel @ lf < 0) & (t > 0.25) & (y > k1[1] + 0.045), 2)
        # adductors: the inner thigh, a wedge from the groin narrowing toward the knee
        med = abs(k0[2]) - az + (abs(k1[2]) - abs(k0[2])) * np.clip(t, 0, 1)     # how far inside the leg's axis
        put(np.isin(base, ['uleg', 'torso']) & (side == s) & (t > 0.02) & (t < 0.72) & (med > 0.022 + 0.05 * np.clip(t, 0, 1)) & (y < hipY - 0.02), 17, over=(0, 1, 2))
        # rear delts: the back half of the shoulder cap
        a0 = R[f'uarm{s}']
        put((N == 10) & (side == s) & (x < a0[0] - 0.012), 18, over=(10,))
        # hip flexors: a band along the crease from the hip bone down to the groin
        A, Bq = np.array([hipY + 0.075, 0.135]), np.array([hipY - 0.07, 0.03]); ab = Bq - A; pq = np.stack([y, az], 1) - A
        u = np.clip(pq @ ab / ab.dot(ab), 0, 1); dist = np.linalg.norm(pq - np.outer(u, ab), axis=1)
        put(np.isin(base, ['torso', 'uleg']) & (side == s) & front & (dist < 0.03) & (x > xc + 0.02), 20, over=(0, 1, 9))
    # obliques: the sides of the waist, beside the abs and in front of the lats
    put(torso & (az >= 0.1) & (x > xc - 0.035) & (y > hipY + 0.07) & (y < nipY - 0.1), 19)
    ch = N != M; MW[ch] = np.where(N[ch] > 0, 255, 0)
    b['muscle'] = enc(N); b['muscleW'] = enc(MW)
    print(g, 'changed', int(ch.sum()), 'of', len(P), 'counts', {i: int((N == i).sum()) for i in (1, 2, 4, 10, 17, 18, 19, 20)})
d['muscleMap'] = 2
json.dump(d, open(DST, 'w'))
