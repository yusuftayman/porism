/**
 * Places an order and retries when the request times out.
 *
 * @param {{ createOrder: (request: { items: Array<{ sku: string, qty: number }> }) => Promise<{ id: string }> }} api
 * @param {{ items: Array<{ sku: string, qty: number }> }} cart
 * @param {{ maxAttempts?: number }} [options]
 * @returns {Promise<{ status: 'success', orderId: string } | { status: 'error', reason: string }>}
 */
export const placeOrder = async (api, cart, { maxAttempts = 3 } = {}) => {
    if (!Array.isArray(cart?.items) || cart.items.length === 0) {
        return { status: 'error', reason: 'empty-cart' };
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            const order = await api.createOrder({ items: cart.items });

            if (!order || typeof order.id !== 'string') {
                return { status: 'error', reason: 'no-order-id' };
            }

            return { status: 'success', orderId: order.id };
        } catch (error) {
            if (!error?.retryable || attempt === maxAttempts) {
                return { status: 'error', reason: error?.code || 'request-failed' };
            }
        }
    }

    return { status: 'error', reason: 'request-failed' };
};
