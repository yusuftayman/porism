# shipping-fee (rule table)

`shippingFee` in `src/shippingFee.js` is a finite decision, so it gets a hand-written table instead of a model.
Rows sit on both sides of every boundary: subtotal 49, 50 and 51, member or not, domestic or international.

| Id | Status | Source |
|---|---|---|
| R1-domestic-standard-fee | holds | Shipping policy |
| R2-free-from-threshold | violated | Shipping policy says "from 50"; `src/shippingFee.js:14` uses `>`, so row `domestic-50` pays 5 |
| R3-members-ship-free-domestic | holds | Shipping policy |
| R4-international-flat-fee | holds | Shipping policy |

Negative controls for a rule table are code mutants run once by the model agent against the spec on a throwaway
copy (for example `>=` → `>` the other way round, or `15` → `10`); they are not committed.

## Consumers

The cart and checkout pages show the fee; the example has no other repo.

## Covered elsewhere

None.
