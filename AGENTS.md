# porism for coding agents

This file is for any coding agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot, OpenCode …) asked to run
porism on a repository, or to work on porism itself.

## Running porism on a repository

The three workflows in `workflows/` hold the whole method: every prompt, every schema and the order of the steps.
There are two ways to run them.

1. **Headless, any agent CLI (recommended).** `scripts/run-workflow.mjs` runs a workflow and sends each step to an
   agent CLI, many at once:

   ```bash
   node scripts/run-workflow.mjs workflows/formal-model-component.workflow.js <args.json> --agent claude
   node scripts/run-workflow.mjs <workflow> <args.json> --agent codex      # or gemini, cursor, opencode
   node scripts/run-workflow.mjs <workflow> <args.json> --cmd "<any command that reads the prompt on stdin>"
   ```

2. **Inside Claude Code**, the Workflow tool runs the same files natively: run the Workflow at
   `<workspaceScratch>/workflows/<name>.workflow.js` with the args file's JSON as args.

Follow the README's "Run it on your repo" steps for the config, slots, harvest and checks around each workflow.

## Doing a step by hand (IDE agents)

An agent without a headless mode can still do one component at a time. Run
`node scripts/workflow-dryrun.mjs <workflow> <args.json>` with `FORMAL_DRYRUN_DUMP=/tmp/porism-prompts` to write
every prompt to a file, then carry out the prompts in order, in the component's slot, and save each answer as the
JSON its schema asks for. Never skip the verify and sort steps.

## Rules every agent must keep

- Write only inside `formal/<component>/`, new spec files the config allows, `formal/components.txt` and the
  components table in `formal/README.md`. Never edit source code, existing tests, CI or packages.
- Run commands in the foreground. Never kill processes by pattern; stop only a process you started, by its PID.
- Take expected behaviour from issues, docs, callers and tests, never only from the code. When the code is the only
  source, record the rule as an assumption.
- Every TLA+ property and Lean theorem needs a negative control that the checker rejects.
- No `sorry`, no `native_decide`, no Mathlib in Lean.
- Never commit or push; a person reviews the result first.

## Working on porism itself

Run `sh scripts/selftest.sh` before you finish (it needs `npm ci` in `examples/shop`, `TLA2TOOLS` and elan for the
checker steps). Keep `examples/shop/formal/tools/` identical to `repo-files/formal/tools/`, and end every file with
a newline.
