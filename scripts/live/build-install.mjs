import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.mjs';

const config = loadConfig();
const here = dirname(fileURLToPath(import.meta.url));
const guard = readFileSync(join(here, 'guard.js'), 'utf8')
    .replace('__FORMAL_GUARD_CONFIG__', JSON.stringify(config.live.guard || {}));
mkdirSync(join(config.workspaceScratch, 'live'), { recursive: true });
const out = join(config.workspaceScratch, 'live', 'install-guard.js');
writeFileSync(out, `() => { localStorage.setItem('__formalGuardSrc', ${JSON.stringify(guard)}); return localStorage.getItem('__formalGuardSrc').length; }\n`);
process.stdout.write(`${out}\n`);
