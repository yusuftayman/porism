// Runs a workflow script with stub agents that answer with the smallest value their schema allows, and fails when a
// prompt carries "undefined", "[object Object]" or "NaN" (a config value the script reads but the args do not have).
// usage: node scripts/workflow-dryrun.mjs <workflow.js> <args.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [file, argsFile] = process.argv.slice(2);
if (!file || !argsFile) {
    process.stderr.write('usage: node workflow-dryrun.mjs <workflow.js> <args.json>\n');
    process.exit(2);
}
const args = JSON.parse(readFileSync(argsFile, 'utf8'));
const sample = schema => {
    if (!schema) return 'stub';
    const type = Array.isArray(schema.type) ? schema.type.find(t => t !== 'null') : schema.type;
    if (schema.enum) return schema.enum[0];
    if (type === 'object') return Object.fromEntries(Object.entries(schema.properties || {}).map(([key, value]) => [key, sample(value)]));
    if (type === 'array') return [];
    if (type === 'integer' || type === 'number') return 0;
    if (type === 'boolean') return false;
    return 'stub';
};
const prompts = [];
const agent = async (prompt, opts = {}) => {
    prompts.push({ label: opts.label, prompt });
    return opts.schema ? sample(opts.schema) : 'stub';
};
const parallel = async thunks => Promise.all(thunks.map(thunk => thunk()));
const pipeline = async (items, ...stages) => Promise.all(items.map(async item => {
    let value = item;
    for (const stage of stages) value = await stage(value, item);
    return value;
}));
const source = readFileSync(file, 'utf8').replace(/^export const meta/m, 'const meta');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const run = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', source);
const result = await run(args, agent, parallel, pipeline, () => {}, () => {});
const bad = prompts.flatMap(({ label, prompt }) => ['undefined', '[object Object]', 'NaN']
    .filter(token => prompt.includes(token)).map(token => `${label}: "${token}" near ...${prompt.slice(Math.max(0, prompt.indexOf(token) - 80), prompt.indexOf(token) + 20).replace(/\n/g, ' ')}...`));
if (process.env.FORMAL_DRYRUN_DUMP) {
    writeFileSync(`${process.env.FORMAL_DRYRUN_DUMP}.${file.split('/').pop()}.txt`, prompts.map(p => `##### ${p.label}\n${p.prompt}`).join('\n\n'));
}
bad.forEach(line => process.stderr.write(`FAIL ${line}\n`));
process.stdout.write(`${file}: ${prompts.length} prompts (${[...new Set(prompts.map(p => String(p.label).split(':')[0]))].join(', ')}), result keys ${Object.keys(result || {}).join(', ')}, ${bad.length} problem(s)\n`);
process.exitCode = bad.length ? 1 : 0;
