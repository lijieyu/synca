import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import app from '../src/app.js';
import { db } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { createSession, createUser, resetDb } from '../src/store.js';

async function account(apple: boolean, emailLogin: boolean) {
    const id = randomUUID(), token = randomUUID(), now = new Date().toISOString();
    // Profile email alone must not imply verified email login.
    await createUser({ id, appleUserId: apple ? randomUUID() : null, email: `${id}@example.com`, nickname: 'Synca 用户', now });
    if (emailLogin) await sql`INSERT INTO email_identities(email,user_id,created_at) VALUES(${`${id}@example.com`},${id},${now})`.execute(db);
    await createSession(token, id);
    return { id, token };
}

describe('admin user login methods', () => {
    beforeAll(runMigrations);
    beforeEach(resetDb);

    it('reports verified Apple, email and linked identities without exposing Apple identifiers', async () => {
        const apple = await account(true, false);
        const email = await account(false, true);
        const linked = await account(true, true);
        await db.updateTable('users').set({ is_admin: 1 }).where('id', '=', apple.id).execute();
        const response = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${apple.token}`).expect(200);
        for (const [user, methods] of [[apple, ['apple']], [email, ['email']], [linked, ['apple', 'email']]] as const) {
            const result = response.body.users.find((row: { id: string }) => row.id === user.id);
            expect(result.loginMethods).toEqual(methods);
            expect(result).not.toHaveProperty('apple_user_id');
        }
    });

    it('returns the current entitlement amount without exposing the receipt', async () => {
        const admin = await account(true, false);
        const purchaseDate = '2026-11-04T00:00:00.000Z';
        await db.updateTable('users').set({ is_admin: 1, lifetime_purchased_at: purchaseDate, store_product_id: 'lifetime' }).where('id', '=', admin.id).execute();
        const receipt = `header.${Buffer.from(JSON.stringify({ price: 0, currency: 'CNY' })).toString('base64url')}.signature`;
        await db.insertInto('iap_transactions').values({ transaction_id: randomUUID(), original_transaction_id: null, user_id: admin.id, product_id: 'lifetime', environment: 'Production', type: 'Non-Consumable', app_account_token: null, purchase_date: purchaseDate, original_purchase_date: purchaseDate, expires_at: null, revocation_date: null, is_upgraded: 0, signed_transaction_info: receipt, created_at: purchaseDate, updated_at: purchaseDate }).execute();
        const response = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${admin.token}`).expect(200);
        expect(response.body.users[0].paymentLabel).toBe('免费（CNY 0）');
        expect(JSON.stringify(response.body)).not.toContain(receipt);
    });

    it('paginates by registration and id, keeping activity on the correct page', async () => {
        const admin = await account(true, false);
        await db.updateTable('users').set({ is_admin: 1 }).where('id', '=', admin.id).execute();
        const now = '2020-01-01T00:00:00.000Z';
        const ids = Array.from({ length: 200 }, (_, i) => String(1000 + i)).reverse();
        await db.insertInto('users').values(ids.map(id => ({
            id, apple_user_id: id, nickname: id, created_at: now, updated_at: now,
        }))).execute();
        for (const deleted of [0, 1]) {
            const date = deleted ? '2021-01-01T00:00:00.000Z' : now;
            await sql`INSERT INTO messages(id,user_id,type,is_deleted,created_at,updated_at)
                VALUES(${randomUUID()},'1000','text',${deleted},${date},${date})`.execute(db);
        }
        const get = (query = '') => request(app).get('/api/admin/users' + query).set('Authorization', `Bearer ${admin.token}`);
        const pages = [];
        for (const page of [1, 2, 3]) {
            const { body } = await get(page === 1 ? '' : '?page=' + page).expect(200);
            expect(body).toMatchObject({ page, pageSize: 100, total: 201 });
            expect(body.users).toHaveLength(page === 3 ? 1 : 100);
            pages.push(...body.users);
        }
        expect(pages.map(row => row.id)).toEqual([admin.id, ...ids]);
        expect(pages[200]).toMatchObject({ todoCount: 1, lastActive: '2021-01-01T00:00:00.000Z' });
        expect((await get('?page=99').expect(200)).body.page).toBe(3);
        for (const invalid of ['0', '-1', '1.5', '2&page=1', '9007199254740992']) {
            await get('?page=' + invalid).expect(400);
        }
    });

    it('keeps user identities restricted to admins', async () => {
        const user = await account(false, true);
        await request(app).get('/api/admin/users').expect(401);
        await request(app).get('/api/admin/users').set('Authorization', `Bearer ${user.token}`).expect(403);
    });
});
