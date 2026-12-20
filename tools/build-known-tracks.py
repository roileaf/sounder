"""Build data/known-tracks.json: audio analysis of published music packs, shipped with Sounder.

Run from the module folder:  python tools/build-known-tracks.py <Foundry Data folder>
Reads <Data>/sounder-data/audio-analysis.json (a world's analysis) and keeps only files inside
published modules that are installed under <Data>/modules, with each file's size so Sounder can
check it has the same file before trusting the result. Only numbers and tags: no audio.
"""
import json
import os
import sys

data_dir = sys.argv[1]
# Local-only or personal modules: their paths exist only on one machine.
SKIP = {'fantasy-complete-merged', 'sounder'}
saved = json.load(open(os.path.join(data_dir, 'sounder-data', 'audio-analysis.json'), encoding='utf-8'))
out = {}
for path, row in sorted(saved.get('tracks', {}).items()):
    parts = path.split('/')
    if len(parts) < 3 or parts[0] != 'modules' or parts[1] in SKIP or not isinstance(row, list):
        continue
    file = os.path.join(data_dir, *parts)
    module_json = os.path.join(data_dir, 'modules', parts[1], 'module.json')
    if not os.path.isfile(file) or not os.path.isfile(module_json):
        continue
    out[path] = [os.path.getsize(file), row]
os.makedirs('data', exist_ok=True)
with open(os.path.join('data', 'known-tracks.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump({'version': 1, 'tracks': out}, f, separators=(',', ':'))
by = {}
for p in out:
    by[p.split('/')[1]] = by.get(p.split('/')[1], 0) + 1
print(len(out), 'tracks', by)
