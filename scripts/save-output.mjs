import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadConfig } from './config.mjs';

const config = loadConfig();
const [kind, outputFile] = process.argv.slice(2);
const targets = {
    inventory: 'inventory-result.json',
    model: null,
    consumers: 'consumers.json',
    live: 'live/results.json',
};
if (!(kind in targets) || !outputFile) {
    process.stderr.write(`usage: node save-output.mjs ${Object.keys(targets).join('|')} <workflow task output file>\n`);
    process.exit(2);
}
const fromJournal = file => {
    const labels = {};
    let found = null;
    readFileSync(file, 'utf8').split('\n').filter(Boolean).forEach(line => {
        const event = JSON.parse(line);
        if (event.type === 'started') {
            labels[event.key] = event.label;
        } else if (event.type === 'result' && labels[event.key] === 'consumers') {
            found = event.result;
        }
    });
    if (!found) {
        process.stderr.write('the consumers agent has not finished in this journal yet\n');
        process.exit(1);
    }
    return { consumers: found };
};
const raw = outputFile.endsWith('journal.jsonl') ? fromJournal(outputFile) : JSON.parse(readFileSync(outputFile, 'utf8'));
const result = raw.result ?? raw;
const save = (rel, value) => {
    const file = join(config.scratch, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);
    process.stdout.write(`${file}\n`);
};
if (kind === 'model') {
    const stamp = (result.results || []).map(r => r.component).join(',').length;
    save(`runs/model-${stamp}-${(result.results || []).length}.json`, result);
    if (result.consumers) {
        save('consumers.json', result.consumers);
    }
    const bad = (result.results || []).filter(r => r.status !== 'done');
    process.stdout.write(`${(result.results || []).length} components, ${bad.length} not done: ${bad.map(r => `${r.component}=${r.status}`).join(', ')}\n`);
} else if (kind === 'consumers') {
    save(targets.consumers, result.consumers || result);
} else {
    save(targets[kind], result);
}
