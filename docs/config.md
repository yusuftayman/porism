# `formal-kit.config.json`

`examples/shop/formal-kit.config.json` is a complete example. Paths are absolute. The scripts find the config through
`FORMAL_KIT_CONFIG`, then `./formal-kit.config.json`, then the kit folder.

## Paths and scope

| Key | Meaning |
|---|---|
| `repoName` | Short name of the target repo; used in prompts and the report title |
| `pilot` | A detached worktree of the target repo at `base.ref`, with dependencies installed. Harvested models land here |
| `slots` | Folder for one worktree per component while the model workflow runs |
| `scratch` | Run state outside the repo: slices, snapshots, sort files, saved workflow outputs, the report |
| `workspaceScratch` | A folder inside the Claude Code working directory: the Workflow tool reads scripts and args only from there |
| `srcDir` | The source folder the inventory splits into components (`src`, `app`, `internal`, `.` …) |
| `base.ref` / `base.label` | The git ref the run models, and how prompts and reports name it |
| `scope.since` | Optional date: select only components that own a file changed on `base.ref` since then |
| `slice.budgetLines` / `slice.maxFiles` | Size of one inventory reader's slice (default 5500 lines, 30 files) |
| `slice.extensions` | Optional list such as `[".ts", ".tsx"]`; only these files are sliced |
| `slice.exclude` | Optional regular expression of paths to leave out (generated code, fixtures) |
| `slotLinks` | Folders symlinked from the pilot into each slot instead of copied (default `["node_modules"]`; add `vendor`, `.venv`) |
| `slotExcludes` | Extra folders rsync leaves out of a slot |
| `tools.tlaJar` / `tools.elanBin` | Path to `tla2tools.jar` and to elan's `bin` folder |
| `templates` | Path to `examples/shop` of this kit (or your own templates with the same layout) |
| `priorReport`, `priorNotes`, `priorHint` | Optional earlier analysis the history agent re-checks and the inventory reads |
| `report.title`, `report.file` | Optional report title and file name |
| `report.journalRoot`, `report.runIds` | For `scripts/report/extract.py`: where Claude Code keeps workflow journals and which runs to read |
| `live.guard` | For the live phase: `readPost` (POST paths that only read), `alwaysAllow`, `allowDelete` (regular expressions) |

## `profile`: what the agents read

Write each value as you would brief an engineer new to the repo. Plain sentences; the agents follow them literally.

| Key | Meaning |
|---|---|
| `about` | One line: what the repo is and who uses it |
| `forbidden` | Commands that must never run: dev servers, deploys, e2e suites, anything that reaches a live service |
| `sortForbidden` | The same for the read-only sort agent |
| `conventions` | Code style and test conventions new spec files must follow |
| `tests.rules` | The runner and how a model spec mounts the real code (what may be faked, what may not) |
| `tests.layout` | Where tests live today |
| `tests.newSpecs` / `tests.specPlacement` | Where new formal specs go and how they are named |
| `tests.specRegex` | Regular expression matching new formal spec paths; the harvest accepts only these outside `formal/` |
| `tests.formalSpecDir` | Folder of the sync test and shared formal specs |
| `tests.syncSpec` | Path of the sync test from `adapters/<runner>/` |
| `tests.knownViolation` | The runner's known-violation helper, for example `it.fails` |
| `tests.runCmd` / `tests.lintCmd` | Commands with `{specs}` replaced by space-separated spec paths |
| `tests.staticCmd` | Optional static analysis command with `{specs}` |
| `tests.partialRunNote` | Anything the agents must know when they run a subset (coverage thresholds that fail partial runs …) |
| `tests.cachePaths` | Regular expressions of runner cache files a slot may write (`^\\.phpunit\\.result\\.cache$`) |
| `usage.callers`, `usage.stored`, `usage.inputs`, `usage.outputs`, `usage.expectationsExample` | What counts as a real caller, real stored data, the inputs and outputs that matter, and an example expectation |
| `usage.expectedSource` | Optional sentence naming where expected behaviour comes from (a spec, the system being ported …) |
| `research.history.since` | How far back the history agent reads `git log` (default `18 months ago`) |
| `research.history.ticketPattern` | Regular expression of issue references in commit subjects (`#[0-9]+`, `[A-Z]+-[0-9]+`) |
| `research.history.issues` | Optional command with `{query}` that searches issues, for example `gh issue list --repo owner/name --state all --search "{query}"` |
| `research.history.view` | Optional command that reads one issue, for example `gh issue view` |
| `research.history.docs` | Folders or files where written rules live (`docs/`, `adr/`, `README.md`) |
| `research.consumers.subject` | What the consumer map is about; with no `repos` and no `tools` the consumer phase is skipped |
| `research.consumers.repos` | Absolute paths of read-only checkouts of repos that call this one |
| `research.consumers.callers` / `readers` / `stored` | Optional extra guidance for each part of the consumer map |
| `research.tools` | Optional free text naming any extra tool the agents may use (a code-search MCP, an internal CLI) |
| `inventory.*` | `ruleWho`, `ruleExamples`, `reliedOnBy`, `componentExamples`, `mergeExample`, `sharedModules`, `riskOrder`: how to think about components and what to model first |
| `live.*` | Only for the live phase: `hosts`, `neverHosts`, `envNote`, `baseNote`, `deployedRef`, `baseRef`, `deployedNote`, `patchExample`, `surfaces` |
