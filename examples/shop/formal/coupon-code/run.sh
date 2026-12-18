#!/bin/sh
set -eu

dir=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$dir/../.." && pwd)
sync="$repo/formal/tools/model-sync.mjs"

cd "$dir"

lake build

mkdir -p tables
lake exe tables coupon > tables/coupon.json
node "$sync" seal-table tables/coupon.json

registry=$(lake exe tables theorems)

axioms_file=.lake/axioms.lean
printf 'import CouponCode\n' > "$axioms_file"
printf '%s\n' "$registry" | while IFS="$(printf '\t')" read -r name kind tag; do
    printf '#print axioms CouponCode.%s\n' "$name" >> "$axioms_file"
done
axioms=$(lake env lean "$axioms_file")

tool=$(lake env lean --version)
model_sha256=$(node "$sync" hash "$dir")
checked_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)

REGISTRY="$registry" AXIOMS="$axioms" TOOL="$tool" MODEL_SHA256="$model_sha256" CHECKED_AT="$checked_at" \
    node --input-type=module -e '
import { writeFileSync } from "node:fs";

const env = process.env;
const trusted = new Set(["propext", "Classical.choice", "Quot.sound"]);
const axiomLines = new Map(env.AXIOMS.split("\n")
    .map(line => line.match(/^.(CouponCode\.[A-Za-z0-9_]+). (depends on axioms: \[(.*)\]|does not depend on any axioms)/))
    .filter(Boolean)
    .map(match => [match[1], match[3] ? match[3].split(",").map(name => name.trim()) : []]));
const statusOf = name => {
    const axioms = axiomLines.get(`CouponCode.${name}`);

    if (!axioms) {
        return "missing";
    }

    if (axioms.includes("sorryAx")) {
        return "sorry";
    }

    return axioms.every(axiom => trusted.has(axiom)) ? "ok" : `untrusted axioms: ${axioms.join(", ")}`;
};
const entries = env.REGISTRY.split("\n").filter(Boolean).map(line => {
    const [name, kind, tag] = line.split("\t");

    return { name, kind, tag, status: statusOf(name) };
});
const version = env.TOOL.match(/version ([0-9][^,]*)/);
const result = {
    schema: "lean-result@1",
    model: "CouponCode",
    model_sha256: env.MODEL_SHA256,
    tool: `Lean ${version ? version[1] : env.TOOL}`,
    checked_at: env.CHECKED_AT,
    build: "ok",
    theorems: entries.map(({ name, kind, tag, status }) => ({ name, kind, rule: tag, status })),
    negative_controls: entries.filter(entry => entry.tag.startsWith("NC"))
        .map(({ name, tag, status }) => ({ id: tag, theorem: name, status })),
};

writeFileSync("lean-result.json", `${JSON.stringify(result, null, 2)}\n`);

const failed = entries.filter(entry => entry.status !== "ok");

failed.forEach(entry => process.stderr.write(`FAIL theorem ${entry.name}: ${entry.status}\n`));
process.exitCode = failed.length === 0 ? 0 : 1;
'

node "$sync" check "$dir"
