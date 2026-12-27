import { releaseJobs } from './releaseJobs.js';
import { db } from './db.js';
import { currentSource } from './paimonSource.js';
import { sendPaimonSignal } from './emailDelivery.js';
import { logEvent } from './observability.js';
import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type { Database } from './db_types.js';
import { paimonConfig } from './paimonConfig.js';

const normalized = (text: string) => text.replace(/\r\n?/g, '\n').trim();

// A hint is not a receipt. Schedule it outside the business write so the
// scheduler never holds up a transaction. Rollbacks leave no claimable rows.
function notifyAfterWrite() {
    if (releaseJobs) setImmediate(() => releaseJobs?.wake('paimon'));
}

export async function enqueueTask(trx: Transaction<Database>, userId: string, id: string, previous?: string) {
    const route = paimonConfig();
    if (!route?.tasksEnabled || route.owner !== userId) return;
    const row = await trx.selectFrom('messages').select(['type','updated_at','text_content'])
        .where('id','=',id).where('user_id','=',userId)
        .where('is_deleted','=',0).where('is_cleared','=',0).where('collected_at','is',null)
        .where('scratchpad_asset','=',0).where('composition_parent_id','is',null).executeTakeFirst();
    if (!row) return;
    const content = normalized(row.text_content ?? '');
    if (row.type === 'text' && !content) return;
    if (previous !== undefined && normalized(previous) === content) return;
    const type = previous === undefined ? 'task.created' : 'task.updated';
    const now = Date.now();
    await sql`INSERT INTO paimon_outbox(event_id,event_type,occurred_at,message_id,revision,due_at)
        VALUES(${randomUUID()},${type},${new Date(now).toISOString()},${id},${row.updated_at},${now})
        ON CONFLICT(message_id,revision) DO NOTHING`.execute(trx);
    notifyAfterWrite();
}

export async function enqueueFeedback(trx: Transaction<Database>, id: string) {
    const now = Date.now();
    await sql`INSERT INTO paimon_outbox(event_id,event_type,occurred_at,feedback_id,due_at)
        VALUES(${randomUUID()},'feedback.created',${new Date(now).toISOString()},${id},${now})
        ON CONFLICT(feedback_id) DO NOTHING`.execute(trx);
    notifyAfterWrite();
}

const LEASE_MS = 60_000; // Longer than the 10 s DirectMail timeout.
const RETRY_MS = 15_000;
const MAX_ATTEMPTS = 6;
const BATCH_SIZE = 4;
type Claim = { event_id: string; event_type: string; attempts: number };

// due_at doubles as a visibility timeout. A single conditional write arbitrates
// a race even if an old worker dies between provider acceptance and recording it.
async function claimNext(now: number) {
    const { rows: [claim] } = await sql<Claim>`UPDATE paimon_outbox
        SET state='sending', attempts=attempts+1, due_at=${now+LEASE_MS}, reason=NULL
        WHERE event_id=(SELECT event_id FROM paimon_outbox
            WHERE due_at<=${now} AND state IN ('pending','sending') ORDER BY due_at,rowid LIMIT 1)
        RETURNING event_id,event_type,attempts`.execute(db);
    return claim;
}

async function finish(claim: Claim, result: 'accepted' | 'delivery_failed' | 'lease_expired' | 'inactive') {
    const now = Date.now();
    const retry = result === 'delivery_failed' && claim.attempts < MAX_ATTEMPTS;
    const state = retry ? 'pending' : result === 'accepted' ? 'accepted' : result === 'inactive' ? 'cancelled' : 'failed';
    const due = retry ? now + RETRY_MS * 2 ** (claim.attempts - 1) : null;
    const updated = await sql`UPDATE paimon_outbox SET state=${state},due_at=${due},
        finished_at=${retry ? null : now}, reason=${result === 'accepted' ? null : result}
        WHERE event_id=${claim.event_id} AND state='sending' AND attempts=${claim.attempts}`.execute(db);
    if (updated.numAffectedRows && due !== null) releaseJobs?.wake('paimon', due);
    if (updated.numAffectedRows && (state === 'failed' || retry)) {
        logEvent(retry ? 'warn' : 'error', 'paimon.delivery_failed', { attempt: claim.attempts, retry });
    }
}

export async function drainPaimon() {
    const config = paimonConfig();
    if (!config) return;
    if (!config.tasksEnabled) {
        // Retire retries and abandoned leases too, even when their due time is in the future.
        const now = Date.now();
        await sql`UPDATE paimon_outbox SET state='cancelled',reason='inactive',finished_at=${now},due_at=NULL
            WHERE due_at IS NOT NULL AND state IN ('pending','sending')
            AND event_type IN ('task.created','task.updated')`.execute(db);
    }
    for (let i = 0; i < BATCH_SIZE; i++) {
        const route = paimonConfig();
        if (!route) return;
        const claim = await claimNext(Date.now());
        if (!claim) {
            // Reconstruct the next retry or abandoned lease after a restart.
            const { rows: [next] } = await sql<{ due_at: number }>`SELECT due_at FROM paimon_outbox
                WHERE due_at IS NOT NULL ORDER BY due_at LIMIT 1`.execute(db);
            if (next) releaseJobs?.wake('paimon', next.due_at);
            return;
        }
        if (claim.attempts > MAX_ATTEMPTS) {
            await finish(claim, 'lease_expired');
            continue;
        }
        if (!route.tasksEnabled && claim.event_type !== 'feedback.created') {
            await finish(claim, 'inactive');
            continue;
        }
        const source = await currentSource(db, claim.event_id, 'sending');
        if (!source) {
            await finish(claim, 'inactive');
            continue;
        }
        try {
            await sendPaimonSignal(source.envelope);
        } catch {
            await finish(claim, 'delivery_failed');
            continue;
        }
        await finish(claim, 'accepted');
    }
    // Continue a backlog on the next owner tick without holding up a handoff.
    releaseJobs?.wake('paimon');
}
