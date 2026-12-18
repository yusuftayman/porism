export const meta = {
  name: 'formal-inventory',
  description: 'Split every source file of a repo into business components and pick a model kind for each (TLA+, Lean, rule table or none)',
  whenToUse: 'Once per repo, before formal-model-component models the components',
  phases: [
    { title: 'Read', detail: 'one reader per slice of the source tree' },
    { title: 'Merge', detail: 'unify components across slices, one primary owner per file' },
    { title: 'Check', detail: 'every file assigned exactly once; repair if not' },
    { title: 'Critic', detail: 'what is missing, misclassified or too big' },
  ],
}

const REPO = args.repo
const unpackSlices = packed => Object.fromEntries(Object.entries(packed).map(([name, dirs]) => [name,
  Object.entries(dirs).flatMap(([dir, names]) => names.split(' ').map(base => (dir === '.' ? base : `${dir}/${base}`)))]))
const SLICES = args.slices || unpackSlices(args.slicesPacked)
const PRIOR = args.prior || ''
const P = args.profile
const EXISTING = args.existing || []
const EXISTING_NOTE = EXISTING.length ? `\n\nThese components are already modelled and harvested. Keep each one with exactly this id, title and kind and status "done"; it owns the listed files that are still in the tree. Give a file it does not list to it only when that file plainly carries the same rules (for example a new guard class next to its guards), and say so in "notes". Never split, merge or rename them, and never create a second component for their behaviour:\n${JSON.stringify(EXISTING)}` : ''
const I = P.inventory
const ALL = Object.values(SLICES).flat()

const KIND_GUIDE = `Model kind, pick one per component:
- "tla": behaviour over time: request lifecycles that call several upstreams in order, create or update sagas with a rollback, queued jobs with retries and failure handling, webhooks that report an async job's outcome, caches with invalidation, concurrent writes (two users, a job vs a request, two tabs), state machines of an order, document or export, scheduled fan-out, UI flows with save, retry and leave.
- "lean": pure functions with a large input space where an exhaustive bounded check or a proof pays off: payload builders and serialization, filter and query-string grammars, parsers, id formats, round-trips (request to upstream payload to response), date and range arithmetic, statistics formulas, escaping.
- "rule-table": pure and finite decision tables: input validation rules, role and permission guards per route or action, feature availability per plan or setting, enum-to-behaviour maps, status and error mapping (upstream 4xx/5xx to the response), eligibility and pricing mappings.
- "none": glue with no business rule (dependency wiring, bootstrapping, base classes, plain data containers, templates that only render, test setup). Give the reason.`

const RULE_GUIDE = `A business rule is something ${I.ruleWho} relies on and a bug would break, stated in one line, for example ${I.ruleExamples}. Cite the source as path:line. List up to 12 per component; a later step goes deeper.`

const COMPONENT = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'kebab-case, stable' },
    title: { type: 'string' },
    summary: { type: 'string', description: 'what the component does for the user or the host, one or two sentences' },
    files: { type: 'array', items: { type: 'string' }, description: 'files this component is the primary owner of' },
    uses: { type: 'array', items: { type: 'string' }, description: 'files it depends on that another component owns' },
    kind: { type: 'string', enum: ['tla', 'lean', 'rule-table', 'none'] },
    kind_reason: { type: 'string' },
    rules: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, source: { type: 'string' } }, required: ['text', 'source'] } },
    existing_tests: { type: 'array', items: { type: 'string' }, description: 'existing test files that exercise it' },
  },
  required: ['id', 'title', 'summary', 'files', 'uses', 'kind', 'kind_reason', 'rules', 'existing_tests'],
}

const READER_SCHEMA = {
  type: 'object',
  properties: { components: { type: 'array', items: COMPONENT }, notes: { type: 'array', items: { type: 'string' } } },
  required: ['components', 'notes'],
}

const INVENTORY_SCHEMA = {
  type: 'object',
  properties: {
    components: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ...COMPONENT.properties,
          status: { type: 'string', enum: ['todo', 'done'] },
          order: { type: 'integer', description: '1 = model first' },
          order_reason: { type: 'string' },
        },
        required: [...COMPONENT.required, 'status', 'order', 'order_reason'],
      },
    },
    notes: { type: 'array', items: { type: 'string' } },
  },
  required: ['components', 'notes'],
}

const checkCoverage = inv => {
  const owner = new Map()
  const dup = []
  inv.components.forEach(c => c.files.forEach(f => {
    if (owner.has(f)) dup.push(`${f} (in ${owner.get(f)} and ${c.id})`)
    else owner.set(f, c.id)
  }))
  const missing = ALL.filter(f => !owner.has(f))
  const unknown = [...owner.keys()].filter(f => !ALL.includes(f))
  const ids = inv.components.map(c => c.id)
  const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i)
  return { missing, dup, unknown, dupIds, ok: !missing.length && !dup.length && !unknown.length && !dupIds.length }
}

