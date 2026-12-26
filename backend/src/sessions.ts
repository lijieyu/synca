import { createHash } from 'node:crypto';
import { db } from './db.js';
import type { Kysely } from 'kysely';
import type { Database } from './db_types.js';

const sessionLifetimeMs = 365 * 24 * 60 * 60 * 1000;
export const sessionCutoff = () => new Date(Date.now() - sessionLifetimeMs).toISOString();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

// Clients may queue a logout offline. That proof cannot authenticate a request.
// Store only its digest as a lookup key and as the device binding.
export const sessionRef = (token: string) => digest(digest('synca-logout-v1:' + token));
export function logoutRef(header?: string): string | undefined {
    if (header?.startsWith('Bearer ') && !header.startsWith('Bearer synca_ai_') && header.slice(7).trim())
        return sessionRef(header.slice(7).trim());
    const proof = /^Logout ([a-f0-9]{64})$/.exec(header ?? '');
    return proof ? digest(proof[1]) : undefined;
}

export function activeSession(executor: Kysely<Database>, token: string) {
    return executor.selectFrom('sessions').select(['user_id','revocation_hash'])
        .where('token', '=', token).where('created_at', '>', sessionCutoff()).executeTakeFirst();
}

// Only the active worker backfills the bounded set of sessions issued before
// deployment (including any created while the previous API drains).
export async function backfillSessionReferences(): Promise<boolean> {
    const limit = 128;
    const rows = await db.selectFrom('sessions').select('token')
        .where('revocation_hash', 'is', null).limit(limit).execute();
    if (!rows.length) return false;
    await db.transaction().execute(async trx => {
        for (const {token} of rows) {
            await trx.updateTable('sessions').set({revocation_hash: sessionRef(token)})
                .where('token', '=', token).where('revocation_hash', 'is', null).execute();
        }
    });
    return rows.length === limit;
}

export async function revokeSession(ref: string): Promise<boolean> {
    return db.transaction().execute(async trx => {
        const removed = await trx.deleteFrom('sessions').where('revocation_hash', '=', ref).executeTakeFirst();
        await trx.deleteFrom('device_push_tokens').where('session_ref', '=', ref).execute();
        // An offline proof alone cannot identify a legacy session until it is
        // backfilled. Never acknowledge the logout prematurely.
        if (removed.numDeletedRows) return true;
        return !await trx.selectFrom('sessions').select('revocation_hash')
            .where('revocation_hash', 'is', null).executeTakeFirst();
    });
}

export async function pruneExpiredSessions() {
    const cutoff = sessionCutoff();
    await db.transaction().execute(async trx => {
        const expired = await trx.selectFrom('sessions').select(['token', 'revocation_hash'])
            .where('created_at', '<=', cutoff).orderBy('created_at').limit(256).execute();
        if (!expired.length) return;
        const refs = expired.map(row => row.revocation_hash ?? sessionRef(row.token));
        await trx.deleteFrom('device_push_tokens').where('session_ref', 'in', refs).execute();
        await trx.deleteFrom('sessions').where('token', 'in', expired.map(row => row.token)).execute();
    });
}
