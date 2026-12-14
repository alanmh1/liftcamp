# Run qa.py over every exercise in parallel (5 workers); prints the combined table, sorted.
cd /home/claude/motion
python3 -c "import json;print('\n'.join(e['slug'] for e in json.load(open('exercises.json'))))" | xargs -P 5 -n 3 python3 qa.py > /tmp/qa_out.txt 2>&1
sort /tmp/qa_out.txt | grep -v '^$'
grep -c FAIL /tmp/qa_out.txt