phase('Read')
const readers = await parallel(Object.entries(SLICES).map(([name, files]) => () => agent(
  `Read-only. Repo: ${REPO} (${P.about}). Do not edit anything, do not start background shells.

You inventory one slice of the source tree (slice "${name}", ${files.length} files) for a project that models every business component of this repo with TLA+, Lean or a rule table, and generates tests from the models.

Your files:
${files.join('\n')}

Group your files into components. A component is one unit of business behaviour ${I.reliedOnBy} relies on: ${I.componentExamples}. Keep it small enough to be one model (usually 1 to 15 files) and coherent enough to have one owner. A component may also need files outside your slice: list those under "uses", never under "files".

Every one of your ${files.length} files must appear in exactly one component's "files". Glue such as dependency wiring, base classes, plain containers and bootstrapping goes to a component with kind "none".

${PRIOR}

${KIND_GUIDE}

${RULE_GUIDE}

Find the existing tests (${P.tests.layout}). Read each file you assign; at least its exports, public inputs and outputs, validators, builders and branches.`,
  { label: `read:${name}`, phase: 'Read', schema: READER_SCHEMA },
)))

const readerOut = readers.filter(Boolean)
log(`readers returned ${readerOut.length} of ${Object.keys(SLICES).length}, ${readerOut.reduce((n, r) => n + r.components.length, 0)} components before merge`)

phase('Merge')
let inventory = await agent(`Read-only on the repo ${REPO}; you only return JSON.

Merge these per-slice component lists into one inventory of the whole source tree (${ALL.length} files).
- Merge components that are the same behaviour seen from two slices (${I.mergeExample}).
- Do not merge unrelated behaviour into one component just because it shares a file; use "uses" for shared files. Large shared modules${I.sharedModules ? ` (${I.sharedModules})` : ''} are owned by the component whose rules they mostly carry, or split into their own components.
- Every file in the list below appears in exactly one component's "files". No file outside the list.
- Every component has status "todo", except the already-modelled components below, which keep status "done".
- Order: model first the components with the most business risk (${I.riskOrder}), then the rest; "none" components last.
- Keep the reader's rules and sources; dedupe them.

${KIND_GUIDE}

All files:
${ALL.join('\n')}

Reader output:
${JSON.stringify(readerOut)}${EXISTING_NOTE}`, { label: 'merge', phase: 'Merge', schema: INVENTORY_SCHEMA })

phase('Check')
for (let round = 1; round <= 3; round += 1) {
  const cov = checkCoverage(inventory)
  log(`check ${round}: ${inventory.components.length} components, missing ${cov.missing.length}, duplicated ${cov.dup.length}, unknown ${cov.unknown.length}, duplicate ids ${cov.dupIds.length}`)
  if (cov.ok) break
  inventory = await agent(`Read-only on the repo ${REPO}; you only return JSON.

This inventory breaks the rule "every file in exactly one component, no unknown file, unique ids". Fix only that: assign each missing file to the right component (read the file), keep one primary owner for each duplicated file and move the other side to "uses", drop unknown paths, rename duplicate ids. Change nothing else.

Missing: ${JSON.stringify(cov.missing)}
Duplicated: ${JSON.stringify(cov.dup)}
Unknown: ${JSON.stringify(cov.unknown)}
Duplicate ids: ${JSON.stringify(cov.dupIds)}

Inventory:
${JSON.stringify(inventory)}`, { label: `repair:${round}`, phase: 'Check', schema: INVENTORY_SCHEMA })
}

phase('Critic')
const critic = await agent(`Read-only. Repo: ${REPO}. Do not edit anything.

You are the completeness critic of this component inventory. Read the code where you need to. Return a corrected inventory and list every change you made in "notes". Look for:
- business rules in the code that no component lists (scan validators, enums, value objects, pipelines, jobs, guards and middleware, request builders to upstreams, response mapping, queries with filters, reducers and stores);
- a kind that does not fit (for example a stateful flow marked rule-table, or a pure builder marked tla, or business logic marked none);
- components over 20 files or that hide two separate flows: split them;
- components too small to model alone that belong to a neighbour: merge them;
- an order that leaves a high-risk component late.
Keep every file in exactly one component. Keep every component with status "done" as it is: same id, title and kind, never split, merged or renamed.

${KIND_GUIDE}

Inventory:
${JSON.stringify(inventory)}`, { label: 'critic', phase: 'Critic', schema: INVENTORY_SCHEMA })

const finalCov = checkCoverage(critic)
const result = finalCov.ok ? critic : inventory
log(`critic ${finalCov.ok ? 'accepted' : 'rejected (coverage broken: ' + JSON.stringify(finalCov) + ')'}; ${result.components.length} components`)
result.components.sort((a, b) => a.order - b.order)
const existingMissing = EXISTING.map(e => e.id).filter(id => !result.components.some(c => c.id === id && c.status === 'done'))
if (existingMissing.length) log(`already-modelled components lost or renamed: ${existingMissing.join(', ')}`)
return { inventory: result, existing_missing: existingMissing, coverage: checkCoverage(result), critic_used: finalCov.ok, reader_notes: readerOut.flatMap(r => r.notes) }
