import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isValidCoupon, normalizeCoupon } from '../../src/couponCode.js';

// The Lean model proves R1 and R2 over every string of length 0 to 4 over five characters. These properties carry
// the same rules to the real code over generated strings of any length, with a fixed seed so a failure reproduces.
const params = { numRuns: 500, seed: 20261218 };
const separator = fc.constantFrom(' ', '-');

describe('coupon-code properties (formal/coupon-code)', () => {
    it('R1-normalize-idempotent: normalising twice equals normalising once', () => {
        fc.assert(fc.property(fc.string(), input => {
            expect(normalizeCoupon(normalizeCoupon(input))).toBe(normalizeCoupon(input));
        }), params);
    });

    it('R2-separators-ignored: a separator anywhere changes neither the code nor its validity', () => {
        fc.assert(fc.property(fc.string(), fc.nat(), separator, (input, at, sep) => {
            const position = at % (input.length + 1);
            const typed = `${input.slice(0, position)}${sep}${input.slice(position)}`;

            expect(normalizeCoupon(typed)).toBe(normalizeCoupon(input));
            expect(isValidCoupon(typed)).toBe(isValidCoupon(input));
        }), params);
    });
});
