const VALID = /^[A-Z0-9]{4,8}$/;

/**
 * Normalises what a shopper typed into a coupon code: spaces and dashes removed, letters upper-cased.
 *
 * @param {string} input
 * @returns {string}
 */
export const normalizeCoupon = input => String(input ?? '').replace(/[\s-]/g, '').toUpperCase();

/**
 * @param {string} input
 * @returns {boolean}
 */
export const isValidCoupon = input => VALID.test(normalizeCoupon(input));
