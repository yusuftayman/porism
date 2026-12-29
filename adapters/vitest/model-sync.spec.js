import {
    cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    FORMAL_ROOT, SYNC, checkAll, checkComponent, checkE2e, checkRun, expandModelFiles, impactOf, impactProblems, ownerIndex, parseDeclarations,
} from '../../formal/tools/model-sync.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const components = readdirSync(FORMAL_ROOT)
    .filter(name => existsSync(join(FORMAL_ROOT, name, 'manifest.json')))
    .sort()
    .map(name => ({ name, dir: join(FORMAL_ROOT, name), manifest: readJson(join(FORMAL_ROOT, name, 'manifest.json')) }));
const modelled = components.filter(component => component.manifest.kind !== 'rule-table');
const listed = readFileSync(join(FORMAL_ROOT, 'components.txt'), 'utf8').split('\n').map(line => line.trim()).filter(Boolean);
const copies = [];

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
        expect(listed).toEqual(components.map(component => component.name));
    });

    it('reports no problem for any component', () => {
        expect(checkAll()).toEqual([]);
    });
});

describe.each(modelled.map(component => [component.name, component]))('model-sync goes red for %s', (_name, component) => {
    it('check 1: the model changed without rerunning the checker', () => {
        const copy = copyComponent(component.dir);
        const [first] = expandModelFiles(copy, component.manifest.model_files);

        writeFileSync(join(copy, first), `${readFileSync(join(copy, first), 'utf8')}\n`);

        expect(checkComponent(copy).some(problem => problem.includes('check 1'))).toBe(true);
    });

    it('check 2: a generated file was edited by hand', () => {
        const copy = copyComponent(component.dir);
        const sealed = (component.manifest.tables || []).find(table => readJson(join(copy, table.file)).schema === 'formal-table@1');
        const result = readJson(join(copy, component.manifest.result_file));
        const traced = (result.configs || []).find(entry => entry.trace);

        if (sealed) {
            const table = readJson(join(copy, sealed.file));

            table.rows = table.rows.slice(1);
            writeJson(join(copy, sealed.file), table);
        } else {
            writeFileSync(join(copy, traced.trace), `${readFileSync(join(copy, traced.trace), 'utf8')} `);
        }

        expect(checkComponent(copy).some(problem => problem.includes('check 2'))).toBe(true);
    });
});

describe.each(components.map(component => [component.name, component]))('check 3 goes red for %s', (_name, component) => {
    it('a rule lost its test', () => {
        const copy = copyComponent(component.dir);
        const manifest = readJson(join(copy, 'manifest.json'));
        const rule = manifest.rules.find(entry => !(manifest.allowed_skips || []).some(skip => skip.id === entry.id));

        rule.tests = [];
        writeJson(join(copy, 'manifest.json'), manifest);

        expect(checkComponent(copy).some(problem => problem.includes(`check 3: rule ${rule.id}`))).toBe(true);
    });

    it.each(component.manifest.rules.filter(rule => rule.tests.length > 0).map(rule => [rule.id, rule.status]))('%s has the other status than its tests show', (id, status) => {
        const copy = copyComponent(component.dir);
        const manifest = readJson(join(copy, 'manifest.json'));

        manifest.rules.find(rule => rule.id === id).status = status === 'holds' ? 'violated' : 'holds';
        writeJson(join(copy, 'manifest.json'), manifest);

        expect(checkComponent(copy).some(problem => problem.includes(`check 3: rule ${id}`) && problem.includes('known violation'))).toBe(true);
    });
});

const pinned = components.flatMap(({ manifest }) => [...manifest.rules, ...(manifest.goals || [])])
    .flatMap(entry => entry.tests || [entry.test]).filter(test => test && !(SYNC.e2ePrefix && test.file.startsWith(SYNC.e2ePrefix)));

