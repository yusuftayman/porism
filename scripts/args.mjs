import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const here = dirname(fileURLToPath(import.meta.url));
const KIT = join(here, '..');
const OUT = join(config.workspaceScratch, 'args');
const [command, ...rest] = process.argv.slice(2);
const flag = name => {
    const index = rest.indexOf(name);
    return index === -1 ? null : rest[index + 1];
};
const write = (name, value) => {
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${name}.json`);
    writeFileSync(file, `${JSON.stringify(value)}\n`);
    process.stdout.write(`${file} (${JSON.stringify(value).length} bytes)\n`);
};
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const profile = { repoName: config.repoName, srcDir: config.srcDir, ...config.profile };
const inventory = () => readJson(join(config.pilot, 'formal', 'inventory.json')).components;

const commands = {
    'install-workflows': () => {
        const dest = join(config.workspaceScratch, 'workflows');
        mkdirSync(dest, { recursive: true });
        readdirSync(join(KIT, 'workflows')).forEach(file => copyFileSync(join(KIT, 'workflows', file), join(dest, file)));
        process.stdout.write(`${dest}\n`);
    },
    inventory: () => write('inventory', {
        repo: config.pilot,
        ...(rest.includes('--packed') ? {
            slicesPacked: Object.fromEntries(Object.entries(readJson(join(config.scratch, 'slices.json'))).map(([name, files]) => {
                const dirs = {};
                files.forEach(file => {
                    const at = file.lastIndexOf('/');
                    const dir = at === -1 ? '.' : file.slice(0, at);
                    const base = file.slice(at + 1);
                    if (base.includes(' ')) {
                        throw new Error(`--packed: cannot pack ${file} (a space in the file name)`);
                    }
                    dirs[dir] = dirs[dir] ? `${dirs[dir]} ${base}` : base;
                });
                return [name, dirs];
            })),
            profile: { repoName: config.repoName, about: config.profile.about, inventory: config.profile.inventory, tests: { layout: config.profile.tests.layout } },
        } : {
            slices: readJson(join(config.scratch, 'slices.json')),
            profile,
        }),
        prior: config.priorHint || '',
        existing: (() => {
            const listFile = join(config.pilot, 'formal', 'components.txt');
            const invFile = join(config.pilot, 'formal', 'inventory.json');
            if (!existsSync(listFile) || !existsSync(invFile)) {
                return [];
            }
            const done = new Set(readFileSync(listFile, 'utf8').split('\n').filter(Boolean));
            return inventory().filter(entry => done.has(entry.id))
                .map(({ id, title, kind, files }) => ({ id, title, kind, files }));
        })(),
    }),
    model: () => {
        const flagValues = new Set(rest.filter((arg, index) => index > 0 && rest[index - 1].startsWith('--')));
        const selected = rest.filter(arg => !arg.startsWith('--') && !flagValues.has(arg));
        const ids = selected.length ? selected : readJson(join(config.scratch, 'selected.json'));
        const part = flag('--part');
        const [index, total] = part ? part.split('/').map(Number) : [1, 1];
        const size = Math.ceil(ids.length / total);
        const chosen = ids.slice((index - 1) * size, index * size);
        if (!chosen.length) {
            throw new Error(`part ${index}/${total} of ${ids.length} component(s) is empty`);
        }
        const inv = inventory();
        const consumersFile = flag('--consumers');
        const extend = rest.includes('--extend');
        const specsOf = id => {
            const file = join(config.pilot, 'formal', id, 'manifest.json');
            if (!existsSync(file)) {
                throw new Error(`--extend: no formal/${id}/manifest.json on the pilot`);
            }
            const manifest = readJson(file);
            return [...(manifest.tables || []), ...(manifest.models || [])].map(entry => entry.spec).filter(Boolean);
        };
        write(`model-${index}-of-${total}`, {
            tlaJar: config.tools?.tlaJar,
            elanBin: config.tools?.elanBin,
            snapshotDir: join(config.scratch, 'snapshots'),
            sortDir: join(config.scratch, 'sort'),
            bugsExample: config.bugsExample || null,
            base: config.base.label,
            templates: config.templates,
            priorReport: config.priorReport || null,
            priorNotes: config.priorNotes || [],
            profile,
            ...(consumersFile && existsSync(consumersFile) ? { consumers: readJson(consumersFile) } : {}),
            ...(extend ? { existingSpecs: [...new Set(chosen.flatMap(specsOf))] } : {}),
            components: chosen.map(id => {
                const found = inv.find(entry => entry.id === id);
                if (!found) {
                    throw new Error(`no component ${id} in formal/inventory.json`);
                }
                return { repo: join(config.slots, id), component: { id, title: found.title, kind: found.kind, status: extend ? 'modelled-partial' : (found.status || 'todo') } };
            }),
        });
        mkdirSync(join(config.scratch, 'sort'), { recursive: true });
    },
    live: () => {
        const sortDir = join(config.scratch, 'sort');
        const rank = readdirSync(sortDir).filter(file => file.endsWith('.json')).map(file => {
            const doc = readJson(join(sortDir, file));
            const rules = (doc.rules || []).filter(rule => ['bug', 'owner-decision'].includes(rule.label));
            return { id: doc.component, high: rules.filter(rule => rule.severity === 'high').length, all: rules.length };
        }).filter(row => row.id && row.all).sort((a, b) => b.high - a.high || b.all - a.all);
        const only = rest.filter(arg => !arg.startsWith('--'));
        write('live', {
            batch: Number(flag('--batch') || 4),
            pilot: config.pilot,
            sortDir,
            evidenceDir: join(config.workspaceScratch, 'live', 'evidence'),
            profile,
            components: only.length ? only : rank.map(row => row.id),
        });
    },
};

if (!commands[command]) {
    process.stderr.write('usage: node args.mjs install-workflows | inventory | model [--part 1/2] [--consumers <file>] [ids...] | live [--batch 4] [ids...]\n');
    process.exit(2);
}
commands[command]();
