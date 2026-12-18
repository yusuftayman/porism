# checkout (TLA+)

`placeOrder` in `src/checkout.js` sends `createOrder` and retries while the error is retryable. The model covers the
shopper's submit, the server creating the order, the response being lost and the retry.

## Rules

| Id | Property | Status | Source |
|---|---|---|---|
| P1-no-duplicate-order | `NoDuplicateOrder` | violated | A shopper pays for one order per checkout; the retry at `src/checkout.js:16` sends no idempotency key, so a lost response followed by a retry creates a second order (trace `traces/current-P1.json`) |
| P2-success-only-after-order | `SuccessOnlyAfterOrder` | holds | `src/checkout.js:18-22`: success only with an order id in the response |

The fixed design (`FixIdempotency = TRUE`, config `fixed`) sends one key for every attempt and the server returns the
order it already created for that key. Both properties hold there.

## Configs

| Config | Role | Expected |
|---|---|---|
| current-P1 | current | violation of `NoDuplicateOrder` |
| current-P2 | current | pass |
| fixed | must-hold | pass |
| nc1-success-on-send | negative control | violation of `SuccessOnlyAfterOrder` |
| nc2-server-ignores-key | negative control | violation of `NoDuplicateOrder` |
| goal-G1..G3 | goal | shortest path to an order placed first time, after one retry, and to giving up |

## Consumers

The example has no other repo: the caller is the checkout page, which calls `placeOrder(api, cart)` once per submit.

## Assumptions

- The server creates at most one order per request it receives.
- `MaxAttempts = 3` is the default of `placeOrder`.

## Covered elsewhere

None.
