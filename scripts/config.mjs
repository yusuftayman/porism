import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export const loadConfig = () => {
    const candidates = [process.env.FORMAL_KIT_CONFIG, join(process.cwd(), 'formal-kit.config.json'), join(here, '..', 'formal-kit.config.json')]
        .filter(Boolean).map(path => resolve(path));
    const file = candidates.find(path => existsSync(path));
    if (!file) {
        process.stderr.write('formal-kit.config.json not found: set FORMAL_KIT_CONFIG or run from the kit folder\n');
        process.exit(2);
    }
    const config = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of ['repoName', 'pilot', 'slots', 'scratch', 'workspaceScratch', 'srcDir', 'base', 'profile']) {
        if (config[key] === undefined) {
            process.stderr.write(`formal-kit.config.json: missing "${key}"\n`);
            process.exit(2);
        }
    }
    return { ...config, file };
};
