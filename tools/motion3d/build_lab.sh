set -e
cd /home/claude/motion
npx esbuild qa_lab.js --bundle --minify --format=iife --outfile=bundle_lab.js --log-level=error --loader:.json=json
python3 -c "
b=open('bundle_lab.js').read().replace('</script','<\\\\/script')
open('qa_lab_out.html','w').write(open('qa_lab.html').read().replace('/*BUNDLE*/',b))"
