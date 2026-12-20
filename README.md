# porism

> *Porism (Greek πόρισμα): a result that follows from a proof.* Here, tests that follow from formal models.

<p align="center">
  <img src="docs/media/porism.gif" width="800" alt="A coding agent turns code into a TLA+ model, TLC finds the path that breaks a rule, and four checks sort each finding before it counts as a bug">
</p>

Coding agents model your code's business rules with **TLA+**, **Lean 4** and **rule tables**, check the models,
then pin every rule to the real code with ordinary tests in your own test runner. A rule the code breaks today runs
as a **known violation**: the suite stays green, and turns red the day someone fixes the bug.

```text
               +----------------+
               |      TLA+      |      orderings, retries, races    <- porism
            +--+----------------+--+
            |   Lean / property    |   pure functions, all inputs   <- porism
         +--+----------------------+--+
         |         end-to-end         |
      +--+----------------------------+--+
      |           integration            |
   +--+----------------------------------+--+
   |                  unit                  |
+--+----------------------------------------+--+
|              types, lint, build              |
+----------------------------------------------+
```

Agents work best when they can check their own work. This kit adds the top rungs of that ladder to a repo that
already has the lower ones, and keeps them honest:

- **Every check is one command with a clear verdict.** `run.sh` per model, `model-sync.mjs check` for the repo, and
  your normal test command for the specs.
- **Every model is shown to catch something.** Each TLA+ property and Lean theorem has a negative control: a
  deliberately broken design the checker must reject. If it does not complain, the model checks something else.
- **Models cannot drift from the code.** Tables and traces are sealed with the model's hash, every rule names the
  test that pins it, and CI fails when a model, its tables and its tests disagree.
- **Expected behaviour comes from somewhere other than the code.** Issues, docs, callers and tests say what the code
  should do; an agent writing both the code and the expectation would get both wrong in the same direction.
- **Findings are sorted before anyone reads them.** An independent agent labels every broken rule as a bug, an owner
  decision, a model error or a duplicate, and model errors are fixed before the report.

## What is checked

Every claim below is enforced by a script, not by convention. `model-sync.mjs check` fails the build when one breaks.

- **TLA+:** every config of every model gives the verdict it declares. `current` configs reproduce today's bugs,
  `must-hold` configs show the fixed design is safe, and every **negative control** must be violated. Each
  counterexample is kept as a trace, sealed with its sha256.
- **Lean 4:** every theorem builds with **no `sorry`** and depends only on Lean's three standard axioms
  (`propext`, `Classical.choice`, `Quot.sound`). `run.sh` checks this with `#print axioms`; `native_decide` and Mathlib
  are not used. Bounded theorems are checked by the kernel with `decide +kernel`.
- **Sealed outputs:** tables and traces carry the sha256 of the model that produced them. Editing either by hand, or
  changing the model without rerunning the checker, fails.
- **Every rule is pinned:** each rule and goal names the test that pins it in your suite, or an `allowed_skips` entry
  with a reason and an owner. A missing test fails.
- **Known violations are live:** a known-violation row passes only while the bug reproduces. The day the code is
  fixed it fails, naming the rule, until the marker is removed.

### Audit a result yourself

```bash
node formal/tools/model-sync.mjs check            # every manifest, hash, trace, table and test reference
sh formal/tools/ci-check.sh <component>...        # rerun TLC / Lean; fails when results differ from what is committed
sh formal/<component>/run.sh <config>             # one TLA+ config with TLC's full output
<your test command> <spec files>                  # the specs on the real code
```

Then read the rules themselves. They are short; check that each says what you mean, and break one on purpose to see
the checker complain.

## What a run leaves in your repo

```
formal/
  README.md               the contract (schemas, hashes, known violations)
  components.txt          every modelled component, sorted
  inventory.json          every source file assigned to one component and a model kind
  sync.json               which files carry behaviour, base branch, CI workflow
  tools/model-sync.mjs    check | impact | ci-plan | hash | seal-table | seal-test | owner
  tools/ci-check.sh       reruns TLC / Lean and fails when the committed results differ
  <component>/            the model, run.sh, result file, traces or tables, manifest.json, README.md, verify.md
test/.../*.table.spec.*   specs that drive the real code with every table row or trace
```

