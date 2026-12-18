#!/bin/sh
set -u
LC_ALL=C
export LC_ALL

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
JAR=${TLA2TOOLS:-}
JAVA=${JAVA:-java}
MODULE=Checkout

# name|role|expected|expected property
CONFIGS='current-P1|current|violation|NoDuplicateOrder
current-P2|current|pass|
fixed|must-hold|pass|
nc1-success-on-send|negative-control|violation|SuccessOnlyAfterOrder
nc2-server-ignores-key|negative-control|violation|NoDuplicateOrder
goal-G1|goal|violation|GoalOrderPlaced
goal-G2|goal|violation|GoalRetryPlaced
goal-G3|goal|violation|GoalGivesUp'

die() { echo "run.sh: $*" >&2; exit 2; }

case "${1:-}" in
  -h|--help) echo "usage: run.sh            run every config, write tlc-result.json and traces/, exit 1 on a mismatch"
             echo "       run.sh <config>   run one config (name without .cfg) and print TLC's output; writes nothing"
             exit 0 ;;
esac
[ $# -le 1 ] || die "usage: run.sh [<config>]"

[ -n "$JAR" ] && [ -f "$JAR" ] || die "tla2tools.jar not found; set TLA2TOOLS to its path"
command -v "$JAVA" >/dev/null 2>&1 || die "$JAVA not found; set JAVA"
command -v node >/dev/null 2>&1 || die "node not found (needed for the model hash)"
if command -v shasum >/dev/null 2>&1; then
  sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }
elif command -v sha256sum >/dev/null 2>&1; then
  sha256_of() { sha256sum "$1" | cut -d' ' -f1; }
else
  die "neither shasum nor sha256sum found"
fi

