#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['node_modules', '.git', '.lake', 'coverage', 'dist', 'test-results', 'playwright-report', 'blob-report', '.nyc_output',
    'vendor', '.phpunit.cache', '__pycache__', '.pytest_cache', '.venv', 'target', 'build']);

/**
 * @param {string} dir
 * @returns {string[]}
 */
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (SKIP.has(entry.name)) {
        return [];
    }

    const path = join(dir, entry.name);

    if (entry.isDirectory()) {
        return walk(path);
    }

    return entry.isFile() ? [path] : [];
});

/**
 * @param {string} root
 * @returns {Record<string, string>}
 */
const hashes = root => Object.fromEntries(walk(root)
    .map(path => [relative(root, path), createHash('sha256').update(readFileSync(path)).digest('hex')]));

/**
 * @param {string[]} argv
 * @returns {number}
 */
const main = ([command, file, root = process.cwd()]) => {
    if (command === 'save' && file) {
        writeFileSync(file, `${JSON.stringify(hashes(root))}\n`);

        return 0;
    }

    if (command === 'diff' && file) {
        const before = JSON.parse(readFileSync(file, 'utf8'));
        const after = hashes(root);
        const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
            .filter(path => before[path] !== after[path])
            .map(path => ({ path, change: !before[path] ? 'added' : (!after[path] ? 'deleted' : 'modified') }))
            .sort((a, b) => (a.path < b.path ? -1 : 1));

        process.stdout.write(`${JSON.stringify(changed)}\n`);

        return 0;
    }

    process.stderr.write('usage: snapshot.mjs save|diff <snapshot-file> [root]\n');

    return 2;
};

process.exitCode = main(process.argv.slice(2));
