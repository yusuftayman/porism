import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const PILOT = config.pilot;
const SLOTS = config.slots;
const BASES = join(SLOTS, '_bases');
const SNAP = join(config.scratch, 'snapshots');
const LIST = 'formal/components.txt';
const SHARED = [LIST, 'formal/README.md'];
const SPEC_RE = new RegExp(config.profile.tests.specRegex);
const EXCLUDES = ['.git', 'node_modules', 'vendor', '.phpunit.cache', 'build', '.lake', 'coverage', 'dist', 'test-results', 'playwright-report', 'blob-report', '.nyc_output',
    '__pycache__', '.pytest_cache', '.venv', 'target', ...(config.slotExcludes || [])];
const CACHE = (config.profile.tests.cachePaths || []).map(pattern => new RegExp(pattern));
const isCache = path => CACHE.some(pattern => pattern.test(path));

const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 10 * 60 * 1000, ...opts });
const die = message => {
    process.stderr.write(`${message}\n`);
    process.exit(1);
};
const snapshot = (mode, id, root) => run('node', [join(PILOT, 'formal/tools/snapshot.mjs'), mode, join(SNAP, `${id}.json`), root]);

export const sortComponentList = text => {
    const ids = [...new Set(text.split('\n').map(line => line.trim()).filter(line => /^[a-z0-9][a-z0-9-]*$/.test(line)))].sort();
    return ids.length ? `${ids.join('\n')}\n` : '';
};

const seed = id => {
    const slot = join(SLOTS, id);
    const missing = SHARED.filter(file => !existsSync(join(PILOT, file)));
    if (missing.length) {
        die(`the pilot has no ${missing.join(' or ')}; copy repo-files/formal/README.md and create an empty formal/components.txt first (README step 1)`);
    }
    if (existsSync(slot)) {
        die(`slot exists: ${slot}`);
    }
    run('git', ['-C', PILOT, 'worktree', 'add', '--quiet', '--detach', slot, 'HEAD']);
    run('rsync', ['-a', ...EXCLUDES.map(x => `--exclude=${x}`), `${PILOT}/`, `${slot}/`]);
    (config.slotLinks || ['node_modules']).filter(dir => existsSync(join(PILOT, dir)) && !existsSync(join(slot, dir)))
        .forEach(dir => symlinkSync(join(PILOT, dir), join(slot, dir)));
    mkdirSync(join(BASES, id), { recursive: true });
    SHARED.forEach(file => copyFileSync(join(PILOT, file), join(BASES, id, basename(file))));
    mkdirSync(SNAP, { recursive: true });
    snapshot('save', id, slot);
    process.stdout.write(`${slot}\n`);
};

const harvest = id => {
    const source = join(SLOTS, id);
    const changed = JSON.parse(snapshot('diff', id, source)).filter(entry => !isCache(entry.path));
    const own = entry => entry.path.startsWith(`formal/${id}/`) || (entry.change === 'added' && SPEC_RE.test(entry.path));
    const shared = entry => entry.change === 'modified' && SHARED.includes(entry.path);
    const bad = changed.filter(entry => !own(entry) && !shared(entry));
    if (bad.length) {
        die(`${id}: outside the component's scope, nothing harvested: ${JSON.stringify(bad)}`);
    }
    const collisions = changed.filter(own).filter(entry => entry.change === 'added' && existsSync(join(PILOT, entry.path)));
    if (collisions.length) {
        die(`${id}: the pilot already has these files, nothing harvested: ${collisions.map(entry => entry.path).join(', ')}`);
    }
    for (const entry of changed.filter(own)) {
        const to = join(PILOT, entry.path);
        if (entry.change === 'deleted') {
            rmSync(to, { force: true });
        } else {
            mkdirSync(dirname(to), { recursive: true });
            copyFileSync(join(source, entry.path), to);
        }
    }
    for (const entry of changed.filter(shared)) {
        const merged = spawnSync('git', ['merge-file', '--union', '-p', join(PILOT, entry.path), join(BASES, id, basename(entry.path)), join(source, entry.path)],
            { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000 });
        if (merged.status < 0 || merged.error) {
            die(`${id}: merge failed for ${entry.path}: ${merged.stderr}`);
        }
        writeFileSync(join(PILOT, entry.path), entry.path === LIST ? sortComponentList(merged.stdout) : merged.stdout);
    }
    const specs = changed.filter(entry => own(entry) && !entry.path.startsWith('formal/') && entry.change !== 'deleted').map(entry => entry.path);
    writeFileSync(join(BASES, id, 'harvested.json'), `${JSON.stringify({ changed, specs }, null, 2)}\n`);
    process.stdout.write(`${id}: harvested ${changed.length} paths (${specs.length} specs)\n`);
};

const remove = id => {
    run('git', ['-C', PILOT, 'worktree', 'remove', '--force', join(SLOTS, id)]);
    process.stdout.write(`removed slot ${id}\n`);
};

const [command, ...ids] = process.argv.slice(2);
const commands = { seed: () => ids.forEach(seed), harvest: () => ids.forEach(harvest), remove: () => ids.forEach(remove) };
if (commands[command] && ids.length) {
    commands[command]();
} else if (command !== undefined) {
    die('usage: node slots.mjs seed|harvest|remove <id>...');
}
