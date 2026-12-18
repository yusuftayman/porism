#!/bin/sh
# Lints repo-relative spec files with the repo's own ESLint config, from the current worktree.
set -e
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
exec npx eslint --max-warnings=0 "$@"
