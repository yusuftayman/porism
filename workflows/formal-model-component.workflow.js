export const meta = {
  name: 'formal-model-component',
  description: 'Model business components (TLA+, Lean or rule table), verify them, and sort every broken rule into bug, owner decision, model error or duplicate; components run side by side',
  whenToUse: 'New or changed business components of the repo described by args.profile. One detached worktree per component, snapshot saved before launch; see formal/README.md',
  phases: [
    { title: 'Consumers', detail: 'once per run, when sibling repos or tools are configured: who uses this repo, what they pass in and read back, who reads its output' },
    { title: 'Spec', detail: 'read the code, tests, bug history and how callers use it; rules and model design' },
    { title: 'Build', detail: 'model, run.sh, tables, manifest, verify.md, table spec; checks green' },
    { title: 'Verify', detail: 'checker, model-sync, specs, lint, scope guard; up to 2 repairs' },
    { title: 'Sort', detail: 'independent check of every broken rule: reachable, intended, duplicate' },
    { title: 'Fix', detail: 'correct the model errors and duplicates the sort found, then verify again' },
  ],
}

const TLA_JAR = args.tlaJar
const ELAN_BIN = args.elanBin
const SNAP_DIR = args.snapshotDir
const SORT_DIR = args.sortDir
const BUGS_EXAMPLE = args.bugsExample || null
const BASE = args.base || 'main'
const VERIFY_REPAIRS = args.verifyRepairs || 2
const TEMPLATES = args.templates
const SCRATCH_CACHE = (args.profile.tests.cachePaths || []).map(pattern => new RegExp(pattern))
const PRIOR_REPORT = args.priorReport
const PRIOR_NOTES = args.priorNotes || []
const P = args.profile
const T = P.tests
const R = P.research || {}
const H = R.history || {}
const U = R.consumers || {}
const TOOLS_NOTE = R.tools ? ` Besides the shell you may use: ${R.tools}.` : ''
const SIBLINGS = (U.repos || []).length ? `Read-only checkouts of the repos that use this one: ${U.repos.join(', ')}. Search them with grep or rg and cite repo-relative path:line.` : 'No checkout of another repo is configured: callers are the code inside this repo and its public entry points (exports, routes, CLI commands, queue handlers). Say so in notes.'
const testCmd = specs => T.runCmd.replace('{specs}', specs)
const lintCmd = specs => T.lintCmd.replace('{specs}', specs)

