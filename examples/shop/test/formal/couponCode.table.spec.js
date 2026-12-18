import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isValidCoupon, normalizeCoupon } from '../../src/couponCode.js';

const table = JSON.parse(readFileSync(new URL('../../formal/coupon-code/tables/coupon.json', import.meta.url), 'utf8'));

describe('coupon-code table from the Lean model', () => {
    it.each(table.rows.map(row => [row.id, row]))('normalises like the model: %s', (_id, row) => {
        expect(normalizeCoupon(row.input)).toBe(row.expected.normalized);
    });

    it.each(table.rows.map(row => [row.id, row]))('accepts exactly the codes the model accepts: %s', (_id, row) => {
        expect(isValidCoupon(row.input)).toBe(row.expected.valid);
    });

    it('R2-separators-ignored: a space or a dash anywhere changes neither the code nor its validity', () => {
        table.rows.forEach(row => {
            const input = row.input;

            for (let at = 0; at <= input.length; at += 1) {
                [' ', '-'].forEach(separator => {
                    const typed = `${input.slice(0, at)}${separator}${input.slice(at)}`;

                    expect(normalizeCoupon(typed)).toBe(row.expected.normalized);
                    expect(isValidCoupon(typed)).toBe(row.expected.valid);
                });
            }
        });
    });
});
