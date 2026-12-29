import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shippingFee } from '../../src/shippingFee.js';

const table = JSON.parse(readFileSync(new URL('../../formal/shipping-fee/shipping-fee.json', import.meta.url), 'utf8'));

const rowsOf = rule => table.rows.filter(row => row.rule === rule);
const check = rule => {
    rowsOf(rule).filter(row => !row.known_violation).forEach(row => {
        expect(shippingFee(row.input), row.id).toBe(row.expected.fee);
    });
};
const known = table.rows.filter(row => row.known_violation).map(row => [`${row.rule}: known violation ${row.id}`, row]);

describe('shipping-fee rule table', () => {
    it('R1-domestic-standard-fee: every row', () => check('R1-domestic-standard-fee'));
    it('R2-free-from-threshold: every row', () => check('R2-free-from-threshold'));
    it.fails.each(known)('%s', (_title, row) => {
        expect(shippingFee(row.input), row.known_violation.finding).toBe(row.expected.fee);
    });
    it('R3-members-ship-free-domestic: every row', () => check('R3-members-ship-free-domestic'));
    it('R4-international-flat-fee: every row', () => check('R4-international-flat-fee'));
    it('covers every rule of the table', () => {
        expect(Object.keys(table.rules).every(rule => rowsOf(rule).length > 0)).toBe(true);
    });
});
