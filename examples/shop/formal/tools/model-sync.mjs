#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync,
} from 'node:fs';
import {
    basename, dirname, join, relative, resolve, sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FORMAL_ROOT = join(REPO_ROOT, 'formal');

const readSyncConfig = () => {
    const path = join(FORMAL_ROOT, 'sync.json');
    const defaults = {
        base: 'origin/main',
        behaviour: ['^src/.+'],
        e2ePrefix: null,
        ciWorkflow: '.github/workflows/formal-models.yml',
        modelHint: 'formal-model-component.workflow.js from the porism kit',
    };

    if (!existsSync(path)) {
        return defaults;
    }

    const config = JSON.parse(readFileSync(path, 'utf8'));

    if (config === null || typeof config !== 'object' || Array.isArray(config)) {
        throw new Error('formal/sync.json must hold a JSON object');
    }

    if (config.behaviour !== undefined && !Array.isArray(config.behaviour)) {
        throw new Error('formal/sync.json "behaviour" must be an array of regular expressions');
    }

    return { ...defaults, ...config };
};

export const SYNC = readSyncConfig();

const HEADER = /^(\/\/|#|--) GENERATED from formal\//;
const HASH_LINE = /^(\/\/|#|--) model-sha256: ([0-9a-f]{64}|<pending>) trace-sha256: ([0-9a-f]{64}|<pending>) body-sha256: ([0-9a-f]{64}|<pending>)$/;
const PREAMBLE_LIMIT = 5;

export const sha256 = data => createHash('sha256').update(data).digest('hex');

const toPosix = path => path.split(sep).join('/');

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

const escapeRegExp = text => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {string} dir
 * @param {string} pattern
 * @returns {string[]}
 */
const expandPattern = (dir, pattern) => {
    const parts = pattern.split('/');
    const last = parts.pop();
    const base = join(dir, ...parts);

    if (!last.includes('*')) {
        return existsSync(join(base, last)) ? [pattern] : [];
    }

    if (!existsSync(base)) {
        return [];
    }

    const matcher = new RegExp(`^${last.split('*').map(escapeRegExp).join('[^/]*')}$`);

    return readdirSync(base)
        .filter(name => matcher.test(name) && statSync(join(base, name)).isFile())
        .map(name => [...parts, name].join('/'));
};

/**
 * @param {string} componentDir
 * @param {string[]} patterns
 * @returns {string[]}
 */
export const expandModelFiles = (componentDir, patterns) => [...new Set(patterns.flatMap(pattern => expandPattern(componentDir, pattern)))]
    .sort();

/**
 * @param {string} componentDir
 * @returns {string}
 */
export const modelHash = componentDir => {
    const manifest = readJson(join(componentDir, 'manifest.json'));
    const files = expandModelFiles(componentDir, manifest.model_files || []);

    if (files.length === 0) {
        throw new Error(`${toPosix(relative(REPO_ROOT, componentDir))}: model_files matches no file`);
    }

    const hash = createHash('sha256');

    files.forEach(file => {
        hash.update(`${file}\n`);
        hash.update(readFileSync(join(componentDir, file)));
        hash.update('\n');
    });

    return hash.digest('hex');
};

/**
 * @param {Array} rows
 * @returns {string}
 */
export const rowsHash = rows => sha256(JSON.stringify(rows));

/**
 * @param {string} source
 * @returns {{ header: string[], body: string } | null}
 */
export const splitGeneratedTest = source => {
    const lines = source.split('\n');
    const start = lines.slice(0, PREAMBLE_LIMIT).findIndex(line => HEADER.test(line));

    if (start === -1 || !HASH_LINE.test(lines[start + 1] || '')) {
        return null;
    }

    return { preamble: lines.slice(0, start), header: lines.slice(start, start + 2), body: lines.slice(start + 2).join('\n') };
};

/**
 * @param {string} componentDir
 * @returns {string[]}
 */
const componentDirs = componentDir => (componentDir
    ? [resolve(componentDir)]
    : readdirSync(FORMAL_ROOT)
        .map(name => join(FORMAL_ROOT, name))
        .filter(dir => existsSync(join(dir, 'manifest.json'))));

/**
 * @param {string} file
 * @param {string} title
 * @returns {boolean}
 */
const testExists = (file, title) => {
    const path = join(REPO_ROOT, file);

    return existsSync(path) && readFileSync(path, 'utf8').includes(title);
};

/**
 * @param {string} componentDir
 * @param {object} manifest
 * @param {object} rule
 * @returns {boolean}
 */
const hasKnownViolation = (componentDir, manifest, rule) => {
    const id = escapeRegExp(rule.id);
    const marker = new RegExp(`(?:\\.fails|itFails)(?:\\.each\\(.*\\))?\\(\\s*['"\`]${id}(?![\\w-])|(?:\\bknown|Rule\\(|FormalRule::check\\().*['"]${id}['"]`, 'i');
    const inTable = (manifest.tables || []).map(table => join(componentDir, table.file)).filter(path => existsSync(path))
        .some(path => (readJson(path).rows || []).some(row => row.rule === rule.id && row.known_violation));

    return inTable || (rule.tests || []).map(test => join(REPO_ROOT, test.file)).filter(path => existsSync(path))
        .some(path => marker.test(readFileSync(path, 'utf8')));
};

/**
 * @param {string} componentDir
 * @returns {string[]}
 */
export const checkComponent = componentDir => {
    const problems = [];
    const name = toPosix(relative(REPO_ROOT, componentDir));
    const fail = message => problems.push(`${name}: ${message}`);
    const manifest = readJson(join(componentDir, 'manifest.json'));
    const skips = new Map((manifest.allowed_skips || []).map(skip => [skip.id, skip]));
    const hasModel = manifest.kind !== 'rule-table';
    const currentHash = hasModel ? modelHash(componentDir) : null;
    let result = null;

    if (manifest.schema !== 'formal-manifest@1') {
        fail(`manifest schema is ${manifest.schema}, expected formal-manifest@1`);
    }

    skips.forEach((skip, id) => {
        if (!skip.reason || !skip.owner) {
            fail(`allowed_skips ${id} needs a reason and an owner`);
        }
    });

    if (hasModel) {
        const resultPath = join(componentDir, manifest.result_file || '');

        if (!manifest.result_file || !existsSync(resultPath)) {
            fail(`result file ${manifest.result_file} is missing; run the component's run.sh`);
        } else {
            result = readJson(resultPath);

            if (result.model_sha256 !== currentHash) {
                fail(`check 1: the model changed since ${manifest.result_file} was written (${String(result.model_sha256).slice(0, 12)} != ${currentHash.slice(0, 12)}); rerun run.sh`);
            }
        }
    }

    if (result && manifest.kind === 'tla') {
        const configs = new Map((result.configs || []).map(entry => [entry.config, entry]));

        (result.configs || []).forEach(entry => {
            if (entry.actual !== entry.expected || (entry.expected === 'violation' && entry.expected_property !== entry.actual_property)) {
                fail(`config ${entry.config} (${entry.role}): expected ${entry.expected} ${entry.expected_property || ''}, got ${entry.actual} ${entry.actual_property || ''}`.trim());
            }

            if (entry.trace) {
                const tracePath = join(componentDir, entry.trace);

                if (!existsSync(tracePath)) {
                    fail(`trace ${entry.trace} is missing`);
                } else if (sha256(readFileSync(tracePath)) !== entry.trace_sha256) {
                    fail(`check 2: trace ${entry.trace} was edited after TLC wrote it`);
                }
            }
        });

        (manifest.negative_controls || []).forEach(control => {
            const entry = configs.get(control.config);

            if (!entry || entry.role !== 'negative-control') {
                fail(`negative control ${control.id}: ${control.config} is not a negative-control config in ${manifest.result_file}`);
            } else if (entry.actual !== 'violation' || entry.actual_property !== control.must_violate) {
                fail(`negative control ${control.id} must violate ${control.must_violate}, got ${entry.actual} ${entry.actual_property || ''}`.trim());
            }
        });

        (manifest.goals || []).forEach(goal => {
            const entry = configs.get(goal.config);

            if (!entry || entry.role !== 'goal' || entry.actual !== 'violation' || entry.trace !== goal.trace) {
                fail(`goal ${goal.id}: ${goal.config} has no goal trace ${goal.trace} in ${manifest.result_file}`);
            }
        });
    }

    if (result && manifest.kind === 'lean') {
        if (result.build !== 'ok') {
            fail(`lean build is ${result.build}`);
        }

        (result.theorems || []).filter(theorem => theorem.status !== 'ok').forEach(theorem => fail(`theorem ${theorem.name} is ${theorem.status}`));

        const shown = new Map((result.negative_controls || []).map(control => [control.id, control]));

        (manifest.negative_controls || []).forEach(control => {
            if (shown.get(control.id)?.status !== 'ok') {
                fail(`negative control ${control.id} is not shown in ${manifest.result_file}`);
            }
        });
    }

    (manifest.rules || []).forEach(rule => {
        const tests = rule.tests || [];

        if (rule.status === 'violated' && !rule.ticket && !skips.has(rule.id)) {
            fail(`rule ${rule.id} is violated with no ticket and no allowed_skips entry`);
        }

        if (tests.length === 0 && !skips.has(rule.id)) {
            fail(`check 3: rule ${rule.id} has no test and no allowed_skips entry`);
        }

        tests.filter(test => !testExists(test.file, test.title))
            .forEach(test => fail(`check 3: rule ${rule.id} points at a missing test: ${test.file} "${test.title}"`));

        const marked = hasKnownViolation(componentDir, manifest, rule);

        if (rule.status === 'violated' && tests.length > 0 && !marked) {
            fail(`check 3: rule ${rule.id} is violated, but no table row or test marks it as a known violation`);
        } else if (rule.status === 'holds' && marked) {
            fail(`check 3: rule ${rule.id} holds, but a table row or test still marks it as a known violation`);
        }
    });

    (manifest.goals || []).forEach(goal => {
        if (!goal.test) {
            if (!skips.has(goal.id)) {
                fail(`check 3: goal ${goal.id} has no test and no allowed_skips entry`);
            }

            return;
        }

        if (!testExists(goal.test.file, goal.test.title)) {
            fail(`check 3: goal ${goal.id} points at a missing test: ${goal.test.file} "${goal.test.title}"`);

            if (!existsSync(join(REPO_ROOT, goal.test.file))) {
                return;
            }
        }

        const source = readFileSync(join(REPO_ROOT, goal.test.file), 'utf8');
        const generated = splitGeneratedTest(source);

        if (generated) {
            const [, , modelHex, , bodyHex] = generated.header[1].match(HASH_LINE);

            if (modelHex !== currentHash) {
                fail(`check 1: generated test ${goal.test.file} was generated from another model version; regenerate it`);
            }

            if (bodyHex !== sha256(generated.body)) {
                fail(`check 2: generated test ${goal.test.file} was edited by hand; regenerate it`);
            }
        }
    });

    (manifest.tables || []).forEach(table => {
        const tablePath = join(componentDir, table.file);

        if (!existsSync(tablePath)) {
            fail(`check 3: table ${table.file} is missing`);

            return;
        }

        if (!existsSync(join(REPO_ROOT, table.spec))) {
            fail(`check 3: table ${table.file} has no spec at ${table.spec}`);
        }

        const content = readJson(tablePath);

        if (content.schema === 'formal-table@1') {
            if (content.model_sha256 !== currentHash) {
                fail(`check 1: table ${table.file} was generated from another model version; rerun run.sh`);
            }

            if (content.rows_sha256 !== rowsHash(content.rows)) {
                fail(`check 2: table ${table.file} was edited by hand; rerun run.sh`);
            }
        } else if (content.schema !== 'rule-table@1') {
            fail(`table ${table.file} has schema ${content.schema}`);
        }

        (content.rows || []).filter(row => row.known_violation && !row.known_violation.ticket && !row.known_violation.finding)
            .forEach(row => fail(`table ${table.file} row ${row.id} has a known_violation with no ticket and no finding`));
    });

    (manifest.obligations || []).forEach(obligation => {
        const path = join(componentDir, obligation.file);
        const heading = new RegExp(`^## ${escapeRegExp(obligation.id)}\\b`, 'm');

        if (!existsSync(path) || !heading.test(readFileSync(path, 'utf8'))) {
            fail(`check 3: obligation ${obligation.id} has no "## ${obligation.id}" heading in ${obligation.file}`);
        }
    });

    (manifest.owns || []).filter(path => !existsSync(join(REPO_ROOT, path)))
        .forEach(path => fail(`owns ${path} does not exist`));

    return problems;
};

/**
 * @param {string} [componentDir]
 * @returns {string[]}
 */
export const checkAll = componentDir => componentDirs(componentDir).flatMap(checkComponent);

/**
 * @param {object} report
 * @returns {Map<string, string[]>}
 */
const playwrightOutcomes = report => {
    const outcomes = new Map();
    const visit = (suite, path) => {
        (suite.specs || []).forEach(spec => {
            const statuses = (spec.tests || []).flatMap(test => (test.results || []).map(entry => entry.status));
            const key = `${spec.file || suite.file || path} > ${spec.title}`;

            outcomes.set(key, [...(outcomes.get(key) || []), ...statuses]);
        });
        (suite.suites || []).forEach(child => visit(child, child.file || path));
    };

    (report.suites || []).forEach(suite => visit(suite, suite.file));

    return outcomes;
};

/**
 * @param {string} reportPath
 * @returns {string[]}
 */
export const checkE2e = reportPath => {
    const outcomes = playwrightOutcomes(readJson(reportPath));
    const problems = [];

    componentDirs().forEach(dir => {
        const manifest = readJson(join(dir, 'manifest.json'));
        const skips = new Set((manifest.allowed_skips || []).map(skip => skip.id));

        (manifest.goals || []).filter(goal => goal.test && SYNC.e2ePrefix && goal.test.file.startsWith(SYNC.e2ePrefix) && !skips.has(goal.id))
            .forEach(goal => {
                const specFile = goal.test.file.slice(SYNC.e2ePrefix.length);
                const matches = [...outcomes.entries()].filter(([key]) => key.startsWith(`${specFile} > `) && key.includes(goal.test.title));
                const statuses = matches.flatMap(([, list]) => list);

                if (statuses.length === 0) {
                    problems.push(`check 4: goal ${goal.id} did not run (${goal.test.file})`);
                } else if (!statuses.includes('passed')) {
                    problems.push(`check 4: goal ${goal.id} did not pass: ${statuses.join(', ')}`);
                }
            });
    });

    return problems;
};

/**
 * @param {string} reportPath `go test -json` output, or a Vitest or Jest JSON report
 * @returns {{ matches: (test: { file: string, title: string }) => boolean, status: string }[]}
 */
const testOutcomes = reportPath => {
    const text = readFileSync(reportPath, 'utf8');
    const lines = nonEmptyLines(text);

    if (lines.length > 0 && /^\{.*"Action":/.test(lines[0])) {
        return lines.filter(line => line.startsWith('{')).map(line => JSON.parse(line))
            .filter(event => event.Test && ['pass', 'fail', 'skip'].includes(event.Action))
            .map(event => ({
                matches: test => {
                    const dir = toPosix(dirname(test.file));
                    const pkgMatches = dir === '.' || `/${event.Package}`.endsWith(`/${dir}`);

                    return pkgMatches && (event.Test === test.title || event.Test.split('/').includes(test.title));
                },
                status: event.Action === 'pass' ? 'passed' : event.Action,
            }));
    }

    const report = JSON.parse(text);

    if (!Array.isArray(report.testResults)) {
        throw new Error(`${reportPath} is neither go test -json output nor a Vitest or Jest JSON report`);
    }

    return report.testResults.flatMap(suite => (suite.assertionResults || []).map(entry => ({
        matches: test => toPosix(suite.name).endsWith(`/${test.file}`) && entry.title.includes(test.title),
        status: entry.status,
    })));
};

/**
 * @param {string[]} reportPaths
 * @returns {string[]}
 */
export const checkRun = reportPaths => {
    if (reportPaths.length === 0) {
        throw new Error('check-run needs at least one test report');
    }

    const outcomes = reportPaths.flatMap(testOutcomes);

    return componentDirs().flatMap(dir => {
        const manifest = readJson(join(dir, 'manifest.json'));
        const pins = [...(manifest.rules || []), ...(manifest.goals || [])]
            .flatMap(entry => (entry.tests || [entry.test]).filter(Boolean).map(test => ({ id: entry.id, test })))
            .filter(({ test }) => !SYNC.e2ePrefix || !test.file.startsWith(SYNC.e2ePrefix));

        return pins.flatMap(({ id, test }) => {
            const statuses = outcomes.filter(outcome => outcome.matches(test)).map(outcome => outcome.status);
            const bad = [...new Set(statuses.filter(status => status !== 'passed'))];
            const where = `formal/${basename(dir)}: check 5: ${id}: ${test.file} "${test.title}"`;

            return statuses.length === 0 ? [`${where} did not run`] : bad.length > 0 ? [`${where} did not pass: ${bad.join(', ')}`] : [];
        });
    });
};

/**
 * @param {string} tablePath
 */
const sealTable = tablePath => {
    const absolute = resolve(tablePath);
    let dir = dirname(absolute);

    while (!existsSync(join(dir, 'manifest.json')) && dir !== FORMAL_ROOT && dir !== dirname(dir)) {
        dir = dirname(dir);
    }

    const table = readJson(absolute);

    table.model_sha256 = modelHash(dir);
    table.rows_sha256 = rowsHash(table.rows);
    writeFileSync(absolute, `${JSON.stringify(table, null, 2)}\n`);
};

/**
 * @param {string} specPath
 * @param {string} componentDir
 * @param {string} traceFile
 */
const sealTest = (specPath, componentDir, traceFile) => {
    const absolute = resolve(specPath);
    const generated = splitGeneratedTest(readFileSync(absolute, 'utf8'));

    if (!generated) {
        throw new Error(`${specPath} has no generated header`);
    }

    const trace = sha256(readFileSync(resolve(componentDir, traceFile)));
    const prefix = generated.header[0].match(HEADER)[1];
    const hashLine = `${prefix} model-sha256: ${modelHash(resolve(componentDir))} trace-sha256: ${trace} body-sha256: ${sha256(generated.body)}`;

    writeFileSync(absolute, [...generated.preamble, generated.header[0], hashLine, generated.body].join('\n'));
};

const BEHAVIOUR = SYNC.behaviour.map(pattern => new RegExp(pattern));
const isBehaviourFile = path => BEHAVIOUR.some(pattern => pattern.test(path));
const DECLARATION = /^[ \t>*-]*Model-Impact:[ \t]*none[ \t]*\(([^)\n]+)\)[ \t]*:[ \t]*(\S[^\n]*)$/gim;

const git = (...args) => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const nonEmptyLines = text => text.split('\n').map(line => line.trim()).filter(Boolean);

const pushTo = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);

/**
 * @returns {{ owners: Map<string, string[]>, pending: Map<string, { id: string, kind: string }> }}
 */
export const ownerIndex = () => {
    const owners = new Map();
    const pending = new Map();
    const inventoryPath = join(FORMAL_ROOT, 'inventory.json');
    const inventory = existsSync(inventoryPath) ? readJson(inventoryPath) : {};

    componentDirs().forEach(dir => (readJson(join(dir, 'manifest.json')).owns || []).forEach(path => pushTo(owners, path, basename(dir))));
    (inventory.components || []).forEach(component => (component.files || [])
        .filter(path => !owners.has(path) && !pending.has(path))
        .forEach(path => pending.set(path, { id: component.id, kind: component.kind })));

    return { owners, pending };
};

/**
 * @param {string} text
 * @returns {Map<string, string>}
 */
export const parseDeclarations = text => {
    const declared = new Map();

    [...String(text || '').matchAll(DECLARATION)].forEach(match => match[1].split(',')
        .map(name => name.trim())
        .filter(Boolean)
        .forEach(name => declared.set(name, match[2].trim())));

    return declared;
};

/**
 * @param {{ base?: string, staged?: boolean, worktree?: boolean }} scope
 * @returns {string[]}
 */
export const changedFiles = ({ base, staged, worktree } = {}) => {
    if (staged) {
        return nonEmptyLines(git('diff', '--cached', '--name-only'));
    }

    const mergeBase = git('merge-base', base || SYNC.base, 'HEAD').trim();

    if (worktree) {
        return [...new Set([
            ...nonEmptyLines(git('diff', '--name-only', mergeBase)),
            ...nonEmptyLines(git('ls-files', '--others', '--exclude-standard')),
        ])].sort();
    }

    return nonEmptyLines(git('diff', '--name-only', mergeBase, 'HEAD'));
};

/**
 * @param {string[]} changed
 * @param {string} [declarations]
 * @param {{ exists?: (path: string) => boolean, index?: ReturnType<typeof ownerIndex> }} [io]
 */
export const impactOf = (changed, declarations = '', { exists = path => existsSync(join(REPO_ROOT, path)), index = ownerIndex() } = {}) => {
    const { owners, pending } = index;
    const declared = parseDeclarations(declarations);
    const modelChanged = new Set(changed
        .filter(path => path.startsWith('formal/') && basename(path) !== 'README.md')
        .map(path => path.split('/')[1]));
    const components = new Map();
    const unmodelled = new Map();
    const unowned = [];

    changed.filter(isBehaviourFile).forEach(path => {
        if (owners.has(path)) {
            owners.get(path).forEach(name => pushTo(components, name, path));
        } else if (pending.has(path)) {
            if (pending.get(path).kind !== 'none') {
                pushTo(unmodelled, pending.get(path).id, path);
            }
        } else if (exists(path)) {
            unowned.push(path);
        }
    });

    const entries = map => [...map].sort(([a], [b]) => a.localeCompare(b));

    return {
        components: entries(components).map(([component, files]) => ({
            component, files, model_changed: modelChanged.has(component), declared: declared.get(component) || null,
        })),
        unmodelled: entries(unmodelled).map(([component, files]) => ({ component, files, declared: declared.get(component) || null })),
        unowned,
    };
};

/**
 * @param {ReturnType<typeof impactOf>} impact
 * @returns {string[]}
 */
export const impactProblems = impact => [
    ...impact.components.filter(entry => !entry.model_changed && !entry.declared)
        .map(entry => `formal/${entry.component} models ${entry.files.join(', ')}, but nothing under formal/${entry.component}/ changed. `
            + `Update the model or table first, or state why the behaviour it models is unchanged: "Model-Impact: none (${entry.component}): <reason>"`),
    ...impact.unowned.map(path => `${path} is in no formal/*/manifest.json "owns" list and no formal/inventory.json component. `
        + 'Add it to the manifest of the component it belongs to, or to the inventory'),
];

/**
 * @param {ReturnType<typeof impactOf>} impact
 * @returns {string[]}
 */
export const impactWarnings = impact => impact.unmodelled.filter(entry => !entry.declared)
    .map(entry => `${entry.files.join(', ')} belong to ${entry.component}, which has no model yet, so new behaviour there is not checked. `
        + `Model it with ${SYNC.modelHint}, or state "Model-Impact: none (${entry.component}): <reason>"`);

/**
 * @param {{ base?: string, all?: boolean }} options
 * @returns {{ tla: string[], lean: string[] }}
 */
export const ciPlan = ({ base, all } = {}) => {
    const dirs = componentDirs().map(dir => ({ name: basename(dir), kind: readJson(join(dir, 'manifest.json')).kind }));
    const odd = dirs.filter(dir => !/^[a-z0-9][a-z0-9-]*$/.test(dir.name));
    let selected = dirs;

    if (odd.length > 0) {
        throw new Error(`component folder names must be lowercase letters, digits and hyphens: ${odd.map(dir => dir.name).join(', ')}`);
    }

    if (!all) {
        const changed = changedFiles({ base });
        const touched = new Set(changed.filter(path => path.startsWith('formal/')).map(path => path.split('/')[1]));
        const everything = changed.some(path => path === SYNC.ciWorkflow || path === 'formal/tools/ci-check.sh');

        selected = everything ? dirs : dirs.filter(dir => touched.has(dir.name));
    }

    return {
        tla: selected.filter(dir => dir.kind === 'tla').map(dir => dir.name),
        lean: selected.filter(dir => dir.kind === 'lean').map(dir => dir.name),
    };
};

const option = (args, name) => {
    const index = args.indexOf(name);

    return index === -1 ? undefined : args[index + 1];
};

const options = (args, name) => args.flatMap((arg, index) => (arg === name && args[index + 1] !== undefined ? [args[index + 1]] : []));

const runImpact = args => {
    const scope = { base: option(args, '--base'), staged: args.includes('--staged'), worktree: args.includes('--worktree') };
    const changed = changedFiles(scope);
    const commitMessages = scope.base ? git('log', '--format=%B', `${git('merge-base', scope.base, 'HEAD').trim()}..HEAD`) : '';
    const declarations = [commitMessages, ...options(args, '--declarations-env').map(name => process.env[name] || '')].join('\n');
    const impact = impactOf(changed, declarations);
    const problems = impactProblems(impact);
    const warnOnly = args.includes('--warn-only');

    if (args.includes('--json')) {
        process.stdout.write(`${JSON.stringify({ ...impact, problems, warnings: impactWarnings(impact) }, null, 2)}\n`);
    } else {
        impact.components.forEach(entry => process.stdout.write(`formal/${entry.component}: ${entry.model_changed ? 'model changed' : entry.declared ? `declared unchanged: ${entry.declared}` : 'MODEL NOT CHANGED'} (${entry.files.join(', ')})\n`));
        impactWarnings(impact).forEach(warning => process.stderr.write(`WARN ${warning}\n`));
        problems.forEach(problem => process.stderr.write(`${warnOnly ? 'WARN' : 'FAIL'} ${problem}\n`));
        process.stdout.write(`model-sync impact: ${problems.length === 0 ? 'ok' : `${problems.length} problem(s)${warnOnly ? ' (report-only)' : ''}`}\n`);
    }

    return problems.length === 0 || warnOnly ? 0 : 1;
};

const main = argv => {
    const [command, ...args] = argv;

    if (command === 'owner') {
        const { owners, pending } = ownerIndex();

        args.forEach(path => {
            const relativePath = toPosix(relative(REPO_ROOT, resolve(path)));

            process.stdout.write(`${JSON.stringify({ path: relativePath, components: owners.get(relativePath) || [], inventory: pending.get(relativePath) || null })}\n`);
        });

        return 0;
    }

    if (command === 'impact') {
        return runImpact(args);
    }

    if (command === 'ci-plan') {
        const plan = ciPlan({ base: option(args, '--base'), all: args.includes('--all') });

        process.stdout.write(`tla=${plan.tla.join(' ')}\nlean=${plan.lean.join(' ')}\n`);

        return 0;
    }

    if (command === 'hash') {
        process.stdout.write(`${modelHash(resolve(args[0]))}\n`);

        return 0;
    }

    if (command === 'seal-table') {
        args.forEach(sealTable);

        return 0;
    }

    if (command === 'seal-test') {
        sealTest(args[0], args[1], args[2]);

        return 0;
    }

    if (command === 'check' || command === 'check-e2e' || command === 'check-run') {
        const problems = command === 'check' ? checkAll(args[0]) : command === 'check-run' ? checkRun(args) : checkE2e(args[0]);

        problems.forEach(problem => process.stderr.write(`FAIL ${problem}\n`));
        process.stdout.write(`model-sync ${command}: ${problems.length === 0 ? 'ok' : `${problems.length} problem(s)`}\n`);

        return problems.length === 0 ? 0 : 1;
    }

    process.stderr.write([
        'usage: model-sync.mjs hash <dir> | seal-table <file>... | seal-test <spec> <component-dir> <trace> | check [dir] | check-e2e <report.json> | check-run <report>...',
        '       model-sync.mjs owner <path>... | impact [--base <ref> | --staged | --worktree] [--declarations-env <VAR>] [--warn-only] [--json]',
        '       model-sync.mjs ci-plan [--base <ref> | --all]',
    ].join('\n') + '\n');

    return 2;
};

const isEntryPoint = () => {
    try {
        return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
};

if (isEntryPoint()) {
    process.exitCode = main(process.argv.slice(2));
}
