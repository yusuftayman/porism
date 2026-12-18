#!/bin/sh
# Reruns each named component's run.sh and fails when TLC or Lean disagrees with the committed results.
# usage: formal/tools/ci-check.sh <component>...
set -u

repo=$(cd "$(dirname "$0")/../.." && pwd)
cd "$repo" || exit 2
[ $# -gt 0 ] || { echo "ci-check: no component named"; exit 0; }

fail=0
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
note() { printf '%s\n' "$*" >>"$summary"; }
verdicts() {
  node -e '
    const result = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const rows = result.configs.map(({ config, role, expected, expected_property, actual, actual_property, trace, distinct_states }) => ({
      config, role, expected, expected_property, actual, actual_property, trace,
      ...(actual === "violation" ? {} : { distinct_states }),
    }));
    process.stdout.write(JSON.stringify({ model_sha256: result.model_sha256, rows }));
  '
}

for c in "$@"; do
  dir="formal/$c"
  if [ ! -f "$dir/run.sh" ]; then
    echo "::error::$dir/run.sh is missing"
    note "| \`$c\` | no run.sh |"
    fail=1
    continue
  fi
  start=$(date +%s)
  echo "::group::$c"
  # TLC unpacks its standard modules into java.io.tmpdir and deletes them on exit; a private folder per
  # model keeps two runs at once from reading each other's half-written Integers.tla.
  jtmp=$(mktemp -d "${TMPDIR:-/tmp}/tlc-$c.XXXXXX")
  JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$jtmp${JAVA_TOOL_OPTIONS:+ $JAVA_TOOL_OPTIONS}" sh "$dir/run.sh"
  rc=$?
  rm -rf "$jtmp"
  echo "::endgroup::"
  secs=$(( $(date +%s) - start ))
  if [ "$rc" -ne 0 ]; then
    echo "::error::$dir: run.sh exited $rc. A config gave another result than the one it expects, or the checker did not finish. Run it locally: sh $dir/run.sh"
    note "| \`$c\` | run.sh exited $rc | ${secs}s |"
    fail=1
    continue
  fi
  changed=$(git diff --name-only -I '"checked_at": ' -- "$dir" ":(exclude)$dir/tlc-result.json" ":(exclude)$dir/traces")
  if [ -f "$dir/tlc-result.json" ]; then
    fresh=$(verdicts <"$dir/tlc-result.json")
    committed=$(git show ":./$dir/tlc-result.json" 2>/dev/null | verdicts 2>/dev/null)
    if [ -z "$fresh" ] || [ "$fresh" != "$committed" ]; then
      changed="$changed $dir/tlc-result.json"
    fi
  fi
  added=$(git ls-files --others --exclude-standard -- "$dir")
  if [ -n "$changed$added" ]; then
    echo "::error::$dir: the committed results differ from a fresh run. Rerun sh $dir/run.sh and commit what it writes. Differing files: $(echo $changed $added)"
    git --no-pager diff --stat -I '"checked_at": ' -- "$dir" ":(exclude)$dir/tlc-result.json" ":(exclude)$dir/traces"
    note "| \`$c\` | committed results differ from a fresh run: $(echo $changed $added) | ${secs}s |"
    fail=1
    continue
  fi
  note "| \`$c\` | ok | ${secs}s |"
done

exit $fail
