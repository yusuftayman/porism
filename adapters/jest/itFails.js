/**
 * @param {string} title
 * @param {Function} body
 * @returns {void}
 */
export const itFails = (title, body) => {
    it(`${title} (known violation)`, async () => {
        let failed = false;

        try {
            await body();
        } catch {
            failed = true;
        }

        expect(failed).toBe(true);
    });
};
