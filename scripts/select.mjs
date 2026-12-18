import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const [resultFile] = process.argv.slice(2);
if (!resultFile) {
    process.stderr.write('usage: node select.mjs <formal-inventory workflow output file>\n');
    process.exit(2);
}
const raw = JSON.parse(readFileSync(resultFile, 'utf8'));
const inventory = raw.result?.inventory || raw.inventory || raw;
if (!Array.isArray(inventory?.components)) {
    process.stderr.write(`${resultFile}: no "components" array; pass the formal-inventory workflow output file\n`);
    process.exit(2);
}
const since = config.scope?.since;
const recent = since
    ? new Set(execFileSync('git', ['-C', config.pilot, 'log', `--since=${since}`, '--name-only', '--format=', config.base.ref, '--', config.srcDir],
        { encoding: 'utf8', timeout: 60_000 }).split('\n').filter(Boolean))
    : null;

inventory.components.forEach(component => {
    component.recent_files = recent ? component.files.filter(file => recent.has(file)) : component.files;
});

const doc = {
    schema: 'formal-inventory@1',
    repo: config.repoName,
    base: config.base.label,
    generated_by: 'formal-inventory.workflow.js',
    generated_at: new Date().toISOString().slice(0, 10),
    scope: since ? `components that own a ${config.srcDir} file changed on ${config.base.ref} since ${since}` : 'every component',
    components: inventory.components.map(({ recent_files: recentFiles, ...rest }) => ({ ...rest, recent: recentFiles.length > 0 })),
    notes: inventory.notes || [],
};
writeFileSync(join(config.pilot, 'formal', 'inventory.json'), `${JSON.stringify(doc, null, 2)}\n`);

const selected = inventory.components.filter(component => component.kind !== 'none' && component.status !== 'done' && component.recent_files.length > 0)
    .sort((a, b) => a.order - b.order);
writeFileSync(join(config.scratch, 'selected.json'), `${JSON.stringify(selected.map(component => component.id))}\n`);
process.stdout.write(`${JSON.stringify({
    components: inventory.components.length,
    selected: selected.length,
    kinds: selected.reduce((acc, component) => ({ ...acc, [component.kind]: (acc[component.kind] || 0) + 1 }), {}),
    skipped_not_recent: inventory.components.filter(c => c.kind !== 'none' && !c.recent_files.length).map(c => c.id),
    none: inventory.components.filter(c => c.kind === 'none').map(c => c.id),
    done: inventory.components.filter(c => c.status === 'done').map(c => c.id),
    selected_ids: selected.map(component => component.id),
}, null, 2)}\n`);
