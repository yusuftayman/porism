#!/bin/sh
# Runs Vitest on repo-relative spec paths from the current worktree (pilot or slot), coverage off, two workers.
set -e
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
exec npx vitest run --coverage.enabled=false --maxWorkers=2 "$@"
