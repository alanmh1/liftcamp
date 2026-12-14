# Builds the app's 3D viewer page (app-viewer.js + engine + three) into one HTML file.
# Output goes to the web app's public folder, served at liftcamp.app/3d/viewer.html.
#   bash build_app_viewer.sh [out.html]
set -e
OUT=${1:-viewer.html}
npx esbuild app-viewer.js --bundle --minify --format=iife --outfile=/tmp/app-viewer.js --log-level=error
python3 - "$OUT" <<'PY'
import sys
js=open('/tmp/app-viewer.js').read().replace('</script','<\\/script')
html='''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="robots" content="noindex"><title>LiftCamp 3D viewer</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#4a64a0;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#stage{position:fixed;inset:0;background:linear-gradient(105deg,#5d6a74 0%,#4f689a 40%,#3f66b0 100%)}
#stage canvas{width:100%;height:100%;display:block;touch-action:none}</style></head>
<body><div id="stage"></div><script>'''+js+'''</script></body></html>'''
open(sys.argv[1],'w').write(html)
PY
echo "wrote $OUT ($(wc -c < "$OUT") bytes)"
