#!/usr/bin/env node
// A stand-in agent CLI for tests: reads the prompt on stdin and answers with the smallest value the schema at the
// end of the prompt allows, inside a ```json block, the way run-workflow.mjs asks real agents to.
import { readFileSync } from 'node:fs';

const prompt = readFileSync(0, 'utf8');
const blocks = [...prompt.matchAll(/```json\s*\n([\s\S]*?)```/g)];
const sample = schema => {
    const type = Array.isArray(schema?.type) ? schema.type.find(t => t !== 'null') : schema?.type;
    if (schema?.enum) return schema.enum[0];
    if (type === 'object') return Object.fromEntries(Object.entries(schema.properties || {}).map(([key, value]) => [key, sample(value)]));
    if (type === 'array') return [];
    if (type === 'integer' || type === 'number') return 0;
    if (type === 'boolean') return false;
    return 'stub';
};
if (blocks.length) {
    process.stdout.write(`Done.\n\n\`\`\`json\n${JSON.stringify(sample(JSON.parse(blocks.at(-1)[1])))}\n\`\`\`\n`);
} else {
    process.stdout.write('Done.\n');
}
