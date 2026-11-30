import type { IapTransactionsTable, UsersTable } from './db_types.js';

// Display only the stored transaction backing the current entitlement, never a
// catalogue price or the sum of unrelated purchases. JWS is verified on ingestion.
export function adminPlanPaymentLabel(
    user: Pick<UsersTable, 'lifetime_purchased_at' | 'store_product_id' | 'subscription_expires_at'>,
    transactions: IapTransactionsTable[],
): string {
    const matching = transactions.filter(tx =>
        tx.product_id === user.store_product_id && !tx.revocation_date &&
        (user.lifetime_purchased_at
            ? tx.purchase_date === user.lifetime_purchased_at
            : tx.is_upgraded !== 1 && tx.expires_at === user.subscription_expires_at));
    // Ambiguous records must not present one arbitrary price as fact.
    const labels = new Set(matching.map(transactionLabel));
    return labels.size === 1 ? [...labels][0] : '金额未知';
}

function transactionLabel(tx: IapTransactionsTable): string {
    const test = tx.environment !== 'Production' ? '测试 · ' : '';
    try {
        const parts = tx.signed_transaction_info.split('.');
        if (parts.length !== 3) return `${test}金额未知`;
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (!Number.isSafeInteger(payload.price) || payload.price < 0 ||
            typeof payload.currency !== 'string' || !/^[A-Z]{3}$/.test(payload.currency)) {
            return `${test}金额未知`;
        }
        const amount = `${payload.currency} ${payload.price / 1000}`;
        return `${test}${payload.price === 0 ? `免费（${amount}）` : amount}`;
    } catch {
        return `${test}金额未知`;
    }
}
