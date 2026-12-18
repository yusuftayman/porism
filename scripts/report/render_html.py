"""Render the sorted findings of a run as one self-contained HTML page.

Reads every <scratch>/sort/<component>.json the sort agents wrote and the pilot's formal/<component>/manifest.json,
and writes <scratch>/report/<report.file or findings.html>. Standard library only.
usage: python3 scripts/report/render_html.py ["<subtitle>"]
"""
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import load_config

SEVERITY = {'high': 0, 'medium': 1, 'low': 2}
LABELS = ['bug', 'owner-decision', 'not-reproduced', 'model-error', 'duplicate']


def read_json(path):
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


def esc(value):
    return html.escape('' if value is None else str(value))


def load_findings(cfg):
    sort_dir = os.path.join(cfg['scratch'], 'sort')
    findings, components = [], []
    if not os.path.isdir(sort_dir):
        sys.stderr.write(f'no sort folder at {sort_dir}; run the model workflow first\n')
        sys.exit(2)
    for name in sorted(os.listdir(sort_dir)):
        if not name.endswith('.json'):
            continue
        doc = read_json(os.path.join(sort_dir, name))
        rules = doc.get('rules')
        if not isinstance(rules, list):
            sys.stderr.write(f'{name}: no "rules" array, skipped\n')
            continue
        component = doc.get('component') or name[:-5]
        manifest_path = os.path.join(cfg['pilot'], 'formal', component, 'manifest.json')
        manifest = read_json(manifest_path) if os.path.exists(manifest_path) else {}
        components.append({'id': component, 'kind': manifest.get('kind', '?'), 'rules': len(manifest.get('rules', [])),
                           'violated': sum(1 for r in manifest.get('rules', []) if r.get('status') == 'violated')})
        for rule in rules:
            if isinstance(rule, dict):
                findings.append({**rule, 'component': component})
    return findings, components


def render(cfg, findings, components, subtitle):
    title = (cfg.get('report') or {}).get('title') or f"{cfg['repoName']}: formal model findings"
    counts = {label: sum(1 for f in findings if f.get('label') == label) for label in LABELS}
    shown = sorted((f for f in findings if f.get('label') in ('bug', 'owner-decision')),
                   key=lambda f: (f.get('label') != 'bug', SEVERITY.get(f.get('severity'), 3), f['component'], f.get('id', '')))
    tiles = ''.join(f'<div class="tile"><b>{counts[label]}</b><span>{esc(label)}</span></div>' for label in LABELS)
    rows = ''.join(
        f'<tr class="{esc(f.get("severity"))}"><td>{esc(f.get("severity"))}</td><td>{esc(f.get("label"))}</td>'
        f'<td><code>{esc(f["component"])}:{esc(f.get("id"))}</code></td><td>{esc(f.get("what_happens"))}'
        f'<div class="sub">{esc(f.get("how_to_reach"))}</div></td><td><code>{esc(f.get("where"))}</code></td>'
        f'<td>{esc(f.get("fix_or_change"))}</td></tr>' for f in shown)
    comp_rows = ''.join(f'<tr><td><code>{esc(c["id"])}</code></td><td>{esc(c["kind"])}</td><td>{c["rules"]}</td>'
                        f'<td>{c["violated"]}</td></tr>' for c in components)
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<style>
body {{ font: 15px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 1100px; padding: 0 1rem; color: #1d1d1f; }}
h1 {{ font-size: 1.6rem; margin-bottom: 0; }} .lede {{ color: #555; margin-top: .25rem; }}
.tiles {{ display: flex; gap: .75rem; margin: 1.5rem 0; flex-wrap: wrap; }}
.tile {{ border: 1px solid #ddd; border-radius: 8px; padding: .75rem 1rem; min-width: 110px; }}
.tile b {{ display: block; font-size: 1.6rem; }} .tile span {{ color: #555; }}
table {{ border-collapse: collapse; width: 100%; margin-bottom: 2rem; }}
th, td {{ border-bottom: 1px solid #eee; padding: .5rem; text-align: left; vertical-align: top; }}
th {{ background: #fafafa; }} .sub {{ color: #666; font-size: .9em; margin-top: .25rem; }}
tr.high td:first-child {{ color: #b3261e; font-weight: 600; }} tr.medium td:first-child {{ color: #8a5a00; }}
code {{ font-size: .9em; }}
</style></head><body>
<h1>{esc(title)}</h1><p class="lede">{esc(subtitle)}</p>
<div class="tiles">{tiles}</div>
<h2>Bugs and owner decisions</h2>
<table><tr><th>Severity</th><th>Label</th><th>Rule</th><th>What happens</th><th>Where</th><th>Fix</th></tr>{rows}</table>
<h2>Components</h2>
<table><tr><th>Component</th><th>Kind</th><th>Rules</th><th>Violated</th></tr>{comp_rows}</table>
</body></html>
'''


def main():
    cfg = load_config()
    subtitle = sys.argv[1] if len(sys.argv) > 1 else ''
    findings, components = load_findings(cfg)
    out_dir = os.path.join(cfg['scratch'], 'report')
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, (cfg.get('report') or {}).get('file') or 'findings.html')
    with open(out, 'w', encoding='utf-8') as handle:
        handle.write(render(cfg, findings, components, subtitle))
    print(f'{out}: {len(findings)} sorted rules in {len(components)} components')


if __name__ == '__main__':
    main()
