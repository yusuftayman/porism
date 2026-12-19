#!/bin/sh
# Runs the kit's scripts and all three workflows (with stub agents) on a throwaway copy of examples/shop.
# usage: sh scripts/selftest-dryrun.sh
set -eu
kit=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/formal-kit-dryrun.XXXXXX")
trap 'git -C "$work/pilot" worktree prune >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
cp -R "$kit/examples/shop" "$work/pilot"
rm -rf "$work/pilot/formal/coupon-code/.lake" "$work/pilot/node_modules"
git -C "$work/pilot" init -q -b main
git -C "$work/pilot" add -A
git -C "$work/pilot" -c user.email=dryrun@example.invalid -c user.name=dryrun -c commit.gpgsign=false commit -qm init
node -e '
  const fs = require("fs");
  const [src, work] = process.argv.slice(1);
  const c = JSON.parse(fs.readFileSync(src, "utf8"));
  Object.assign(c, { pilot: `${work}/pilot`, slots: `${work}/slots`, scratch: `${work}/scratch`, workspaceScratch: `${work}/ws`, templates: `${work}/pilot` });
  c.base.ref = "main";
  c.profile.live = { hosts: ["https://shop.test"], neverHosts: "Never production.", envNote: "local", baseNote: "main", patchExample: "a crafted order", surfaces: "the checkout page" };
  fs.writeFileSync(`${work}/config.json`, JSON.stringify(c));
' "$kit/examples/shop/formal-kit.config.json" "$work"
export FORMAL_KIT_CONFIG="$work/config.json"
cat >"$work/inventory-output.json" <<'JSON'
{"result":{"inventory":{"components":[
 {"id":"checkout","title":"Checkout","summary":"Places an order","files":["src/checkout.js"],"uses":[],"kind":"tla","kind_reason":"retries","rules":[{"text":"one order per checkout","source":"src/checkout.js:16"}],"existing_tests":[],"status":"todo","order":1,"order_reason":"money"},
 {"id":"coupon-code","title":"Coupon","summary":"Normalises codes","files":["src/couponCode.js"],"uses":[],"kind":"lean","kind_reason":"pure","rules":[],"existing_tests":[],"status":"done","order":2,"order_reason":"input"},
 {"id":"shipping-fee","title":"Fee","summary":"Shipping fee","files":["src/shippingFee.js"],"uses":[],"kind":"rule-table","kind_reason":"finite","rules":[],"existing_tests":[],"status":"todo","order":3,"order_reason":"money"}],"notes":[]}}}
JSON
node "$kit/scripts/slices.mjs" >/dev/null
node "$kit/scripts/args.mjs" inventory >/dev/null
node "$kit/scripts/workflow-dryrun.mjs" "$kit/workflows/formal-inventory.workflow.js" "$work/ws/args/inventory.json"
node "$kit/scripts/args.mjs" inventory --packed >/dev/null
node "$kit/scripts/workflow-dryrun.mjs" "$kit/workflows/formal-inventory.workflow.js" "$work/ws/args/inventory.json"
node "$kit/scripts/save-output.mjs" inventory "$work/inventory-output.json" >/dev/null
node "$kit/scripts/select.mjs" "$work/scratch/inventory-result.json" >/dev/null
node "$kit/scripts/args.mjs" model >/dev/null
node "$kit/scripts/workflow-dryrun.mjs" "$kit/workflows/formal-model-component.workflow.js" "$work/ws/args/model-1-of-1.json"
printf '{"component":"checkout","rules":[{"id":"P1-no-duplicate-order","label":"bug","severity":"high"}]}\n' >"$work/scratch/sort/checkout.json"
node "$kit/scripts/args.mjs" live >/dev/null
node "$kit/scripts/workflow-dryrun.mjs" "$kit/workflows/formal-live-confirm.workflow.js" "$work/ws/args/live.json"
node "$kit/scripts/run-workflow.mjs" "$kit/workflows/formal-model-component.workflow.js" "$work/ws/args/model-1-of-1.json" \
  --cmd "node $kit/scripts/fake-agent.mjs" --concurrency 3 --out "$work/run" --cwd "$work/pilot" 2>"$work/run.log" >/dev/null
node -e '
  const fs = require("fs");
  const out = JSON.parse(fs.readFileSync(process.argv[1] + "/output.json", "utf8"));
  const events = fs.readFileSync(process.argv[1] + "/journal.jsonl", "utf8").trim().split("\n").map(JSON.parse);
  const started = events.filter(e => e.type === "started").length;
  const results = events.filter(e => e.type === "result").length;
  if (!Array.isArray(out.result.results) || started === 0 || started !== results) {
    console.error(`run-workflow: ${started} started, ${results} results`); process.exit(1);
  }
  console.log(`run-workflow (fake agent CLI): ${started} agent runs, ${out.result.results.length} components, journal ok`);
' "$work/run"
node "$kit/scripts/save-output.mjs" model "$work/run/output.json" >/dev/null
echo "dryrun: ok"