const STR_LIST = { type: 'array', items: { type: 'string' } }
const COUNTS = { type: 'object', properties: {
  bug: { type: 'integer' }, owner_decision: { type: 'integer' }, not_reproduced: { type: 'integer' }, model_error: { type: 'integer' }, duplicate: { type: 'integer' },
}, required: ['bug', 'owner_decision', 'not_reproduced', 'model_error', 'duplicate'] }
const SPEC_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['tla', 'lean', 'rule-table', 'none'] },
    kind_reason: { type: 'string' },
    rules: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, text: { type: 'string' }, sources: STR_LIST, code: { type: 'string' },
      expected_status: { type: 'string', enum: ['holds', 'violated', 'unknown'] },
      ticket: { type: ['string', 'null'] }, source_is_code_only: { type: 'boolean' },
    }, required: ['id', 'text', 'sources', 'code', 'expected_status', 'ticket', 'source_is_code_only'] } },
    environment: { type: 'array', items: { type: 'object', properties: {
      input: { type: 'string' }, values: { type: 'string' }, source: { type: 'string' },
    }, required: ['input', 'values', 'source'] } },
    covered_elsewhere: { type: 'array', items: { type: 'object', properties: {
      rule: { type: 'string' }, ref: { type: 'string' },
    }, required: ['rule', 'ref'] } },
    design: { type: 'string' },
    existing_tests: STR_LIST,
    goals_to_tests: { type: 'array', items: { type: 'object', properties: {
      goal: { type: 'string' }, file: { type: ['string', 'null'] }, title: { type: ['string', 'null'] }, skip_reason: { type: ['string', 'null'] },
    }, required: ['goal', 'file', 'title', 'skip_reason'] } },
    verify_items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } },
    assumptions: STR_LIST,
    none_reason: { type: ['string', 'null'] },
  },
  required: ['kind', 'kind_reason', 'rules', 'environment', 'covered_elsewhere', 'design', 'existing_tests', 'goals_to_tests', 'verify_items', 'assumptions', 'none_reason'],
}
const HISTORY_SCHEMA = {
  type: 'object',
  properties: {
    bugs: { type: 'array', items: { type: 'object', properties: {
      key: { type: 'string' }, status: { type: 'string' }, summary: { type: 'string' }, rule: { type: 'string' },
    }, required: ['key', 'status', 'summary', 'rule'] } },
    docs: { type: 'array', items: { type: 'object', properties: { source: { type: 'string' }, rule: { type: 'string' } }, required: ['source', 'rule'] } },
    notes: STR_LIST,
  },
  required: ['bugs', 'docs', 'notes'],
}
const USE_LIST = { type: 'array', items: { type: 'object', properties: {
  repo: { type: 'string' }, file: { type: 'string', description: 'path:line in that repo' }, what: { type: 'string' },
}, required: ['repo', 'file', 'what'] } }
const CONSUMERS_SCHEMA = {
  type: 'object',
  properties: {
    callers: { type: 'array', items: { type: 'object', properties: {
      repo: { type: 'string' }, entry: { type: 'string', description: 'path:line where it calls, mounts or imports one of the public entries' },
      passes: { type: 'string', description: 'every argument, option, flag and setting it passes, with the values' },
      reads: { type: 'string', description: 'results, events and fields it reads back and what it does with them' },
    }, required: ['repo', 'entry', 'passes', 'reads'] } },
    output_readers: USE_LIST,
    stored_data_sources: USE_LIST,
    notes: STR_LIST,
  },
  required: ['callers', 'output_readers', 'stored_data_sources', 'notes'],
}
const USAGE_SCHEMA = {
  type: 'object',
  properties: {
    reached_by: USE_LIST,
    inputs: { type: 'array', items: { type: 'object', properties: {
      input: { type: 'string' }, values: { type: 'string', description: 'the values callers, stored data or upstreams actually produce' }, source: { type: 'string', description: 'repo path:line' },
    }, required: ['input', 'values', 'source'] } },
    output_readers: USE_LIST,
    expectations: { type: 'array', items: { type: 'object', properties: {
      rule: { type: 'string' }, source: { type: 'string', description: 'repo path:line, ticket or doc' },
    }, required: ['rule', 'source'] } },
    unreachable: { type: 'array', items: { type: 'object', properties: {
      input: { type: 'string' }, why: { type: 'string' },
    }, required: ['input', 'why'] } },
    notes: STR_LIST,
  },
  required: ['reached_by', 'inputs', 'output_readers', 'expectations', 'unreachable', 'notes'],
}
const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    files_written: STR_LIST,
    new_spec_files: STR_LIST,
    rules: { type: 'object', properties: { holds: { type: 'integer' }, violated: { type: 'integer' } }, required: ['holds', 'violated'] },
    cases: { type: 'object', properties: { rows: { type: 'integer' }, goals: { type: 'integer' }, properties: { type: 'integer' } }, required: ['rows', 'goals', 'properties'] },
    known_violations: { type: 'integer' },
    checker: { type: 'string' },
    notes: STR_LIST,
  },
  required: ['files_written', 'new_spec_files', 'rules', 'cases', 'known_violations', 'checker', 'notes'],
}
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    checks: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, command: { type: 'string' }, exit: { type: 'integer' }, summary: { type: 'string' },
    }, required: ['name', 'command', 'exit', 'summary'] } },
    changed: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, change: { type: 'string' } }, required: ['path', 'change'] } },
  },
  required: ['checks', 'changed'],
}
const SORT_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    counts: COUNTS,
    to_fix: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, label: { type: 'string', enum: ['model-error', 'duplicate'] }, duplicate_of: { type: ['string', 'null'] }, fix_or_change: { type: 'string' },
    }, required: ['id', 'label', 'duplicate_of', 'fix_or_change'] } },
  },
  required: ['file', 'counts', 'to_fix'],
}
const FIX_SCHEMA = {
  type: 'object',
  properties: {
    applied: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, change: { type: 'string' } }, required: ['id', 'change'] } },
    not_applied: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    counts_after: COUNTS,
    new_spec_files: STR_LIST,
  },
  required: ['applied', 'not_applied', 'counts_after', 'new_spec_files'],
}

