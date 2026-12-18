export const FREE_SHIPPING_THRESHOLD = 50;

/**
 * Shipping fee in whole currency units.
 *
 * @param {{ destination: 'domestic' | 'international', subtotal: number, member: boolean }} order
 * @returns {number}
 */
export const shippingFee = ({ destination, subtotal, member }) => {
    if (destination === 'international') {
        return member ? 10 : 15;
    }

    if (member || subtotal > FREE_SHIPPING_THRESHOLD) {
        return 0;
    }

    return 5;
};
