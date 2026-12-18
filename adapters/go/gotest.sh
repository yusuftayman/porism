#!/bin/sh
# Runs go test -race for the packages that hold the named spec files or directories, from the current worktree.
# usage: sh gotest.sh <spec file or package dir>... [-- extra go test flags]
set -u
pkgs=""
extra=""
seen_dashdash=0
for arg in "$@"; do
  if [ "$seen_dashdash" -eq 1 ]; then
    extra="$extra $arg"
    continue
  fi
  case "$arg" in
    --) seen_dashdash=1 ;;
    *.go) dir=$(dirname "$arg"); pkgs="$pkgs ./$dir" ;;
    *) [ -d "$arg" ] && pkgs="$pkgs ./${arg%/}" ;;
  esac
done
pkgs=$(printf '%s\n' $pkgs | sort -u | tr '\n' ' ')
[ -n "$(echo $pkgs)" ] || { echo "gotest: no package named"; exit 2; }
# FORMAL_GO_SKIP: a regex of package paths the kit must not run (for example integration tests that need live stores).
if [ -n "${FORMAL_GO_SKIP:-}" ] && printf '%s\n' $pkgs | grep -Eq "$FORMAL_GO_SKIP"; then
  echo "gotest: a named package matches FORMAL_GO_SKIP ($FORMAL_GO_SKIP); not run by the kit"
  exit 2
fi
echo "go test -race -count=1 $extra $pkgs"
# shellcheck disable=SC2086
go test -race -count=1 $extra $pkgs
