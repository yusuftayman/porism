# Test-runner adapters

An adapter connects the models to one test runner. It has three parts:

1. **A known-violation helper.** With no marker the rule must hold. With a marker the rule must still be broken: the
   check passes while the bug reproduces and fails, naming the rule, once the code is fixed.
2. **A sync test.** It checks that `formal/components.txt` lists exactly the folders under `formal/` that hold a
   `manifest.json`, sorted and once. The JavaScript adapters also run `model-sync.mjs check` and its red cases.
3. **Run and lint commands** for `profile.tests.runCmd` / `lintCmd`, taking spec paths.

For runners whose sync test does not call `model-sync.mjs`, run `node formal/tools/model-sync.mjs check` as its own
CI step.

## Vitest (`adapters/vitest/`)

- Known violation: `it.fails(...)`, built in.
- Sync test: copy `model-sync.spec.js` to `test/formal/` (it imports `../../formal/tools/model-sync.mjs`; adjust the
  depth). It also runs check 1–3 red cases on a copy of every component, the e2e goal check when `sync.json`
  sets `e2ePrefix`, and the impact checks once a manifest owns a file.
- `vitest.sh` and `eslint.sh` run from the git root of the current worktree.

## Jest 27+ (`adapters/jest/`)

- Known violation: `itFails(title, body)` from `itFails.js`; put it where specs can import it.
- Sync test: `model-sync.spec.js` (CommonJS through Babel; runs `model-sync.mjs` as a child process). Set
  `REPO_ROOT` to the file's depth.
- Run command: `CI=true npx jest {specs} --coverage=false` (partial runs fail most coverage thresholds).

## PHPUnit (`adapters/phpunit/`)

- Known violation: every row ends in `FormalRule::check($holds, $row['knownViolation'] ?? null, $detail)`.
  PHPUnit has no expected-failure marker; never use `markTestSkipped` for a formal row.
- Sync test: `ModelSyncTest.php`, for `tests/Unit/Formal/`; change the namespace and `REPO_ROOT` to your layout.
- `phpunit.sh` runs PHPUnit or Pint locally, or in a container without network when `FORMAL_IMAGE` and
  `FORMAL_PILOT` are set (useful when ten agents run specs at once).

## Go (`adapters/go/`)

- Known violation: `formaltest.Rule(t, holds, knownViolation, detail)` from `formaltest.go` (testify).
- Sync test: `model_sync_test.go`; set `formalRoot` to the path from the package to `formal/`.
- `gotest.sh` runs `go test -race -count=1` for the packages of the named files; `FORMAL_GO_SKIP` is a regex of
  packages it must refuse (integration tests that need live stores). `gocheck.sh` runs gofmt, go vet and
  golangci-lint when installed.

## Writing an adapter for another runner

1. Write the helper. Test it both ways: a broken rule without a marker fails, a holding rule with a marker fails,
   a broken rule with a marker passes.
2. Write the sync test against `formal/components.txt`.
3. Fill `profile.tests` in the config: `knownViolation` names the helper, `specRegex` matches the new spec names,
   `cachePaths` lists any cache file the runner writes.
4. If the runner's generated tests need a preamble (`<?php`, `package x`), the generated-test header may follow up
   to three lines and use `//`, `#` or `--` as its comment marker.

Pull requests for pytest, RSpec, JUnit, xUnit and cargo test are welcome; include a run of the example's rules
translated to that runner.
