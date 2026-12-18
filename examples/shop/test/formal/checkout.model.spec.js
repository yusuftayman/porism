import { describe, expect, it } from 'vitest';
import { placeOrder } from '../../src/checkout.js';

const cart = { items: [{ sku: 'TEA-1', qty: 1 }] };
const timeout = () => Object.assign(new Error('timeout'), { retryable: true, code: 'timeout' });

/**
 * A server that follows the model's actions: each step says what happens to one createOrder request.
 *
 * @param {Array<'created' | 'created-lost' | 'failed'>} steps
 */
const server = steps => {
    const orders = [];
    const keys = new Map();
    const api = {
        createOrder: async request => {
            const step = steps.shift() ?? 'failed';

            if (step === 'failed') {
                throw timeout();
            }

            const existing = request.idempotencyKey && keys.get(request.idempotencyKey);
            const order = existing || { id: `order-${orders.length + 1}` };

            if (!existing) {
                orders.push(order);

                if (request.idempotencyKey) {
                    keys.set(request.idempotencyKey, order);
                }
            }

            if (step === 'created-lost') {
                throw timeout();
            }

            return order;
        },
    };

    return { api, orders };
};

describe('checkout model (formal/checkout)', () => {
    it.fails('P1-no-duplicate-order: a retry after a lost response creates no second order (trace current-P1)', async () => {
        const { api, orders } = server(['created-lost', 'created']);

        await placeOrder(api, cart);

        expect(orders).toHaveLength(1);
    });

    it('P2-success-only-after-order: every attempt failing never shows success', async () => {
        const { api, orders } = server(['failed', 'failed', 'failed']);
        const result = await placeOrder(api, cart);

        expect(orders).toHaveLength(0);
        expect(result.status).toBe('error');
    });

    it('G1-order-placed: the first attempt places the order', async () => {
        const { api, orders } = server(['created']);

        expect(await placeOrder(api, cart)).toEqual({ status: 'success', orderId: 'order-1' });
        expect(orders).toHaveLength(1);
    });

    it('G2-retry-placed: a failed first attempt is retried and succeeds', async () => {
        const { api, orders } = server(['failed', 'created']);

        expect((await placeOrder(api, cart)).status).toBe('success');
        expect(orders).toHaveLength(1);
    });

    it('G3-gives-up: after the last attempt fails the shopper sees an error and no order exists', async () => {
        const { api, orders } = server(['failed', 'failed', 'failed']);

        expect(await placeOrder(api, cart)).toEqual({ status: 'error', reason: 'timeout' });
        expect(orders).toHaveLength(0);
    });
});
