import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const BUDGET = config.slice?.budgetLines || 5500;
const MAX_FILES = config.slice?.maxFiles || 30;
const EXTENSIONS = config.slice?.extensions || null;
const EXCLUDE = config.slice?.exclude ? new RegExp(config.slice.exclude) : null;
if (EXTENSIONS !== null && !Array.isArray(EXTENSIONS)) {
    throw new Error('formal-kit.config.json: slice.extensions must be an array such as [".ts", ".tsx"]');
}
const files = execFileSync('git', ['-C', config.pilot, 'ls-files', config.srcDir], { encoding: 'utf8', timeout: 60_000 }).trim().split('\n').filter(Boolean)
    .filter(file => !EXTENSIONS || EXTENSIONS.some(ext => file.endsWith(ext)))
    .filter(file => !EXCLUDE || !EXCLUDE.test(file));
const lines = file => readFileSync(join(config.pilot, file), 'utf8').split('\n').length;
const groups = new Map();
files.forEach(file => {
    const parts = file.split('/');
    const key = parts.length > 3 ? parts.slice(0, 3).join('/') : parts.length === 3 ? parts.slice(0, 2).join('/') : config.srcDir;
    groups.set(key, [...(groups.get(key) || []), file]);
});
const slices = {};
let n = 0;
const name = key => key.replace(new RegExp(`^${config.srcDir}/?`), '').replace(/\//g, '-') || 'root';
const add = (label, list) => { slices[`${String(++n).padStart(2, '0')}-${label}`] = list; };
[...groups.entries()].sort().forEach(([key, list]) => {
    let current = [];
    let size = 0;
    let part = 0;
    list.sort().forEach(file => {
        const count = lines(file);
        if (current.length && size + count > BUDGET) {
            add(`${name(key)}${++part}`, current);
            current = [];
            size = 0;
        }
        current.push(file);
        size += count;
    });
    if (current.length) {
        add(`${name(key)}${part ? ++part : ''}`, current);
    }
});
const merged = {};
let pending = null;
Object.entries(slices).forEach(([key, list]) => {
    const size = list.reduce((sum, file) => sum + lines(file), 0);
    if (pending && pending.size + size <= BUDGET && pending.files.length + list.length <= MAX_FILES) {
        pending.files.push(...list);
        pending.size += size;
        pending.names.push(key);
        return;
    }
    if (pending) {
        merged[pending.names.join('+')] = pending.files;
    }
    pending = { names: [key], files: [...list], size };
});
if (pending) {
    merged[pending.names.join('+')] = pending.files;
}
mkdirSync(config.scratch, { recursive: true });
writeFileSync(join(config.scratch, 'slices.json'), `${JSON.stringify(merged, null, 1)}\n`);
Object.entries(merged).forEach(([key, list]) => process.stdout.write(`${key} ${list.length} files\n`));
process.stdout.write(`${Object.keys(merged).length} slices, ${Object.values(merged).flat().length} of ${files.length} files -> ${join(config.scratch, 'slices.json')}\n`);
