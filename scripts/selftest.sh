#!/bin/sh
# Checks the kit itself: syntax of every script and workflow, the example's tool copies, the example's suite and
# model-sync, and, when TLA2TOOLS or elan is available, a fresh TLC and Lean run with the same verdicts.
# usage: sh scripts/selftest.sh
set -u
kit=$(cd "$(dirname "$0")/.." && pwd)
cd "$kit" || exit 2
fail=0
step() { printf '\n== %s\n' "$*"; }
bad() { echo "FAIL $*"; fail=1; }

step "node --check scripts and repo tools"
for f in scripts/*.mjs scripts/live/*.mjs repo-files/formal/tools/*.mjs; do
  node --check "$f" || bad "$f"
done

step "workflow scripts parse as async function bodies"
for f in workflows/*.workflow.js; do
  node -e '
    const src = require("fs").readFileSync(process.argv[1], "utf8").replace(/^export const meta/m, "const meta");
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    new AsyncFunction("args", "agent", "parallel", "pipeline", "phase", "log", src);
  ' "$f" || bad "$f"
done

step "python scripts compile"
for f in scripts/config.py scripts/report/*.py; do
  python3 -I -m py_compile "$f" || bad "$f"
done

step "shell scripts parse"
for f in scripts/*.sh repo-files/formal/tools/*.sh adapters/*/*.sh examples/shop/formal/*/run.sh; do
  sh -n "$f" || bad "$f"
done

step "the example's formal/tools match repo-files"
for f in repo-files/formal/tools/*; do
  cmp -s "$f" "examples/shop/formal/tools/$(basename "$f")" || bad "examples/shop/formal/tools/$(basename "$f") differs from $f"
done
cmp -s adapters/vitest/model-sync.spec.js examples/shop/test/formal/model-sync.spec.js || bad "the example's model-sync spec differs from adapters/vitest"

step "scripts and workflows on a throwaway copy of the example (stub agents)"
sh scripts/selftest-dryrun.sh || bad "dry run"

step "example: model-sync check and the Vitest suite"
(cd examples/shop && node formal/tools/model-sync.mjs check) || bad "model-sync check"
if [ -d examples/shop/node_modules ]; then
  (cd examples/shop && npx vitest run) || bad "vitest"
else
  echo "skip: run npm ci in examples/shop first"
fi

step "example: TLC rerun gives the committed verdicts"
if [ -n "${TLA2TOOLS:-}" ]; then
  sh examples/shop/formal/tools/ci-check.sh checkout || bad "ci-check checkout"
else
  echo "skip: set TLA2TOOLS to run TLC"
fi

step "example: Lean build and theorems"
if command -v lake >/dev/null 2>&1; then
  sh examples/shop/formal/tools/ci-check.sh coupon-code || bad "ci-check coupon-code"
else
  echo "skip: install elan to run Lean"
fi

echo
[ "$fail" -eq 0 ] && echo "selftest: ok" || echo "selftest: FAILED"
exit $fail
