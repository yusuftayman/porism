# Formal models

Models of the components of `shop`, the kit's example, that carry business rules, and the tables and tests that come from them.
They were built with [porism](../../../README.md). The model owner runs TLC and Lean and commits what
they write. `node formal/tools/model-sync.mjs check` checks every manifest; the sync test (`test/formal/model-sync.spec.js`) checks
that `formal/components.txt` lists exactly the folders that hold a `manifest.json`.

`inventory.json` splits every source file into components and gives each a model kind: TLA+ for behaviour over time,
Lean 4 for pure functions over a large input space, a rule table for finite decisions, or none.
`formal-inventory.workflow.js` writes it and `formal-model-component.workflow.js` models the components.

`sync.json` tells `model-sync.mjs` which files carry behaviour (`behaviour`, regular expressions over repo-relative
paths), the base branch for `impact` (`base`), where end-to-end goal tests live (`e2ePrefix`, or `null`), and the CI
workflow that reruns every model when it changes (`ciWorkflow`).

The table, model and property specs live next to the other tests. A row the code breaks today runs as a known
violation (see "Known violations" below): it passes while the bug reproduces and fails the day the code is fixed,
so the suite stays green without skipping anything.

| Folder | Component | Kind | Model |
|---|---|---|---|
| `checkout` | placeOrder and its retry | tla | `Checkout.tla` |
| `coupon-code` | coupon normalising and validity | lean | `CouponCode/` |
| `shipping-fee` | shipping fee | rule-table | `shipping-fee.json` |

## Commands

```bash
# TLC: a JDK and tla2tools.jar (not committed)
TLA2TOOLS=/path/to/tla2tools.jar formal/<component>/run.sh   # every config, writes tlc-result.json and traces/

# Lean: elan installs the toolchain pinned in lean-toolchain on first use
formal/<component>/run.sh                                      # lake build, theorems, tables/*.json, lean-result.json

node formal/tools/model-sync.mjs check                         # checks 1–3 for every manifest
node formal/tools/model-sync.mjs hash <component-dir>          # the model hash run.sh writes
node formal/tools/model-sync.mjs seal-table <table.json>       # writes model_sha256 and rows_sha256
node formal/tools/model-sync.mjs seal-test <spec file>         # writes the header hashes of a generated test

node formal/tools/model-sync.mjs owner <path>...                  # which component models a source file
```

Never edit a file under `traces/`, `tables/`, `tlc-result.json`, `lean-result.json` or a generated test by
hand: change the model and rerun `run.sh`.

## Contract

### Model hash

`model_sha256` is the sha256 of, for each file of the manifest's `model_files` (expanded, sorted by path
relative to the component folder, `/` separators): the path, `\n`, the file bytes, `\n`. A pattern may use
`*` inside its last segment only. `node formal/tools/model-sync.mjs hash <dir>` prints it.

### `manifest.json`

```json
{
  "schema": "formal-manifest@1",
  "component": "count-bubble",
  "kind": "tla",
  "model_owner": "UNASSIGNED",
  "model_files": ["CountBubble.tla", "configs/*.cfg"],
  "result_file": "tlc-result.json",
  "owns": ["src/..."],
  "rules": [
    { "id": "P1-...", "property": "SuccessOnlyAfterConfirmedWrite", "status": "holds | violated",
      "ticket": "<KEY>-… | null", "tests": [{ "file": "test/...table.spec.js", "title": "substring of a test title" }] }
  ],
  "goals": [
    { "id": "G1-...", "config": "configs/goal-G1.cfg", "trace": "traces/goal-G1.json",
      "test": { "file": "test/...model.spec.js", "title": "..." } }
  ],
  "negative_controls": [
    { "id": "NC1-...", "config": "configs/nc-....cfg", "must_violate": "NavigateOnlyAfterAssign" }
  ],
  "tables": [{ "file": "tables/....json", "spec": "test/...table.spec.js" }],
  "obligations": [{ "id": "V1", "file": "verify.md" }],
  "allowed_skips": [{ "id": "G5-...", "reason": "...", "owner": "...", "ticket": "<KEY>-… | null" }]
}
```

