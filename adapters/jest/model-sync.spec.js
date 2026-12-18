/**
 * @jest-environment node
 */
import { spawnSync } from 'child_process';
import {
    appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync
} from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

// The repo root, seen from this file. Change the depth to where the file lives (here: <root>/src/__tests__/formal/).
const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const FORMAL_ROOT = join(REPO_ROOT, 'formal');
const MODEL_SYNC = join(FORMAL_ROOT, 'tools', 'model-sync.mjs');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const components = readdirSync(FORMAL_ROOT)
    .filter(name => existsSync(join(FORMAL_ROOT, name, 'manifest.json')))
    .map(name => ({ name, dir: join(FORMAL_ROOT, name), manifest: readJson(join(FORMAL_ROOT, name, 'manifest.json')) }));
const modelled = components.filter(component => component.manifest.kind !== 'rule-table');
const copies = [];

/**
 * @param {string[]} args
 * @returns {{ status: number, output: string }}
 */
const modelSync = args => {
    const result = spawnSync(process.execPath, [MODEL_SYNC, ...args], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000 });

    return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

/**
 * @param {string} dir
 * @returns {string}
 */
const copyComponent = dir => {
    const target = join(mkdtempSync(join(tmpdir(), 'model-sync-')), 'component');

    cpSync(dir, target, { recursive: true, filter: source => !source.includes('/.lake') });
    copies.push(target);

    return target;
};

afterEach(() => {
    copies.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true }));
});

describe('formal models stay in sync with their tests', () => {
    it('lists every modelled component in formal/components.txt, sorted and once', () => {
        const listed = readFileSync(join(FORMAL_ROOT, 'components.txt'), 'utf8').split('\n').map(line => line.trim()).filter(Boolean);

        expect(listed).toEqual(components.map(component => component.name).sort());
    });

    it('reports no problem for any component', () => {
        const { status, output } = modelSync(['check']);

        expect(output).toContain('model-sync check: ok');
        expect(status).toBe(0);
    });
});

if (modelled.length > 0) {
    describe.each(modelled.map(component => [component.name, component]))('model-sync goes red for %s', (_name, component) => {
        it('check 1: the model changed without rerunning the checker', () => {
            const copy = copyComponent(component.dir);
            const pattern = component.manifest.model_files[0];
            const first = pattern.includes('*')
                ? join(pattern.split('/').slice(0, -1).join('/'), readdirSync(join(copy, ...pattern.split('/').slice(0, -1)))
                    .find(name => new RegExp(`^${pattern.split('/').pop().replace(/[.]/g, '\\.').replace('*', '.*')}$`).test(name)))
                : pattern;

            appendFileSync(join(copy, first), '\n');

            expect(modelSync(['check', copy]).output).toContain('check 1');
        });

        it('check 3: a rule lost its test', () => {
            const copy = copyComponent(component.dir);
            const manifest = readJson(join(copy, 'manifest.json'));
            const rule = manifest.rules.find(entry => !(manifest.allowed_skips || []).some(skip => skip.id === entry.id));

            rule.tests = [];
            writeJson(join(copy, 'manifest.json'), manifest);

            expect(modelSync(['check', copy]).output).toContain(`check 3: rule ${rule.id}`);
        });
    });
}