const LABELS = `| Label | Use it when |
|---|---|
| bug | A real caller, the real stored data or a real upstream answer can reach it, AND either something written says the rule is intended (an issue, a spec or acceptance criterion, documentation, a test name, a code comment, another code path that does it right), or the effect is plainly wrong: data lost or saved wrong, a success shown for a failure, a crash, a stuck screen, a security exposure |
| owner-decision | The code and the rule disagree, the user can reach it, both behaviours are defensible, and nothing written says which is intended |
| not-reproduced | No test on the real code shows it, and reading the code end to end does not confirm it either |
| model-error | The model or rule is wrong: the input cannot happen from a real caller, the real database or a real upstream (say why: a form request rule, a middleware, a caller that never sends it, an upstream that never answers it), or the rule misreads the code. Say what to change in the model |
| duplicate | Same root cause as another rule, here or in another component's formal/<c>/manifest.json; name it as component:rule-id and give the real label only to the first one |`

let CONSUMERS = null

const runOne = async ({ repo: REPO, component: C }) => {
  const ID = C.id
  const SNAP = `${SNAP_DIR}/${ID}.json`
  const SORT_FILE = `${SORT_DIR}/${ID}.json`
  const EXTEND = C.status === 'modelled-partial'

  const CONTEXT = `Repo: ${REPO} (${P.about}, at ${BASE}, with the uncommitted formal/ models of other components. It may be a detached worktree; that is expected, do not raise it).
formal/README.md is the contract: manifest.json (formal-manifest@1), tlc-result@1, lean-result@1, formal-table@1 and rule-table@1, known_violation rows, the model hash, the generated-test header. formal/tools/model-sync.mjs checks every manifest; formal/inventory.json lists every component and the files it owns.
Templates, read-only, from the kit's example repo (a small shop app in JavaScript; the shape carries over to any language): ${TEMPLATES}/formal/checkout (TLA+: run.sh, configs with roles current / must-hold / negative-control / goal, traces), ${TEMPLATES}/formal/coupon-code (Lean 4 Lake project: lakefile.toml, lean-toolchain, Main.lean printing the tables, run.sh), ${TEMPLATES}/formal/shipping-fee (rule table, no model). Their specs are under ${TEMPLATES}/test/formal/. Copy their shape, never their content.

Hard rules:
- Write only formal/${ID}/**, new spec files you create ${T.newSpecs}, the component list formal/components.txt and the components table in formal/README.md. Never edit ${P.srcDir}/, an existing test, package, test-runner or CI files, or another component's folder.
- ${T.rules}
- ${P.forbidden} Never git add, commit or push. Foreground commands only, never a background shell, and never end your turn waiting for one.
- Other agents run TLC, the test runner and Lean on this machine at the same time. Never kill by pattern (pkill -f, killall, pgrep piped to kill); stop only a process you started, by its PID. Run TLC with JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=<a fresh mktemp -d> -Xmx3g", -workers 2 and its own -metadir; ten checkers share this machine. ${T.partialRunNote}
- TLC: TLA2TOOLS=${TLA_JAR} (no -dumpTrace; reuse the trace converter of ${TEMPLATES}/formal/checkout/run.sh). Lean: PATH=${ELAN_BIN}:$PATH, toolchain as in ${TEMPLATES}/formal/coupon-code/lean-toolchain, no Mathlib, no sorry, no native_decide; a clean build under 8 minutes.
- ${P.conventions}`

  const MODEL_RULES = `Modelling rules (they decide whether the result is trusted):
- Reachable inputs only. Every input the model or a table row admits must be one a real caller (${P.usage.callers}), the stored data as it really is (${P.usage.stored}), or a real upstream answer can produce. Name the source of each input (the caller and its file:line, the request validation that admits it, a setting or feature flag with who turns it on, a stored row or key shape the repo or its neighbours really write, a queued job or event payload a producer really sends). The usage report says which callers and producers reach the component and with what. An input no caller or producer sends is left out. ${P.usage.expectedSource ? P.usage.expectedSource + ' ' : ''}An input blocked elsewhere (a form request rule, a middleware or a feature gate, a caller never sending it, a producer that never writes it) is left out, or modelled together with that guard. A rule is never violated on an input the product cannot produce.
- One rule per root cause. A TLA+ property and the table rows that show the same defect share one rule id. Before you state a rule, search the other components: grep -rn "<file basename>" formal/*/manifest.json formal/*/README.md for every owned and used file. A rule another component already states about the same code is not restated; list it in README.md under "Covered elsewhere" as component:rule-id.
- Expected behaviour comes from a source other than today's code: an issue, project documentation, an upstream or caller contract, a spec or acceptance criterion, a test name, another code path. If the code is the only source, say so and record it as an assumption for the owner.`

  const COMPONENT_TEXT = C.files ? `Component "${ID}": ${C.title}
${C.summary}
Kind proposed by the inventory: ${C.kind} (${C.kind_reason})
Files it owns:
${C.files.join('\n')}
Files it uses:
${(C.uses || []).join('\n') || '(none)'}
Rules the inventory saw:
${(C.rules || []).map(r => `- ${r.text} (${r.source})`).join('\n') || '(none)'}
Existing tests the inventory saw: ${(C.existing_tests || []).join(', ') || '(none)'}
${EXTEND ? `\nThis component is already modelled in formal/${ID}/. Extend it: keep every existing rule, config, goal and row, and add what it does not state yet.` : ''}` : `Component "${ID}": ${C.title}
Kind proposed by the inventory: ${C.kind}
Its full entry is the object with "id": "${ID}" in formal/inventory.json: read it first. "files" are the files it owns, "uses" the files it depends on that other components own, "rules" the rules the inventory saw (with path:line), "existing_tests" the tests the inventory saw, "kind_reason" why the inventory proposed this kind. Other components' entries in the same file tell you who owns a file you use.`

  const [spec, history, usage] = await parallel([
    () => agent(`${CONTEXT}

Write the model spec for this component. Read-only: return JSON, write no files.
${COMPONENT_TEXT}

${MODEL_RULES}

1. Read every owned file in full and the parts of the used files it calls. Find every business rule: branches, guards, validators, caps, payload builders, response handling, mappings, visibility, route middleware, each with path:line in "code".
2. List the tracked tests that already exercise it (${T.layout}; ignore ${T.formalSpecDir} and the spec files written from other models).
3. Decide:
- kind: "tla" for behaviour over time (upstream call ordering, sagas and rollback, jobs and retries, webhooks, caches, concurrent writes, state transitions); "lean" for pure functions over a large input space (compilers, parsers, escaping, round-trips); "rule-table" for finite decision tables; "none" only if there is no business rule at all (give none_reason).
- rules: R-ids with a short kebab suffix. expected_status "violated" only when a source or a plainly wrong effect shows today's code breaks it; give the ticket when there is one.
- environment: every input the model admits, its values and their source.
- design, matching the templates. tla: variables and actions, environment as nondeterminism over reachable values, Fix* constants for the current code vs the fixed design, one Mutant constant per property as its negative control, current configs, a must-hold fixed config, one goal per main user path. lean: functions, theorems, bounded domains, the tables the exe prints, negative-control theorems. rule-table: input columns, expected columns, row bands that hit every boundary on both sides.
- goals_to_tests: each goal mapped to an existing test that asserts its end state (file and exact title), or a skip reason.
- verify_items: what only a person can check (effects in upstream services, data in a real database, behaviour in a deployed environment).`, { label: `spec:${ID}`, phase: 'Spec', schema: SPEC_SCHEMA }),
    () => agent(`${CONTEXT}

Read-only: bug history and written rules for this component. Use the shell (git, grep, rg)${H.issues ? ' and the issue command below' : ''}.${TOOLS_NOTE} At most 15 searches; stop early when they stop finding anything new.
${COMPONENT_TEXT}

1. Fix history: git log --since="${H.since || '18 months ago'}" --format='%h %s' -- <owned files>, then git show --stat for the commits whose subject reads like a fix (fix, bug, regression, revert, hotfix, or an issue reference matching ${H.ticketPattern || '#[0-9]+ or [A-Z]+-[0-9]+'}). For each relevant one: key (the issue reference, or the commit hash when there is none), status ("fixed by <hash>" or "open"), summary, the rule it broke.
${H.issues ? `2. Issues: run ${H.issues} with {query} replaced by the component's main nouns (two or three searches). Read the relevant ones and add them as bugs with their key and state.` : '2. No issue tracker command is configured; skip this step.'}
3. Written rules: ${(H.docs || []).length ? `search ${H.docs.join(', ')}` : 'search README files, docs/ folders and code comments near the owned files'} for statements of the behaviour this component must have; give each as source (path:line) and rule.
${PRIOR_REPORT ? `4. The earlier analysis ${PRIOR_REPORT}${P.priorNote ? ` (${P.priorNote})` : ''}: for every finding on this component's files, check with git log and the code whether ${BASE} still has it, and report it as a bug with its finding id as key and status "open on ${BASE}" or "fixed by <commit>".` : '4. No earlier analysis exists for this repo; skip this step.'}
If a tool fails, say so in notes and return what you have. Never invent a ticket or rule.`, { label: `history:${ID}`, phase: 'Spec', schema: HISTORY_SCHEMA, effort: 'medium' }),
    () => agent(`${CONTEXT}

Read-only: how this component is used, inside this repo and by the repos that use it. ${SIBLINGS}${TOOLS_NOTE} At most 15 searches; stop early when they stop finding anything new.
${COMPONENT_TEXT}

The run-wide consumer map (which repos use this one, what they pass and read, which readers and stored data depend on its output):
${JSON.stringify(CONSUMERS || { notes: ['consumer map unavailable'] })}

1. reached_by: which callers reach this component, and through which entry point, route, job, command, header, feature flag or setting (a caller that never sends the header or never turns on the flag this component needs does not reach it). Use the consumer map first; search only for what it does not answer.
2. inputs: every input that drives this component's rules with the values callers, stored data or upstreams actually produce: ${P.usage.inputs}.
3. output_readers: who reads what this component emits: ${P.usage.outputs}.
4. expectations: rules a caller relies on, with the caller's file:line (${P.usage.expectationsExample}).
5. unreachable: inputs the component's code handles but no caller and no upstream produces, and why.
Cite repo and path:line, read from the files themselves. If a tool fails, say so in notes. Never invent a consumer.`, { label: `usage:${ID}`, phase: 'Spec', schema: USAGE_SCHEMA, effort: 'medium' }),
  ])

  if (!spec) return { component: ID, status: 'aborted', reason: 'spec agent failed' }
  if (spec.kind === 'none') {
    log(`${ID}: no business rule (${spec.none_reason}); nothing to model`)
    return { component: ID, status: 'none', reason: spec.none_reason }
  }

  const relPath = path => (path.startsWith(`${REPO}/`) ? path.slice(REPO.length + 1) : path)
  const SPEC_RE = new RegExp(T.specRegex)
  const specFiles = []
  const knownSpecs = new Set()
  const addSpecs = list => (list || []).map(relPath).filter(path => SPEC_RE.test(path) && !knownSpecs.has(path))
    .forEach(path => { knownSpecs.add(path); specFiles.push(path) })
  const checkerCmd = spec.kind === 'tla'
    ? `T=$(mktemp -d) && JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$T -Xmx3g" TLA2TOOLS=${TLA_JAR} sh formal/${ID}/run.sh; rc=$?; rm -rf "$T"; exit $rc`
    : spec.kind === 'lean' ? `PATH=${ELAN_BIN}:$PATH sh formal/${ID}/run.sh` : null
  const checks = () => `${checkerCmd ? `1. ${checkerCmd}` : '1. (rule table: no checker; skip)'}
2. node formal/tools/model-sync.mjs check
3. ${testCmd(`${T.formalSpecDir} ${specFiles.join(' ') || '<your new spec files>'}`)}
4. ${lintCmd(specFiles.join(' ') || '<your new spec files>')}`

  const build = await agent(`${CONTEXT}

Build the model for this component. You write files.
${COMPONENT_TEXT}

${MODEL_RULES}

Spec (follow it; where the code shows it is wrong, fix it in the model and say so in notes):
${JSON.stringify(spec)}

Bug history (every open or recent bug whose rule this component owns must be reproduced as a violated rule with its ticket, or listed in README.md with the reason it cannot be):
${JSON.stringify(history || { notes: ['history agent failed'] })}

Usage report (callers that reach the component, the values they pass, who reads its output, what callers rely on, inputs nobody produces). The environment of the model follows it: admit the inputs it lists, leave out the ones it marks unreachable, and state its expectations as rules with their consumer as the source. Where it contradicts the spec, follow the usage report and say so in notes. Record in README.md a "Consumers" section listing the callers and readers and the file:line evidence:
${JSON.stringify(usage || { notes: ['usage agent failed'] })}

Deliver in formal/${ID}/, mirroring the template of kind "${spec.kind}":
- the model (TLA+ module and configs/*.cfg, or a Lean Lake project, or the rule table JSON) and, for tla and lean, run.sh that writes the result file, traces and sealed tables the way the templates do;
- manifest.json: every rule with its tests, goals with a test or an allowed_skips entry (reason, owner UNASSIGNED, ticket), negative controls, tables with their spec, obligations, owns = the owned files;
- verify.md with one "## Vn" heading per verify item; README.md with the rules, their sources, every assumption and the "Covered elsewhere" list;
- a table spec that drives the real code with every table row (${T.knownViolation} exactly for rows marked known_violation, each with a ticket or a finding), named after the code it tests ${T.specPlacement};
- add "${ID}" to formal/components.txt (one id per line, sorted) and a row to the components table in formal/README.md.

Negative controls stay small: one per TLA+ property or Lean theorem, at most 6 code mutants for a rule table, each run only against your new specs on a throwaway copy under /tmp. No separate mutation harness, no copy of the repo.
Then run these from ${REPO}, in the foreground, and iterate until all pass:
${checks()}
A current config must give its expected result, every negative control must be violated, every known bug must be reproduced on the current code. Stop once everything passes; do not polish.`, { label: `build:${ID}`, phase: 'Build', schema: BUILD_SCHEMA })

  if (!build) return { component: ID, status: 'aborted', reason: 'build agent failed', spec }
  addSpecs(build.new_spec_files)

  const allowed = path => path.startsWith(`formal/${ID}/`)
    || SCRATCH_CACHE.some(pattern => pattern.test(path))
    || path === 'formal/README.md'
    || path === 'formal/components.txt'
    || (EXTEND && (args.existingSpecs || []).includes(path))

  const runVerifyOnce = round => agent(`${CONTEXT}

Run these commands from ${REPO}, in the foreground, and report each exit code with a short summary (passed, failed and expected-fail counts; the checker's result table). Do not fix anything.
${checks()}
5. node formal/tools/snapshot.mjs diff ${SNAP}   (put its JSON array, parsed, into "changed")`, { label: `verify:${ID}:${round}`, phase: 'Verify', schema: VERIFY_SCHEMA, effort: 'low' })

  const runVerify = async round => {
    const v = await runVerifyOnce(round)
    const fresh = (v ? v.changed : []).filter(c => c.change === 'added' && SPEC_RE.test(relPath(c.path)) && !knownSpecs.has(relPath(c.path))).map(c => c.path)
    if (!fresh.length) return v
    addSpecs(fresh)
    log(`${ID}: verify again with new spec file(s) ${fresh.join(', ')}`)
    return runVerifyOnce(`${round}+specs`)
  }

  const failures = v => {
    if (!v) return ['verify agent failed']
    const bad = v.checks.filter(c => c.exit !== 0 && !/skip/i.test(c.command)).map(c => `${c.name}: exit ${c.exit}: ${c.summary}`)
    const scope = v.changed.filter(c => !allowed(relPath(c.path)) && !(c.change === 'added' && knownSpecs.has(relPath(c.path))))
    return [...bad, ...scope.map(c => `out of scope: ${c.change} ${c.path}`)]
  }

  const verifyAndRepair = async (tag, repairs) => {
    let v = await runVerify(`${tag}1`)
    let problems = failures(v)
    for (let round = 1; round <= repairs && problems.length; round += 1) {
      log(`${ID}: ${problems.length} problem(s) after ${tag || 'build'}; repair ${round}`)
      const fixed = await agent(`${CONTEXT}

Repair component "${ID}" so these checks pass. Revert out-of-scope changes to their exact previous content (list any you cannot). Do not weaken a check, drop a known bug, or mark a passing row as known_violation.
${MODEL_RULES}
Problems:
${problems.join('\n')}
Checks:
${JSON.stringify(v)}
Return the paths of any spec files you added, one per line, as the last lines of your reply.`, { label: `repair:${ID}:${tag}${round}`, phase: 'Verify' })
      if (typeof fixed === 'string') addSpecs(fixed.split('\n').map(s => s.trim()))
      v = await runVerify(`${tag}${round + 1}`)
      problems = failures(v)
    }
    return { verify: v, problems }
  }

  let { verify, problems } = await verifyAndRepair('', VERIFY_REPAIRS)
  if (problems.length) return { component: ID, status: 'failed-verify', kind: spec.kind, problems, verify, build }

  const sort = await agent(`${CONTEXT}

You did not build this model; judge it independently. Read-only in the repo: no edits, no git writes. You may run ${testCmd('<spec files>')} in the foreground, only the specs you need. ${P.sortForbidden} Never TLC or Lean (they just ran; read configs/, traces/ and the result file instead).
Sort every rule of formal/${ID}/manifest.json whose status is "violated". A violated rule means the model says today's code breaks it. Judge from the code, not the model's wording: open the source lines the rule names and walk the path a user takes to reach them. Reachable means reachable from at least one real caller: the README.md "Consumers" section and this usage report say which callers reach the component and with which arguments, flags and stored data; a rule broken only under a flag or argument value no caller passes is a model-error.
Usage report: ${JSON.stringify(usage || { notes: ['usage agent failed'] })}${H.issues ? ` You may read an issue the manifest names with ${H.view || H.issues}, at most 5 calls.` : ''}
Labels:
${LABELS}
A TLA+ property P<n> and a table rule R<n> for one defect count once. Check duplicates against the other components with grep over formal/*/manifest.json for the same src lines.${BUGS_EXAMPLE ? `\nThe standard to match: ${BUGS_EXAMPLE} (sections "Bugs with no ticket", "An owner must decide", "Seen in the code").` : ''}

Write ${SORT_FILE}:
{ "component": "${ID}", "rules": [ { "id", "label", "duplicate_of": "<component:rule-id> | null", "what_happens": "<one plain sentence a product manager understands>", "where": "<src file:line>", "evidence": "<the test that shows it on real code, file and title, and whether you ran it>", "reachable": "yes | no | unknown", "how_to_reach": "<the user's steps, or why it cannot happen>", "intent": "<what written says the rule is intended, with its location, or 'nothing written'>", "ticket": "<key from the manifest or null>", "severity": "high | medium | low", "fix_or_change": "<bug: the fix in one sentence; model-error: what to change in the model>" } ], "notes": "<anything a reviewer must know>" }
Severity: high = data lost or saved wrong, success shown for a failure, security; medium = the user is blocked or misled but can recover; low = cosmetic or a rare edge.
Write { "component": "${ID}", "rules": [], "notes": "no violated rule" } when there is none. Return the file path, the counts, and in to_fix every model-error and duplicate entry.`, { label: `sort:${ID}`, phase: 'Sort', schema: SORT_SCHEMA })
  if (!sort) return { component: ID, status: 'failed-sort', kind: spec.kind, build, verify }

  let fix = null
  if (sort.to_fix.length) {
    log(`${ID}: sort found ${sort.to_fix.length} model error(s) or duplicate(s); fixing`)
    fix = await agent(`${CONTEXT}

The independent sort of component "${ID}" found rules that are model errors or duplicates. Fix the model; this is not a code bug.
${MODEL_RULES}
- model-error: change the model as fix_or_change says (exclude the unreachable input or add the guard that blocks it, or correct the rule), then rerun so the rule's status, rows, ${T.knownViolation} markers, configs and traces match the corrected model.
- duplicate within this component: keep one rule id for the root cause and point its rows, property and tests at it.
- duplicate of another component's rule: drop this component's copy (rule, its property or rows, its tests) and add it to README.md "Covered elsewhere" as component:rule-id.
To fix: ${JSON.stringify(sort.to_fix)}
Then update ${SORT_FILE}: remove the entries you resolved, keep every other entry as it is, and make sure every rule still "violated" in the manifest has exactly one entry. Run these from ${REPO} in the foreground until they pass:
${checks()}`, { label: `fix:${ID}`, phase: 'Fix', schema: FIX_SCHEMA })
    if (fix) addSpecs(fix.new_spec_files)
    const again = await verifyAndRepair('fix-', 1)
    verify = again.verify
    if (again.problems.length) return { component: ID, status: 'failed-verify-after-fix', kind: spec.kind, problems: again.problems, verify, build, sort, fix }
  }

  return {
    component: ID,
    status: fix && fix.not_applied.length ? 'done-with-open-fixes' : 'done',
    kind: spec.kind,
    rules: build.rules,
    cases: build.cases,
    known_violations: build.known_violations,
    spec_files: specFiles,
    sort: { file: sort.file, counts: fix ? fix.counts_after : sort.counts, to_fix: sort.to_fix, fix_not_applied: fix ? fix.not_applied : [] },
    covered_elsewhere: spec.covered_elsewhere,
    history: { bugs: history ? history.bugs : [], notes: history ? history.notes : ['history agent failed'] },
    usage: usage ? { callers: usage.reached_by.length, readers: usage.output_readers.length, unreachable: usage.unreachable.length } : 'usage agent failed',
    checks: verify.checks.map(c => `${c.name}: exit ${c.exit}`),
  }
}

phase('Consumers')
CONSUMERS = args.consumers || (U.subject && ((U.repos || []).length || R.tools) ? await agent(`Read-only. Build the consumer map of ${U.subject}.
${SIBLINGS}${TOOLS_NOTE} At most 30 searches; exclude ${P.repoName} itself except to read its public entry points. Start from these earlier notes and verify them against today's code: ${PRIOR_NOTES.join(', ') || '(none)'}.
1. callers: ${U.callers || 'every place that calls, imports or mounts a public entry point of this repo, with what it passes and what it reads back'}
2. output_readers: ${U.readers || 'every service, job or screen that reads what this repo writes or returns'}
3. stored_data_sources: ${U.stored || 'every writer of the stored data this repo reads'}
Cite repo and path:line; never invent a consumer.`, { label: 'consumers', phase: 'Consumers', schema: CONSUMERS_SCHEMA, effort: 'medium' }) : null)
log(`consumer map: ${CONSUMERS ? `${CONSUMERS.callers.length} callers, ${CONSUMERS.output_readers.length} output readers` : 'not built (no sibling repos or tools configured)'}`)

log(`${args.components.length} component(s): ${args.components.map(c => c.component.id).join(', ')}`)
const results = await parallel(args.components.map(item => () => runOne(item)))
return { consumers: CONSUMERS, results: results.map((r, i) => r || { component: args.components[i].component.id, status: 'aborted', reason: 'component run threw' }) }
