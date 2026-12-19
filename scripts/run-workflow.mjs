#!/usr/bin/env node
// Runs a porism workflow with any coding agent that has a headless CLI mode.
//
// Every agent() step of the workflow becomes one run of the agent CLI: the prompt goes in on stdin, and when the step
// needs structured output the prompt asks for one JSON object in a ```json block at the end of the reply. The result
// is written as JSON, and the journal uses the same events as Claude Code's Workflow tool, so save-output.mjs and the
// report read it the same way.
//
// usage: node scripts/run-workflow.mjs <workflow.js> <args.json> [--agent <preset> | --cmd "<command>"]
//                                      [--concurrency 4] [--out <dir>] [--timeout-min 45] [--cwd <dir>]
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

// The prompt arrives on stdin. Each preset lets the agent edit files and run commands without asking, which the model
// steps need; run them only inside the pilot and slot worktrees the kit creates.
export const PRESETS = {
    claude: 'claude -p --permission-mode bypassPermissions',
    codex: 'codex exec --full-auto -',
    gemini: 'gemini --yolo',
    cursor: 'cursor-agent -p --force',
    opencode: 'opencode run',
};

const flag = (argv, name, fallback) => {
    const index = argv.indexOf(name);

    return index === -1 ? fallback : argv[index + 1];
};

export const schemaNote = schema => `

When you are done, end your reply with exactly one JSON object that matches this JSON Schema, inside a \`\`\`json fenced block, and nothing after it:
\`\`\`json
${JSON.stringify(schema)}
\`\`\``;

export const lastJson = text => {
    const blocks = [...String(text).matchAll(/```json\s*\n([\s\S]*?)```/g)].map(match => match[1]);
    const candidates = blocks.length ? blocks : [String(text).slice(String(text).lastIndexOf('\n{') + 1)];

    for (const candidate of candidates.reverse()) {
        try {
            return JSON.parse(candidate.trim());
        } catch {
            // try the previous block
        }
    }

    return undefined;
};

export const missingKeys = (schema, value) => {
    if (!schema || schema.type !== 'object') {
        return [];
    }

    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return ['<not an object>'];
    }

    return (schema.required || []).filter(key => !(key in value));
};

const limiter = max => {
    let active = 0;
    const queue = [];
    const next = () => {
        if (active >= max || queue.length === 0) {
            return;
        }

        active += 1;
        const { task, done, fail } = queue.shift();

        task().then(done, fail).finally(() => {
            active -= 1;
            next();
        });
    };

    return task => new Promise((done, fail) => {
        queue.push({ task, done, fail });
        next();
    });
};

const runCommand = (command, prompt, { cwd, timeoutMs }) => new Promise(resolveRun => {
    const child = spawn('sh', ['-c', command], { cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
        try {
            process.kill(-child.pid, 'SIGTERM');
        } catch {
            // already gone
        }
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', (code, signal) => {
        clearTimeout(timer);
        resolveRun({ code, signal, stdout, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
});

const main = async argv => {
    const [file, argsFile] = argv;

    if (!file || !argsFile) {
        process.stderr.write(`usage: node run-workflow.mjs <workflow.js> <args.json> [--agent ${Object.keys(PRESETS).join('|')} | --cmd "<command>"] [--concurrency 4] [--out <dir>] [--timeout-min 45] [--cwd <dir>]\n`);

        return 2;
    }

    const preset = flag(argv, '--agent', process.env.PORISM_AGENT || 'claude');
    const command = flag(argv, '--cmd', process.env.PORISM_AGENT_CMD || PRESETS[preset]);

    if (!command) {
        process.stderr.write(`unknown agent preset "${preset}"; use --cmd "<command that reads the prompt on stdin>"\n`);

        return 2;
    }

    const concurrency = Number(flag(argv, '--concurrency', process.env.PORISM_CONCURRENCY || 4));
    const timeoutMs = Number(flag(argv, '--timeout-min', 45)) * 60 * 1000;
    const name = basename(file).replace(/\.workflow\.js$/, '');
    const runId = `run-${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const outDir = resolve(flag(argv, '--out', join('.porism-runs', runId)));
    const cwd = resolve(flag(argv, '--cwd', process.cwd()));
    const args = JSON.parse(readFileSync(argsFile, 'utf8'));
    const journal = join(outDir, 'journal.jsonl');
    const slot = limiter(Number.isInteger(concurrency) && concurrency > 0 ? concurrency : 4);
    let counter = 0;

    mkdirSync(join(outDir, 'agents'), { recursive: true });
    writeFileSync(journal, '');

    const event = value => appendFileSync(journal, `${JSON.stringify({ ...value, at: new Date().toISOString() })}\n`);
    const log = message => process.stderr.write(`[${name}] ${message}\n`);

    const agent = (prompt, opts = {}) => slot(async () => {
        const key = `a${String(counter += 1).padStart(4, '0')}`;
        const label = opts.label || key;
        const full = opts.schema ? `${prompt}${schemaNote(opts.schema)}` : prompt;

        event({ type: 'started', key, label, phase: opts.phase || null });
        log(`start ${label}`);

        for (let attempt = 1; attempt <= 2; attempt += 1) {
            const started = Date.now();
            const run = await runCommand(command, full, { cwd, timeoutMs });
            const base = join(outDir, 'agents', `${key}-${label.replace(/[^a-zA-Z0-9_.-]/g, '_')}-${attempt}`);

            writeFileSync(`${base}.prompt.md`, full);
            writeFileSync(`${base}.out.txt`, `${run.stdout}\n--- stderr ---\n${run.stderr}`);

            if (run.code !== 0) {
                log(`${label}: agent exited ${run.code ?? run.signal} (attempt ${attempt})`);
                continue;
            }

            if (!opts.schema) {
                event({ type: 'result', key, label, result: run.stdout.trim(), seconds: Math.round((Date.now() - started) / 1000) });
                log(`done ${label}`);

                return run.stdout.trim();
            }

            const value = lastJson(run.stdout);
            const missing = value === undefined ? ['<no JSON block>'] : missingKeys(opts.schema, value);

            if (missing.length === 0) {
                event({ type: 'result', key, label, result: value, seconds: Math.round((Date.now() - started) / 1000) });
                log(`done ${label}`);

                return value;
            }

            log(`${label}: reply has no valid JSON (${missing.join(', ')}); attempt ${attempt}`);
        }

        event({ type: 'error', key, label });

        return null;
    });

    const parallel = thunks => Promise.all(thunks.map(thunk => thunk().catch(error => {
        log(`a parallel task threw: ${error.message}`);

        return null;
    })));
    const pipeline = (items, ...stages) => Promise.all(items.map(async item => {
        let value = item;

        for (const stage of stages) {
            value = await stage(value, item);
        }

        return value;
    }));
    const phase = title => log(`== ${title}`);

    const source = readFileSync(file, 'utf8').replace(/^export const meta/m, 'const meta');
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const workflow = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', source);

    log(`agent: ${command} | concurrency ${concurrency} | out ${outDir}`);
    const result = await workflow(args, agent, parallel, pipeline, phase, log);
    const output = join(outDir, 'output.json');

    writeFileSync(output, `${JSON.stringify({ result }, null, 1)}\n`);
    process.stdout.write(`${output}\n`);

    return 0;
};

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);

if (isMain) {
    main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
        process.stderr.write(`${error.stack || error}\n`);
        process.exitCode = 1;
    });
}