listed=$(printf '%s\n' "$CONFIGS" | cut -d'|' -f1 | sort)
present=$(cd "$here/configs" && ls ./*.cfg 2>/dev/null | sed 's|^\./||; s|\.cfg$||' | sort)
[ "$listed" = "$present" ] || die "the CONFIGS table and configs/*.cfg disagree:
table:   $(echo $listed)
configs: $(echo $present)"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/checkout.XXXXXX") || die "mktemp failed"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 130' INT TERM
cp "$here/$MODULE.tla" "$here"/configs/*.cfg "$tmp/" || die "copy to $tmp failed"

run_tlc() {
  (cd "$tmp" && "$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -workers 1 -fp 0 \
    -metadir "$tmp/states-$1" -config "$1.cfg" "$MODULE.tla" </dev/null 2>&1)
}

if [ $# -eq 1 ]; then
  printf '%s\n' "$CONFIGS" | cut -d'|' -f1 | grep -qx -- "$1" || die "unknown config: $1"
  run_tlc "$1"
  exit 0
fi

verdict() {
  if grep -q 'No error has been found' "$1"; then echo pass; return; fi
  v=$(sed -n 's/^Error: Invariant \(.*\) is violated\.$/\1/p' "$1" | head -n 1)
  if [ -n "$v" ]; then echo "violation $v"; else echo error; fi
}

distinct_states() {
  sed -n 's/^[0-9,]* states generated, \([0-9,]*\) distinct states found.*$/\1/p' "$1" | tail -n 1 | tr -d ,
}

trace_json() {
  awk -v config="configs/$2.cfg" -v violated="$3" -v model="$MODULE" '
    function esc(s) { gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); return s }
    function flush(   i, j, t) {
      if (n == 0) return
      for (i = 2; i <= nv; i++) {
        t = vs[i]; j = i - 1
        while (j >= 1 && vs[j] > t) { vs[j + 1] = vs[j]; j-- }
        vs[j + 1] = t
      }
      printf "%s    {\n      \"step\": %d,\n      \"action\": \"%s\",\n      \"vars\": {\n", (n > 1 ? ",\n" : ""), n, act
      for (i = 1; i <= nv; i++) printf "        %s%s\n", vs[i], (i < nv ? "," : "")
      printf "      }\n    }"
      nv = 0
    }
    BEGIN {
      printf "{\n  \"schema\": \"tlc-trace@1\",\n  \"model\": \"%s\",\n  \"config\": \"%s\",\n", model, config
      printf "  \"violated\": \"%s\",\n  \"states\": [\n", violated
    }
    /^Error: The behavior up to this point is:$/ { intrace = 1; next }
    !intrace { next }
    /states generated/ { intrace = 0; next }
    /^State [0-9]+: </ {
      flush(); n++
      label = $0; sub(/^State [0-9]+: </, "", label); sub(/>.*$/, "", label)
      if (label == "Initial predicate") act = "Init"; else { split(label, w, " "); act = w[1] }
      next
    }
    /^\/\\ [A-Za-z_][A-Za-z0-9_]* = / {
      line = $0; sub(/^\/\\ /, "", line)
      name = line; sub(/ = .*$/, "", name)
      val = line; sub(/^[^=]* = /, "", val)
      if (val == "TRUE") val = "true"
      else if (val == "FALSE") val = "false"
      else if (val !~ /^-?[0-9]+$/ && val !~ /^"[^"\\]*"$/) { bad = 1; exit }
      vs[++nv] = "\"" name "\": " val
      next
    }
    /^$/ { next }
    { bad = 1; exit }
    END {
      if (bad || n == 0) exit 1
      flush()
      printf "\n  ]\n}\n"
    }
  ' "$1"
}

json_str() { if [ -z "$1" ]; then printf null; else printf '"%s"' "$1"; fi; }

rm -f "$here"/traces/*.json
mkdir -p "$here/traces"
entries="$tmp/entries"
: >"$entries"
tool=''
fail=0

printf '%-22s %-17s %-42s %-42s %8s %s\n' CONFIG ROLE EXPECTED ACTUAL STATES RESULT
while IFS='|' read -r name role expect prop; do
  [ -n "$name" ] || continue
  out="$tmp/$name.out"
  run_tlc "$name" >"$out"
  [ -n "$tool" ] || tool=$(sed -n 's/^\(TLC2 Version .*\)$/\1/p' "$out" | head -n 1)
  got=$(verdict "$out")
  if [ "$got" = error ]; then
    tail -n 30 "$out" >&2
    die "TLC did not finish config $name"
  fi
  actual=${got%% *}
  aprop=''
  [ "$actual" = violation ] && aprop=${got#violation }
  states=$(distinct_states "$out")
  [ -n "$states" ] || die "no distinct-state count in the TLC output of $name"
  trace=''
  tsha=''
  if [ "$actual" = violation ]; then
    trace="traces/$name.json"
    trace_json "$out" "$name" "$aprop" >"$here/$trace" || die "could not convert the trace of $name"
    tsha=$(sha256_of "$here/$trace")
  fi
  if [ "$actual" = "$expect" ] && [ "$aprop" = "$prop" ]; then res=ok; else res=MISMATCH; fail=1; fi
  printf '%-22s %-17s %-42s %-42s %8s %s\n' "$name" "$role" "$expect ${prop:--}" "$actual ${aprop:--}" "$states" "$res"
  [ -s "$entries" ] && printf ',\n' >>"$entries"
  printf '    { "config": "configs/%s.cfg", "role": "%s", "expected": "%s", "expected_property": %s, "actual": "%s", "actual_property": %s, "distinct_states": %s, "trace": %s, "trace_sha256": %s }' \
    "$name" "$role" "$expect" "$(json_str "$prop")" "$actual" "$(json_str "$aprop")" "$states" \
    "$(json_str "$trace")" "$(json_str "$tsha")" >>"$entries"
done <<EOF
$CONFIGS
EOF

model_sha=$(node "$repo/formal/tools/model-sync.mjs" hash "$here") || die "model hash failed"
printf '%s' "$model_sha" | grep -Eq '^[0-9a-f]{64}$' || die "model-sync.mjs hash printed no sha256 (got '$model_sha'); tlc-result.json not written"
{
  printf '{\n  "schema": "tlc-result@1",\n  "model": "%s",\n  "model_sha256": "%s",\n' "$MODULE" "$model_sha"
  printf '  "tool": "%s",\n  "checked_at": "%s",\n  "configs": [\n' "$tool" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  cat "$entries"
  printf '\n  ]\n}\n'
} >"$tmp/tlc-result.json"
mv "$tmp/tlc-result.json" "$here/tlc-result.json" || die "could not write tlc-result.json"
echo "wrote tlc-result.json (model $model_sha)"
exit $fail