plus a list of findings with severity, the user's steps, evidence and the fix, and an HTML report.

## Try the example first

`examples/shop` is a ten-minute tour, and its three components are the templates the agents copy:

| Component | Kind | Finds |
|---|---|---|
| `checkout` | TLA+ | A retry after a lost response creates a second order |
| `coupon-code` | Lean 4 + fast-check | Nothing: normalising is idempotent and ignores separators, proven over 781 inputs and property-tested beyond |
| `shipping-fee` | rule table | Free shipping "from 50" is not given at exactly 50 |

```bash
cd examples/shop && npm ci
npm test                                                   # 351 passed, 2 expected fail (the two bugs)
node formal/tools/model-sync.mjs check                     # model-sync check: ok
TLA2TOOLS=/path/to/tla2tools.jar sh formal/checkout/run.sh # 8 configs, every verdict as expected
PATH=$HOME/.elan/bin:$PATH sh formal/coupon-code/run.sh    # 4 theorems, no sorry, standard axioms only
```

Fix `>` to `>=` in `src/shippingFee.js` and run `npm test`: the known violation turns red and tells you to drop the
marker. That is the whole loop.

## Requirements

| Tool | Version | Used for |
|---|---|---|
| A coding agent | Claude Code, Codex, Cursor, OpenCode … | Runs the workflows' steps; see [Agents](#agents) |
| Java | 17+ (21 tested) | TLC |
| [`tla2tools.jar`](https://github.com/tlaplus/tlaplus/releases) | 1.8.0 (TLC 2.19) tested | Model checking |
| Lean 4 via [elan](https://github.com/leanprover/elan) | pinned per model in `lean-toolchain` (4.34.1 in the example) | Proofs and generated tables; no Mathlib |
| Node.js | 20+ (22 in CI) | `model-sync.mjs`, the kit's scripts |
| Python | 3.9+ | The report |
| git, rsync | any recent | Worktrees and slots |

Your repo's tests and linter must run from a fresh checkout with one command.

Optional: `gh` (issue history), checkouts of the repos that call yours (consumer map), and the
[chrome-devtools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) (live confirmation of web app bugs).

## Agents

porism is not tied to one agent. The workflows in `workflows/` are plain scripts of prompts and JSON schemas, and two
runners execute them:

| Runner | How |
|---|---|
| `scripts/run-workflow.mjs` | Any agent CLI with a headless mode: each step runs as one CLI call, up to `--concurrency` at once, with JSON answers checked against the step's schema |
| Claude Code's Workflow tool | Runs the same files natively inside a Claude Code session |

| `--agent` preset | Command | Status |
|---|---|---|
| `claude` | `claude -p --permission-mode bypassPermissions` | Run end to end on a sample repo: inventory, model, harvest and merged checks |
| `codex` | `codex exec --sandbox workspace-write -` | Inventory run end to end on a sample repo; model run not yet finished |
| `cursor` | `cursor-agent -p --force` | Not yet tested |
| `opencode` | `opencode run` | Not yet tested |

Any other CLI works with `--cmd "<command that reads the prompt on stdin>"`. The presets let the agent edit files and
run commands without asking, which the model steps need: run them only in the pilot and slot worktrees porism
creates. Codex's sandbox writes only to the working directory, `/tmp` and `$TMPDIR`: when `slots` lives elsewhere, use
`--cmd "codex exec --sandbox workspace-write --add-dir <slots> -"`. IDE agents without a headless mode can follow
[AGENTS.md](AGENTS.md).

## Test runners

| Runner | Known violation | Status |
|---|---|---|
| Vitest | `it.fails` | Run in this repo's selftest on the example |
| Jest 27+ | `itFails` (`adapters/jest/itFails.js`) | Run on the example in a throwaway Jest 29 project |
| Go `testing` | `formaltest.Rule` (`adapters/go/`) | Run in a throwaway module, passing and going red |
| PHPUnit | `FormalRule::check` (`adapters/phpunit/`) | Adapted from a real run; this generalised copy has not been run here |

Any other runner works once it has a known-violation helper and a sync test; see [docs/adapters.md](docs/adapters.md).

## Run it on your repo

Set `export FORMAL_KIT_CONFIG=<path to your config>` once. Each workflow step below runs either through
`scripts/run-workflow.mjs` with your agent, or through Claude Code's Workflow tool (then run from a session whose
working directory contains `workspaceScratch`, since the tool reads scripts only from there).

### 0. Configure (30 minutes)

Copy `examples/shop/formal-kit.config.json` and fill every value for your repo. [docs/config.md](docs/config.md)
explains each key. The `profile` block is what the agents read: write it the way you would brief an engineer new
to the repo (what it is, who calls it, how tests are written, what must never run).

### 1. Pilot worktree and repo files (15 minutes)

```bash
git -C <repo> fetch origin
git -C <repo> worktree add --detach <pilot> <base.ref>
cd <pilot> && <install dependencies>
mkdir -p formal && cp -R <kit>/repo-files/formal/tools formal/tools
cp <kit>/repo-files/formal/README.md formal/README.md     # then fill the three <placeholders>
: > formal/components.txt
printf '{\n  "base": "origin/main",\n  "behaviour": ["^src/.+"]\n}\n' > formal/sync.json
# and the adapter for your runner, from adapters/<runner>/ (see its README)
```

Run the sync test once: it must pass with no component.

### 2. Inventory (about 30 minutes, one workflow)

```bash
node <kit>/scripts/slices.mjs                  # <scratch>/slices.json
node <kit>/scripts/args.mjs install-workflows  # copies the workflows into <workspaceScratch>/workflows
node <kit>/scripts/args.mjs inventory          # <workspaceScratch>/args/inventory.json (--packed for large repos)
```

Run the inventory with your agent:

```bash
node <kit>/scripts/run-workflow.mjs <workspaceScratch>/workflows/formal-inventory.workflow.js \
  <workspaceScratch>/args/inventory.json --agent claude --cwd <pilot>
```

(or, in Claude Code: *run the Workflow at `<workspaceScratch>/workflows/formal-inventory.workflow.js` with the JSON
of `args/inventory.json` as args*). When it finishes, pass its `output.json` on:

```bash
node <kit>/scripts/save-output.mjs inventory <workflow output file>
node <kit>/scripts/select.mjs <scratch>/inventory-result.json   # formal/inventory.json and <scratch>/selected.json
```

Read `formal/inventory.json` before going on. `scope.since` in the config limits the run to components that own a
file changed since that date.

### 3. Slots (5 minutes)

```bash
jq -r '.[]' <scratch>/selected.json | xargs -n 10 node <kit>/scripts/slots.mjs seed
```

One detached worktree per component, with a snapshot of every file taken before any agent writes. The harvest
refuses anything a slot wrote outside its own component.

### 4. Model (hours; plan on 5 to 7 agent runs per component)

A workflow runs at most 10 agents at once. For more than about 20 components, split them into two runs:

```bash
node <kit>/scripts/args.mjs model --part 1/2
```

Start run A with `formal-model-component.workflow.js` (with `run-workflow.mjs`, `--concurrency` sets how many agents
run at once). If consumers are configured, run A builds the consumer map
first; once its `consumers` agent has finished:

```bash
node <kit>/scripts/save-output.mjs consumers <run A dir>/journal.jsonl   # the same journal format from either runner
node <kit>/scripts/args.mjs model --part 2/2 --consumers <scratch>/consumers.json
```

and start run B with that file. Keep the machine awake. A broken run resumes with `resumeFromRunId`; finished agents
replay from cache.

Per component the workflow runs: **spec** ∥ **history** ∥ **usage** → **build** → **verify** (up to two repairs)
→ independent **sort** → **fix** → verify.

### 5. Harvest and merged checks (about 30 minutes)

```bash
node <kit>/scripts/save-output.mjs model <run output>
node <kit>/scripts/post.mjs harvest <ids...>
node <kit>/scripts/post.mjs check <ids...>   # model-sync, tests, lint, checker rerun, final newlines, sort coverage
```

TLC with several workers may find another counterexample on a rerun: compare `same_verdicts`, not `same_result`.
Then remove the slots: `ls <slots> | grep -v _bases | xargs -n 10 node <kit>/scripts/slots.mjs remove`.

### 6. Live confirmation (optional, web apps)

`formal-live-confirm.workflow.js` reproduces each sorted bug in a logged-in test environment, one browser tab per
component, behind a guard that blocks every write and records its payload. See the workflow's prompt for the rules;
`node <kit>/scripts/live/build-install.mjs` builds the guard. Never point it at production.

### 7. Report

```bash
python3 -I <kit>/scripts/report/render_html.py "<subtitle>"   # <scratch>/report/findings.html
```

### 8. Keep it in CI

- `node formal/tools/model-sync.mjs check` and your test command on every pull request.
- `node formal/tools/model-sync.mjs ci-plan --base origin/main` lists the TLA+ and Lean components a change touched;
  run `sh formal/tools/ci-check.sh <components>` on them.
- `node formal/tools/model-sync.mjs impact --base origin/main` fails when a pull request changes code a model owns
  without changing the model, unless the commit says `Model-Impact: none (<component>): <reason>`.

## When it pays off

Most code does not need this. It pays where several things touch the same state and a mistake is expensive:
payments, retries and idempotency, queues and locks, sync, permissions, pricing, parsers and anything that
round-trips. Point `scope.since` or the inventory's `riskOrder` at those first.

## Scope and caveats

- **A model is not the code.** TLC checks the design in the model, usually with small bounds (a few attempts,
  workers or items). The specs tie the model to the real code row by row, but a behaviour the model leaves out is
  not checked.
- **Bounded means bounded.** A `decide +kernel` theorem holds for every input in its domain (for example all 781
  strings up to length 4 in the example) and says nothing beyond it. Property tests carry the rule further, but
  with sampling, not proof.
- **Agents write the specs.** They are told to take expected behaviour from issues, docs, callers and tests rather
  than from the code, and an independent agent sorts every finding, but a wrong rule can still slip through. Treat
  findings as strong leads: read each high-severity one before acting, and have an owner confirm every owner decision.
- **Reachability is argued, not proven.** A finding is labelled a bug only when the sort agent shows a real caller
  can reach it, with file and line. That argument is reviewed, not machine-checked.
- **Trusted base.** TLC, the Lean kernel, your test runner, and the hash checks in `model-sync.mjs`.

## Lessons from real runs

- The consumer map and the usage agent make models precise: they drop inputs no caller sends and turn callers'
  expectations into rules.
- The independent sort removes most false positives. Read every high-severity finding yourself anyway.
- Two runs of 10 agents saturate a 12-core machine; TLC gets `-workers 2`, its own `-metadir` and `-Xmx3g`.
- Agents must run commands in the foreground; a backgrounded shell never wakes them up.
- On a front-end library of about 75 components a full run took two parallel model runs of 4 to 5 hours each and
  roughly 100 M subagent tokens. Budget accordingly, and start with three or four components.

## Repository layout

```text
├── workflows/        # The method as scripts: inventory, per-component modelling, live confirmation
├── scripts/          # Agent runner, slicing, selection, slots, harvest and merged checks, workflow args, report, selftest
├── repo-files/
│   └── formal/       # Copied into your repo: the contract README and tools/ (model-sync, ci-check, snapshot)
├── AGENTS.md         # Instructions for any coding agent running porism
├── adapters/         # Known-violation helpers, sync tests and run/lint wrappers: vitest, jest, phpunit, go
├── examples/shop/    # The worked example; its formal/ components are the templates the agents copy
└── docs/             # Config reference, adapter guide, the method in depth
```

## Status

The method has been used on several production codebases in TypeScript, JavaScript, PHP and Go, where it found
real bugs. This repository is the generalised kit: the scripts, tools, Vitest and Go adapters and the example are
tested here (`sh scripts/selftest.sh`, also in CI), and the three workflows are executed with stub agents to check
every prompt they build. The inventory and model workflows have run end to end with Claude Code on a small sample
repo, where they found a planted race and one more real bug; see [Agents](#agents) for the other CLIs. Reports from
runs on real repos are welcome as issues.

## Contributing

Issues and pull requests are welcome, above all reports from real runs and adapters for more test runners. See
[CONTRIBUTING.md](CONTRIBUTING.md). Run `sh scripts/selftest.sh` before opening a pull request.

## License and disclaimer

Copyright 2026 Yusuf Tayman. Licensed under the [MIT License](LICENSE).

Findings are leads produced by AI agents and model checkers, not guarantees. Review them before changing production
code. TLA+, TLC, Lean and the other tools named here belong to their respective authors; this project is not
affiliated with them.
