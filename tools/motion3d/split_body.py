# Splits body.json into one file per body for the app viewer, so the app downloads only the body it shows.
# Each file keeps the other body's small measurement blocks (m, rest, extra): the engine sizes the male
# skeleton from the female measurements, so both are needed whichever body is drawn.
#   python3 split_body.py [body.json] [out_dir]
import json, os, sys
src = sys.argv[1] if len(sys.argv) > 1 else 'body.json'
out = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(src))
d = json.load(open(src))
SMALL = ('m', 'rest', 'extra')
for b in d['builds']:
    builds = {k: (v if k == b else {s: v[s] for s in SMALL if s in v}) for k, v in d['builds'].items()}
    p = os.path.join(out, f'body-{b}.json')
    json.dump({**d, 'builds': builds}, open(p, 'w'), separators=(',', ':'))
    print(p, os.path.getsize(p))
