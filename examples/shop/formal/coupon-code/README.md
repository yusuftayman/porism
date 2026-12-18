# coupon-code (Lean 4)

`normalizeCoupon` and `isValidCoupon` in `src/couponCode.js` turn what a shopper typed into a code and decide
whether it has the right format. The model is the same two functions over lists of characters; the theorems are
checked by `decide +kernel` over every string of length 0 to 4 over `a B 7 space -` (781 strings).

## Rules

| Id | Theorem | Status | Source |
|---|---|---|---|
| R1-normalize-idempotent | `r1_idempotent_bounded` | holds | Normalising a code a second time (on paste, then on submit) must not change it |
| R2-separators-ignored | `r2_separators_ignored_bounded` | holds | Codes are printed as `SAVE-10` and typed with spaces; separators must not change the code or its validity |
| R3-valid-is-normal | `r3_valid_is_normal_bounded` | holds | `src/couponCode.js:1`: a valid code is 4 to 8 upper-case letters or digits |

Negative control `NC1-keep-dash`: a normaliser that keeps dashes makes `a-B77` invalid, which R2 forbids.

`run.sh` builds the project, prints `tables/coupon.json` (the bounded strings of length up to 3 plus hand-picked
longer ones), seals it, and rejects any theorem that depends on `sorryAx` or an axiom outside Lean's standard three.

## Consumers

The coupon field of the checkout page; the example has no other repo.

## Assumptions

- Shoppers type ASCII; the model's `upper` covers `a`-`z` only, as `toUpperCase` does for that range.

## Covered elsewhere

None.
