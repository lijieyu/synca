import { sql, type Transaction } from 'kysely';
import type { Database } from './db_types.js';
import { decodeString } from 'micromark-util-decode-string';

// CommonMark also accepts entities and escaped punctuation inside image destinations.
export const imageIDs = (content: string) => [...new Set([...decodeString(content).matchAll(/synca-image:([0-9a-f-]{36})/gi)].map(match => match[1].toLowerCase()))];

type Source = 'record' | 'scratchpad' | 'copy';

/** Called inside the document write. Only composed assets need automatic reference lifetimes. */
export async function syncCompositionReferences(trx: Transaction<Database>, owner: string, kind: Source, source: string, content: string) {
    const ids = JSON.stringify(imageIDs(content));
    // Add before removing. In particular a scratchpad conflict/recovery copy is
    // registered before releasing the previous main document.
    if (ids !== '[]') {
        // A newly saved reference cancels even an explicitly requested cleanup, including a later undo.
        await sql`UPDATE messages SET scratch_cleanup_after=NULL WHERE user_id=${owner}
            AND scratch_cleanup_after IS NOT NULL AND id IN (SELECT value FROM json_each(${ids}))`.execute(trx);
        await sql`INSERT OR IGNORE INTO composition_references(user_id,kind,source_id,asset_id)
            SELECT ${owner},${kind},${source},id FROM messages
            WHERE user_id=${owner} AND composition_parent_id IS NOT NULL AND is_deleted=0 AND attachment_purged=0
              AND (attachment_expires_at IS NULL OR attachment_expires_at > ${new Date().toISOString()})
              AND id IN (SELECT value FROM json_each(${ids}))`.execute(trx);
    }
    await sql`DELETE FROM composition_references WHERE user_id=${owner} AND kind=${kind} AND source_id=${source}
        AND asset_id NOT IN (SELECT value FROM json_each(${ids}))`.execute(trx);
}

/** Collecting cannot revive a purged image still present in the record's text. */
export async function hasExpiredCompositionImage(trx: Transaction<Database>, parentId: string, content: string, now: string) {
    const refs = JSON.stringify(imageIDs(content));
    const result = await sql`SELECT id FROM messages WHERE composition_parent_id=${parentId}
        AND (attachment_purged != 0 OR is_deleted=1 OR attachment_expires_at<=${now})
        AND id IN (SELECT value FROM json_each(${refs})) LIMIT 1`.execute(trx);
    return result.rows.length > 0;
}
