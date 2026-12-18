#!/bin/sh
# Lint for new spec files: gofmt on the files, go vet on their packages, golangci-lint (new issues only; required).
# usage: sh gocheck.sh <spec file>...
set -u
files=""
pkgs=""
for arg in "$@"; do
  case "$arg" in
    *.go) [ -f "$arg" ] && files="$files $arg" && pkgs="$pkgs ./$(dirname "$arg")" ;;
  esac
done
[ -n "$(echo $files)" ] || { echo "gocheck: no go file named"; exit 2; }
pkgs=$(printf '%s\n' $pkgs | sort -u | tr '\n' ' ')
rc=0
# shellcheck disable=SC2086
unformatted=$(gofmt -l $files)
if [ -n "$unformatted" ]; then
  echo "gofmt: not formatted: $unformatted"
  rc=1
fi
# shellcheck disable=SC2086
go vet $pkgs || rc=1
missing_newline=""
for f in $files; do
  [ -n "$(tail -c1 "$f")" ] && missing_newline="$missing_newline $f"
done
if [ -n "$missing_newline" ]; then
  echo "no final newline:$missing_newline"
  rc=1
fi
if command -v golangci-lint >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  golangci-lint run --allow-parallel-runners --new-from-rev=HEAD $pkgs || rc=1
else
  echo "gocheck: golangci-lint is not installed; ran gofmt and go vet only. Install the version your CI pins if the repo lints tests with it"
fi
[ "$rc" -eq 0 ] && echo "gocheck: ok"
exit $rc
