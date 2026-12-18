import json
import os
import sys


def load_config():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [os.environ.get('FORMAL_KIT_CONFIG'), os.path.join(os.getcwd(), 'formal-kit.config.json'),
                  os.path.join(here, '..', 'formal-kit.config.json')]
    for path in [c for c in candidates if c]:
        if os.path.exists(path):
            with open(path, encoding='utf-8') as handle:
                return json.load(handle)
    sys.stderr.write('formal-kit.config.json not found: set FORMAL_KIT_CONFIG or run from the kit folder\n')
    sys.exit(2)
