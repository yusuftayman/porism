# The method

## Model kinds

| Kind | For | Shape |
|---|---|---|
| TLA+ | Behaviour over time: retries, sagas and rollbacks, queues, caches, concurrent writes, state machines, UI flows with save and leave | One module; `configs/*.cfg` with roles `current` (the code as it is), `must-hold` (the fixed design), `negative-control` (one deliberately broken variant per property) and `goal` (trap invariants whose trace is the shortest path to a user goal); `run.sh` writes `tlc-result.json` and `traces/` |
| Lean 4 | Pure functions over a large input space: parsers, serialisers, escaping, round-trips, date and money arithmetic | A Lake project; theorems by proof or by `decide +kernel` over a bounded domain, no `sorry`, no `native_decide`, no Mathlib; negative controls as theorems about a broken variant; `lake exe tables` prints sealed tables |
| Rule table | Finite decisions: validation, permissions, pricing, eligibility, status mapping | `rule-table@1` JSON written by hand, with rows on both sides of every boundary |
| None | Glue with no business rule | A reason in the inventory |

## How a rule reaches the code

- A **table spec** reads the model's table and drives the real code with every row.
- A **model spec** replays a TLA+ trace (or the user goals) against the real code with fakes only at the network.
- A **property spec** (fast-check, Hypothesis) carries a Lean theorem beyond the model's bounded domain with
  generated inputs and a fixed seed.

A rule is never stated without a test that pins it, or an `allowed_skips` entry with a reason and an owner.

## What makes a result trustworthy

1. **Reachable inputs only.** Every input the model admits names its source: a caller and its line, a validator
   that admits it, a setting and who turns it on, stored data as it really is. A rule broken only by an input
   nobody sends is a model error.
2. **Expected behaviour from a source other than the code.** An issue, a doc, a caller's contract, a test name,
   another code path. When the code is the only source, the rule is recorded as an assumption for the owner.
3. **One rule per root cause**, and no rule restated across components (`Covered elsewhere`).
4. **Negative controls.** Every property must reject its broken variant; a model that never fails proves nothing.
5. **Independent sort.** An agent that did not build the model labels every violated rule:

| Label | Use it when |
|---|---|
| bug | A real caller, real stored data or a real upstream can reach it, and something written says the rule is intended, or the effect is plainly wrong (data lost, success shown for a failure, crash, security) |
| owner-decision | Reachable, both behaviours are defensible, nothing written decides |
| not-reproduced | No test on the real code shows it, and reading the code end to end does not confirm it |
| model-error | The input cannot happen, or the rule misreads the code; the fix agent corrects the model |
| duplicate | Same root cause as another rule; only the first keeps the real label |

## Severity

High: data lost or saved wrong, success shown for a failure, security. Medium: the user is blocked or misled but can
recover. Low: cosmetic or a rare edge.
