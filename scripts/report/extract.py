import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import load_config

cfg = load_config()
root = os.path.expanduser(cfg['report']['journalRoot'])
out = collections.defaultdict(dict)
for run in cfg['report']['runIds']:
    journal = os.path.join(root, run, 'journal.jsonl')
    if not os.path.exists(journal):
        sys.stderr.write(f'missing journal: {journal}\n')
        continue
    labels, done = {}, set()
    for line in open(journal):
        event = json.loads(line)
        if event['type'] == 'started':
            labels[event['key']] = event.get('label')
        elif event['type'] == 'result':
            done.add(event['key'])
            label = labels.get(event['key'], '?')
            if ':' in label:
                kind, cid = label.split(':')[0], label.split(':')[1]
                out[cid][kind] = event['result']
                out[cid]['run'] = run
    for key, label in labels.items():
        if key not in done and label and ':' in label:
            out[label.split(':')[1]].setdefault('running', []).append(label.split(':')[0])

os.makedirs(os.path.join(cfg['scratch'], 'report'), exist_ok=True)
json.dump(out, open(os.path.join(cfg['scratch'], 'report', 'stages.json'), 'w'), indent=1)
violated = sum(1 for st in out.values() for r in (st.get('spec') or {}).get('rules', []) if r.get('expected_status') == 'violated')
print(f'{len(out)} components; {violated} candidate violations; built {sum(1 for st in out.values() if st.get("build"))}')
