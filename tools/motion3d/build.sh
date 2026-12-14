set -e
npx esbuild gallery.js --bundle --minify --format=iife --outfile=bundle.js --log-level=error --loader:.json=json
python3 -c "
b=open('bundle.js').read().replace('</script','<\\\\/script')
open('index.html','w').write(open('gallery.html').read().replace('/*BUNDLE*/',b))"
