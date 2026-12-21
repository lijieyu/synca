import { sql } from 'kysely';
import { setImmediate } from 'node:timers/promises';
import { db } from './db.js';
import { nextMessageTimestamp } from './messageRevision.js';

const policy = 'free30-pro365';
const batchSize = 100;

// Freeze the cutoff and scan boundary across restarts. Never grant a fresh
// retention period on every deployment, upgrade or retry.
export async function extendExistingAttachments(now = new Date()) {
    const cutoff = now.toISOString();
    await sql`INSERT OR IGNORE INTO attachment_retention_runs
        (policy, cutoff, last_row, upper_row, extended)
        VALUES (${policy}, ${cutoff}, 0, (SELECT COALESCE(MAX(rowid),0) FROM messages), 0)`.execute(db);
    while (true) {
        const done = await db.transaction().execute(async trx => {
            const [run] = (await sql<{cutoff:string; last_row:number; upper_row:number}>`
                SELECT cutoff,last_row,upper_row FROM attachment_retention_runs WHERE policy=${policy}`.execute(trx)).rows;
            if (run.last_row >= run.upper_row) return true;
            const [batch] = (await sql<{end:number}>`
                SELECT COALESCE(MAX(r),${run.upper_row}) AS end FROM
                (SELECT rowid AS r FROM messages WHERE rowid>${run.last_row} AND rowid<=${run.upper_row}
                 ORDER BY rowid LIMIT ${batchSize})`.execute(trx)).rows;
            const target = sql`strftime('%Y-%m-%dT%H:%M:%fZ', messages.created_at,
                CASE WHEN EXISTS (SELECT 1 FROM users WHERE id=messages.user_id AND
                    (lifetime_purchased_at IS NOT NULL OR subscription_expires_at>${run.cutoff}))
                THEN '+365 days' ELSE '+30 days' END)`;
            const changed = await sql`UPDATE messages SET
                attachment_expires_at=CASE WHEN attachment_expires_at IS NULL THEN NULL
                    ELSE MAX(attachment_expires_at,${target}) END,
                composition_expires_at=MAX(composition_expires_at,${target}),
                updated_at=${nextMessageTimestamp(new Date().toISOString())}
                WHERE rowid>${run.last_row} AND rowid<=${batch.end}
                AND type IN ('image','file') AND is_deleted=0 AND attachment_purged=0
                AND collected_at IS NULL AND scratch_cleanup_after IS NULL
                AND (scratchpad_asset=0 OR composition_parent_id IS NOT NULL)
                AND NOT EXISTS (SELECT 1 FROM messages parent WHERE parent.id=messages.composition_parent_id
                    AND (parent.collected_at IS NOT NULL OR parent.is_deleted=1))
                AND COALESCE(attachment_expires_at,composition_expires_at)>${run.cutoff}
                AND (attachment_expires_at<${target} OR composition_expires_at<${target})`.execute(trx);
            await sql`UPDATE attachment_retention_runs SET last_row=${batch.end},
                extended=extended+${Number(changed.numAffectedRows)} WHERE policy=${policy}`.execute(trx);
            return batch.end >= run.upper_row;
        });
        if (done) return;
        await setImmediate();
    }
}