- `kind`: `tla`, `lean` or `rule-table`. A `rule-table` manifest has no `model_files` and no `result_file`.
- A rule with `status: violated` names its `ticket` (or `null` with a reason in `allowed_skips`).
- A goal or rule without a test must be listed in `allowed_skips` with a reason and an owner.
- An obligation `V1` is a heading `## V1 …` in the named file.

### `tlc-result.json`

```json
{
  "schema": "tlc-result@1",
  "model": "CountBubble",
  "model_sha256": "<hex>",
  "tool": "<TLC version line>",
  "checked_at": "<ISO 8601>",
  "configs": [
    { "config": "configs/fixed.cfg", "role": "must-hold | current | negative-control | goal",
      "expected": "pass | violation", "expected_property": "<name> | null",
      "actual": "pass | violation", "actual_property": "<name> | null",
      "distinct_states": 1234, "trace": "traces/....json | null", "trace_sha256": "<hex> | null" }
  ]
}
```

- `must-hold`: the design every fix must reach; expected `pass`.
- `current`: the code on the base branch as it is; expected `pass` or the property a known bug violates.
- `negative-control`: a deliberately broken variant; expected `violation` of the named property.
- `goal`: a trap invariant `~Goal`; expected `violation`, whose trace is the shortest path to the goal.

### `lean-result.json`

```json
{
  "schema": "lean-result@1",
  "model": "LookupWindow",
  "model_sha256": "<hex>",
  "tool": "Lean <version>",
  "checked_at": "<ISO 8601>",
  "build": "ok",
  "theorems": [{ "name": "...", "kind": "proof | decide", "status": "ok" }],
  "negative_controls": [{ "id": "NC1-...", "theorem": "...", "status": "ok" }]
}
```

A negative control is a theorem stating that the broken variant violates the property; `ok` means it was shown.

### Tables

A model-generated table:

```json
{ "schema": "formal-table@1", "component": "lookup-window", "generated_by": "lake exe tables",
  "model_sha256": "<hex>", "rows_sha256": "<hex>", "rows": [ … ] }
```

`rows_sha256` is the sha256 of `JSON.stringify(rows)`. A hand-written rule table has `"schema": "rule-table@1"`,
`"source"` and no hashes.

A row the code does not satisfy today carries `"known_violation": { "ticket": "<KEY>-… | null", "finding": "…" }`.
Its spec runs it as a known violation (see "Known violations"), so the
suite stays green and turns red the day the code is fixed; the fix removes the marker.

### Generated tests

```
// GENERATED from formal/<component> goal <goal-id>. Do not edit.
// model-sha256: <hex> trace-sha256: <hex> body-sha256: <hex>
```

The two header lines may use `//`, `#` or `--` as the comment marker and may follow up to three preamble lines (for
example `<?php`, a package clause or a blank line). `body-sha256` is the sha256 of everything after the two lines.

### Known violations

Every runner gets the same contract: with no marker the rule must hold; with a marker the rule must still be broken,
and the check fails, naming the rule, the day the code is fixed. The fix removes the marker from the table row and
the spec.

Mark each broken case on its own, never several behind one marker: a fix may cover only some of them. The rule stays
`violated` while one case is still marked. `check` compares the two: a violated rule needs a marked row or test, and a
rule that holds may have none. In Go and PHP it sees a marker when the rule id is on the line of the helper call or of
a name that starts with `known`.

`check` reads the tests but does not run them. `node formal/tools/model-sync.mjs check-run <report>...` fails when a
pinned test was skipped, failed or missing from a full run. It reads `go test -json` output and the JSON reports of
Vitest and Jest (`--reporter=json`, `--json`), not PHPUnit's.

| Runner | Helper |
|---|---|
| Vitest | `it.fails(...)` |
| Jest 27+ | `itFails(...)` from the kit's `adapters/jest/itFails.js` |
| PHPUnit | `FormalRule::check($holds, $knownViolation, $detail)` from `adapters/phpunit/FormalRule.php` |
| Go | `formaltest.Rule(t, holds, knownViolation, detail)` from `adapters/go/formaltest.go` |

Never use a skip (`it.skip`, `markTestSkipped`, `t.Skip`) for a formal row.
