import { describe, expect, it } from 'vitest';
import { adminPlanPaymentLabel } from '../src/adminPlanPayment.js';
import type { IapTransactionsTable } from '../src/db_types.js';
const user = { lifetime_purchased_at: '2026-11-04T00:00:00Z', store_product_id: 'lifetime', subscription_expires_at: null };
function tx(price: unknown = 98000, currency: unknown = 'CNY', extra: Partial<IapTransactionsTable> = {}): IapTransactionsTable {
    return { transaction_id: '1', original_transaction_id: '1', user_id: 'user', product_id: 'lifetime', environment: 'Production', type: 'Non-Consumable', app_account_token: null, purchase_date: user.lifetime_purchased_at, original_purchase_date: user.lifetime_purchased_at, expires_at: null, revocation_date: null, is_upgraded: 0, signed_transaction_info: `header.${Buffer.from(JSON.stringify({ price, currency })).toString('base64url')}.signature`, created_at: '2026-11-30', updated_at: '2026-11-30', ...extra };
}
describe('current entitlement transaction amount', () => {
    it('preserves currency and converts Apple milliunits, including free offers', () => {
        expect(adminPlanPaymentLabel(user, [tx()])).toBe('CNY 98');
        expect(adminPlanPaymentLabel(user, [tx(1990, 'USD')])).toBe('USD 1.99');
        expect(adminPlanPaymentLabel(user, [tx(0, 'AUD')])).toBe('免费（AUD 0）');
    });
    it('never infers free or list price from missing or malformed receipts', () => {
        for (const receipt of [tx(undefined), tx(null), tx(-1), tx('98000'), tx(0, null), tx(0, 'bad'), tx(0, 'CNY', { signed_transaction_info: 'invalid' })]) {
            if (receipt.signed_transaction_info === tx().signed_transaction_info) continue;
            expect(adminPlanPaymentLabel(user, [receipt])).toBe('金额未知');
        }
        expect(adminPlanPaymentLabel(user, [])).toBe('金额未知');
    });
    it('excludes refunded, other-product and unrelated historic transactions', () => {
        expect(adminPlanPaymentLabel(user, [tx(0, 'CNY', { revocation_date: '2026-11-05' }), tx(6000, 'CNY', { product_id: 'monthly' }), tx(99000, 'CNY', { purchase_date: '2026-11-30' }), tx()])).toBe('CNY 98');
    });
    it('labels sandbox and refuses contradictory matching receipts', () => {
        expect(adminPlanPaymentLabel(user, [tx(0, 'CNY', { environment: 'Sandbox' })])).toBe('测试 · 免费（CNY 0）');
        expect(adminPlanPaymentLabel(user, [tx(), tx(0)])).toBe('金额未知');
    });
    it('uses the current subscription expiry rather than an older free period', () => {
        const subscriber = { ...user, lifetime_purchased_at: null, subscription_expires_at: '2026-12-30' };
        expect(adminPlanPaymentLabel(subscriber, [tx(0, 'CNY', { expires_at: '2026-11-30' }), tx(6000, 'CNY', { expires_at: '2026-12-30' })])).toBe('CNY 6');
    });
});
