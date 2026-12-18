import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const PILOT = config.pilot;
const BASES = join(config.slots, '_bases');
const SORT = join(config.scratch, 'sort');
const T = config.profile.tests;
const here = dirname(fileURLToPath(import.meta.url));
const [mode, ...ids] = process.argv.slice(2);

if (!['harvest', 'check'].includes(mode) || !ids.length) {
    process.stderr.write('usage: node post.mjs harvest <id>... | node post.mjs check <id>...\n');
    process.exit(2);
}

const sh = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { cwd: PILOT, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 30 * 60 * 1000, ...opts });
const shell = (line, opts = {}) => sh('sh', ['-c', line], opts);
const tail = (res, n = 6) => `${res.stdout || ''}${res.stderr || ''}`.trim().split('\n').slice(-n).join('\n');
const out = {};

if (mode === 'harvest') {
    for (const id of ids) {
        const res = sh('node', [join(here, 'slots.mjs'), 'harvest', id]);
        out[id] = { harvest: res.status === 0 ? 'ok' : `FAILED: ${tail(res, 3)}` };
    }
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    process.exit(0);
}

const specs = ids.flatMap(id => {
    const file = join(BASES, id, 'harvested.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).specs : [];
});

const sync = sh('node', ['formal/tools/model-sync.mjs', 'check']);
out.modelSync = { exit: sync.status, tail: tail(sync, 4) };
const tests = shell(T.runCmd.replace('{specs}', [T.formalSpecDir, ...specs].join(' ')));
out.tests = { exit: tests.status, tail: tail(tests, 6) };
const lint = shell(T.lintCmd.replace('{specs}', specs.join(' ') || T.syncTest || T.syncSpec));
out.lint = { exit: lint.status, tail: tail(lint, 6) };
const stan = T.staticCmd ? shell(T.staticCmd.replace('{specs}', specs.join(' ') || T.syncTest || T.syncSpec)) : null;
if (stan) {
    out.static = { exit: stan.status, tail: tail(stan, 6) };
}

const strip = text => JSON.stringify(JSON.parse(text), (key, value) => (key === 'checked_at' ? undefined : value));
const verdicts = text => JSON.stringify((JSON.parse(text).configs || []).map(({ distinct_states: _d, trace_sha256: _t, trace: _tr, seconds: _s, ...rest }) => rest));
const walk = dir => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === '.lake') {
        return [];
    }
    return statSync(path).isDirectory() ? walk(path) : [path];
});

out.components = {};
for (const id of ids) {
    const dir = join(PILOT, 'formal', id);
    const row = {};
    if (!existsSync(dir)) {
        out.components[id] = { missing: true };
        continue;
    }
    if (existsSync(join(dir, 'run.sh'))) {
        const result = ['tlc-result.json', 'lean-result.json'].find(name => existsSync(join(dir, name)));
        const before = result ? readFileSync(join(dir, result), 'utf8') : null;
        const tmp = mkdtempSync(join(tmpdir(), `post-${id}-`));
        if (result) {
            copyFileSync(join(dir, result), join(tmp, result));
        }
        const started = Date.now();
        const env = { ...process.env, TLA2TOOLS: config.tools?.tlaJar || '', JAVA_TOOL_OPTIONS: `-Djava.io.tmpdir=${tmp} -Xmx3g`,
            PATH: `${config.tools?.elanBin || ''}:${process.env.PATH}` };
        const run = sh('sh', [join(dir, 'run.sh')], { env, timeout: 20 * 60 * 1000 });
        const after = result && existsSync(join(dir, result)) ? readFileSync(join(dir, result), 'utf8') : null;
        row.rerun = {
            exit: run.status,
            seconds: Math.round((Date.now() - started) / 1000),
            same_result: before && after ? strip(before) === strip(after) : null,
            same_verdicts: before && after ? verdicts(before) === verdicts(after) : null,
            tail: tail(run, 3),
        };
        rmSync(tmp, { recursive: true, force: true });
    }
    const files = walk(dir).concat(specs.map(spec => join(PILOT, spec)));
    row.noFinalNewline = files.filter(file => existsSync(file) && !readFileSync(file).toString('latin1').endsWith('\n')).map(file => file.replace(`${PILOT}/`, ''));
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    const violated = manifest.rules.filter(rule => rule.status === 'violated').map(rule => rule.id).sort();
    const sortFile = join(SORT, `${id}.json`);
    const sorted = existsSync(sortFile) ? JSON.parse(readFileSync(sortFile, 'utf8')).rules.map(rule => rule.id).sort() : null;
    row.rules = { total: manifest.rules.length, violated: violated.length };
    row.sort = sorted === null ? 'MISSING' : {
        entries: sorted.length,
        notSorted: violated.filter(rule => !sorted.includes(rule)),
        notViolated: sorted.filter(rule => !violated.includes(rule)),
    };
    out.components[id] = row;
}
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