describe.runIf(pinned.length > 0)('check 5: pinned tests in the test report', () => {
    const report = write => {
        const dir = mkdtempSync(join(tmpdir(), 'model-sync-run-'));

        copies.push(dir);
        write(join(dir, 'report.json'));

        return [join(dir, 'report.json')];
    };
    const vitest = status => report(path => writeJson(path, {
        testResults: pinned.map(test => ({ name: `/repo/${test.file}`, assertionResults: [{ title: test.title, status }] })),
    }));
    const go = action => report(path => writeFileSync(path, pinned
        .map(test => JSON.stringify({ Action: action, Package: `example.com/repo/${test.file.replace(/\/[^/]+$/, '')}`, Test: test.title })).join('\n')));

    it('passes when every pinned test passed', () => {
        expect(checkRun(vitest('passed'))).toEqual([]);
        expect(checkRun(go('pass'))).toEqual([]);
    });

    it('fails when a pinned test was skipped or failed', () => {
        expect(checkRun(vitest('skipped'))).toHaveLength(pinned.length);
        expect(checkRun(vitest('failed'))).toHaveLength(pinned.length);
        expect(checkRun(go('skip'))).toHaveLength(pinned.length);
        expect(checkRun(go('fail'))).toHaveLength(pinned.length);
    });

    it('fails when a pinned test did not run', () => {
        expect(checkRun(report(path => writeJson(path, { testResults: [] }))).every(problem => problem.includes('did not run'))).toBe(true);
    });
});

const e2eGoals = SYNC.e2ePrefix ? components.flatMap(component => (component.manifest.goals || [])
    .filter(goal => goal.test && goal.test.file.startsWith(SYNC.e2ePrefix)
        && !(component.manifest.allowed_skips || []).some(skip => skip.id === goal.id))) : [];

describe.runIf(e2eGoals.length > 0)('check 4: goal tests in the Playwright report', () => {
    const reportFile = suites => {
        const dir = mkdtempSync(join(tmpdir(), 'model-sync-report-'));

        copies.push(dir);
        writeJson(join(dir, 'report.json'), { suites });

        return join(dir, 'report.json');
    };
    const suites = status => e2eGoals.map(goal => ({
        file: goal.test.file.slice(SYNC.e2ePrefix.length),
        specs: [{ title: goal.test.title, tests: [{ results: [{ status }] }] }],
    }));

    it('passes when every goal test passed', () => {
        expect(checkE2e(reportFile(suites('passed')))).toEqual([]);
    });

    it('fails when a goal test was skipped', () => {
        expect(checkE2e(reportFile(suites('skipped')))).toHaveLength(e2eGoals.length);
    });

    it('fails when a goal test did not run', () => {
        expect(checkE2e(reportFile([])).every(problem => problem.includes('did not run'))).toBe(true);
    });
});

const { owners } = ownerIndex();
const single = [...owners].find(([, names]) => names.length === 1);

describe.runIf(single)('model impact: a change to modelled code changes its model', () => {
    const [ownedFile, [owner]] = single || ['', ['']];
    const exists = () => true;

    it('fails when an owned file changed and nothing under its formal folder did', () => {
        const problems = impactProblems(impactOf([ownedFile], '', { exists }));

        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain(`formal/${owner} models ${ownedFile}`);
    });

    it('passes when the component\'s model, table or manifest changed too', () => {
        expect(impactProblems(impactOf([ownedFile, `formal/${owner}/manifest.json`], '', { exists }))).toEqual([]);
    });

    it('does not count a README edit as a model change', () => {
        expect(impactProblems(impactOf([ownedFile, `formal/${owner}/README.md`], '', { exists }))).toHaveLength(1);
    });

    it('passes on a declaration that names the component and gives a reason', () => {
        const impact = impactOf([ownedFile], `Title\n\nModel-Impact: none (${owner}): renames a local variable only\n`, { exists });

        expect(impactProblems(impact)).toEqual([]);
    });

    it('ignores a declaration without a reason', () => {
        expect(parseDeclarations(`Model-Impact: none (${owner}):`).size).toBe(0);
    });

    it('needs no owner for a deleted file', () => {
        expect(impactProblems(impactOf([ownedFile.replace(/[^/]+$/, 'deletedFile.x')], '', { exists: () => false }))).toEqual([]);
    });
});
