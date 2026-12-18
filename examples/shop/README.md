# Example: a tiny shop

The worked example of the kit, and the three templates the model agents copy the shape of:

| Component | Kind | Code | What the model shows |
|---|---|---|---|
| `formal/checkout` | TLA+ | `src/checkout.js` | A retry after a lost response creates a second order (known violation `P1-no-duplicate-order`) |
| `formal/coupon-code` | Lean 4 | `src/couponCode.js` | Normalising is idempotent and accepts exactly the codes the format allows, proven over a bounded input space |
| `formal/shipping-fee` | rule table | `src/shippingFee.js` | Free shipping at exactly 50 is not given (known violation `R2-free-from-threshold`) |

The bugs are on purpose. Their rows run as known violations (`it.fails`), so `npm test` is green today and turns
red the day the code is fixed, which is the moment to drop the marker.

```bash
npm ci
npm test                                          # table and model specs, plus the model-sync spec
node formal/tools/model-sync.mjs check            # manifests, hashes, traces and tests agree
TLA2TOOLS=/path/to/tla2tools.jar sh formal/checkout/run.sh
sh formal/coupon-code/run.sh                      # needs elan; installs the pinned Lean toolchain on first use
```
