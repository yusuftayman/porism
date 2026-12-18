export const meta = {
  name: 'formal-live-confirm',
  description: 'Web apps only: reproduce every sorted bug of the formal models in a logged-in test environment, behind a write-blocking guard',
  phases: [{ title: 'Live', detail: 'one agent per component, own guarded tab in the shared chrome-devtools browser' }],
}

const IDS = args.components
const BATCH = args.batch || 4
const PILOT = args.pilot
const SORT = args.sortDir
const OUT = args.evidenceDir
const L = args.profile.live
const REPO_NAME = args.profile.repoName

const SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rule: { type: 'string' },
          verdict: { type: 'string', enum: ['confirmed-live', 'not-reproduced-live', 'not-testable-live'] },
          surface: { type: 'string', description: 'URL and the screen used' },
          steps: { type: 'string', description: 'what you did, in order, including any response patch or failure you injected' },
          observed: { type: 'string', description: 'what the live product did' },
          expected: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' }, description: 'screenshot paths, recorded request bodies (excerpt), DOM text' },
          version_note: { type: ['string', 'null'], description: 'set when the code involved differs between the deployed version and the base the models were built on' },
          why: { type: 'string', description: 'for not-reproduced or not-testable: the reason' },
        },
        required: ['rule', 'verdict', 'surface', 'steps', 'observed', 'expected', 'evidence', 'version_note', 'why'],
      },
    },
    guard_checks: { type: 'string', description: 'how you confirmed the guard was active before each interaction, and the blocked writes you saw' },
    cleanup: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
  },
  required: ['results', 'guard_checks', 'cleanup', 'notes'],
}

const INIT = "try { eval(localStorage.getItem('__formalGuardSrc') || ''); } catch (e) { window.__formalGuardError = String(e); }"

const prompt = ID => `You confirm, in the real product, the bugs that formal models found in ${REPO_NAME}. Component: ${ID}.

Inputs (read them first):
- ${SORT}/${ID}.json: every rule labelled "bug" or "owner-decision", with what_happens, where, how_to_reach, evidence and severity. Check each of those rules; skip other labels.
- ${PILOT}/formal/${ID}/README.md (rules, inputs, the "Consumers" section naming the hosts and screens that mount this component) and verify.md.
- The code is in ${PILOT} (${L.baseNote}). ${L.deployedRef ? `The test environment serves ${L.deployedNote}. Run \`git -C ${PILOT} diff ${L.deployedRef} ${L.baseRef} -- <file>\` for the files a bug names; when they changed, fill version_note.` : 'Find out which version the test environment serves if you can, and fill version_note when it differs from the code you read.'}

The browser: the session's chrome-devtools MCP (load its tools with ToolSearch, e.g. "select:mcp__chrome-devtools__new_page,mcp__chrome-devtools__navigate_page,mcp__chrome-devtools__take_snapshot,mcp__chrome-devtools__click,mcp__chrome-devtools__fill,mcp__chrome-devtools__evaluate_script,mcp__chrome-devtools__wait_for,mcp__chrome-devtools__take_screenshot,mcp__chrome-devtools__close_page,mcp__chrome-devtools__press_key,mcp__chrome-devtools__hover,mcp__chrome-devtools__list_network_requests,mcp__chrome-devtools__get_network_request"). The user is already logged in on ${L.hosts.join(' and ')} (${L.envNote}). Other agents use the same browser in other tabs.

Rules that keep the shared environment safe. They are not optional:
1. Open your own tab: new_page with url "about:blank", note its pageId, then navigate_page with that pageId, type "url", and initScript exactly: ${INIT}
   Pass that initScript on EVERY navigate_page call, reloads included. Pass your pageId on every tool call; never touch another tab.
2. Right after each navigation, and again before any click that could save, create, launch or delete, run evaluate_script: () => window.__formalGuard === true. If it is not true, do nothing on that page except navigate again with the initScript.
3. The guard blocks every write request (PUT, PATCH, DELETE, and POSTs whose path looks like save, create, update, delete, launch...) and answers it with a fake success; it records every write, blocked or allowed, in window.__rec (read it with evaluate_script). Read-only requests (search, query, validate, autocomplete) go through. Never bypass it: never call the original fetch or XHR, never remove the guard, never send requests that change data.
4. To fake a server answer, set sessionStorage.__formalPatches (a JSON array of { "method": "GET"|"POST", "url": "<regex>", "status": 200|500, "body": <json>, "delayMs": <n> }) with evaluate_script, then navigate again with the initScript. Use it to fail a request (status 500), delay one, or return crafted saved data (${L.patchExample}). Clear it when you are done.
5. Only ${L.hosts.join(', ')}. ${L.neverHosts}
6. For markup or script injection bugs, only through a patched response in your own tab, with an inert marker: <b data-formal="1">x</b>, or <img src=x onerror="window.__formalXss=1"> to prove execution. Never type markup into a field.
7. Close your tab with close_page at the end. Clear sessionStorage.__formalPatches first.

Where things are: ${L.surfaces} Use take_snapshot to find elements and take_screenshot with filePath ${OUT}/${ID}/<rule>.png for evidence (create the folder by writing the first screenshot there).

For each rule decide:
- confirmed-live: the product shows the defect as how_to_reach describes. The evidence must be concrete: what is on screen, what the recorded write payload or count request carries, or a value read from the DOM.
- not-reproduced-live: you followed the steps on a reachable surface and the product behaved correctly. Say why it might differ (version, data, a guard elsewhere).
- not-testable-live: the condition cannot be created safely here (it needs another user's time zone, a backend state you cannot fake with a patch, an account setting, a surface that is not deployed in this environment). Say what would be needed.
Prefer a patched response or an injected failure over waiting for a real race. Aim for at most 30 browser tool calls per rule; if one runs long, give your verdict with what you have.`

const results = []
for (let i = 0; i < IDS.length; i += BATCH) {
  const batch = IDS.slice(i, i + BATCH)
  const out = await parallel(batch.map(ID => () => agent(prompt(ID), { label: `live:${ID}`, phase: 'Live', schema: SCHEMA })
    .then(r => ({ component: ID, ...(r || { error: 'agent returned nothing' }) }))))
  results.push(...out.filter(Boolean))
  log(`live-checked ${results.length}/${IDS.length}`)
}
return { results }
