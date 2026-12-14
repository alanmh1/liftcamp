set -e
npx esbuild compare.js --bundle --minify --format=iife --outfile=bundle_cmp.js --log-level=error --loader:.json=json
python3 -c "
b=open('bundle_cmp.js').read().replace('</script','<\\\\/script')
open('compare_out.html','w').write(open('compare.html').read().replace('/*BUNDLE*/',b))"
