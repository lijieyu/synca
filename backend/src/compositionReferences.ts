import { sql, type Transaction } from 'kysely';
import type { Database } from './db_types.js';
import { decodeString } from 'micromark-util-decode-string';

// CommonMark also accepts entities and escaped punctuation inside image destinations.
export const imageIDs = (content: string) => [...new Set([...decodeString(content).matchAll(/synca-image:([0-9a-f-]{36})/gi)].map(match => match[1].toLowerCase()))];

type Source = 'record' | 'scratchpad' | 'copy';
export const SCRATCH_IMAGE_CLEANUP_DELAY_MS = 30 * 86400000;

/** Called inside the document write. Only composed assets need automatic reference lifetimes. */
export async function syncCompositionReferences(trx: Transaction<Database>, owner: string, kind: Source, source: string, content: string) {
    const ids = JSON.stringify(imageIDs(content));
    const now = new Date().toISOString();
    // The browser's undo history outlives an autosave. Remember only live assets
    // this note is releasing; a pre-existing tombstone/expired file must never revive.
    const undoCandidates = kind === 'scratchpad' ? await sql<{id:string}>`SELECT m.id FROM messages m
        JOIN composition_references r ON r.asset_id=m.id AND r.user_id=m.user_id
        WHERE r.user_id=${owner} AND r.kind='scratchpad' AND r.source_id=${source}
          AND m.composition_parent_id IS NOT NULL AND m.scratchpad_asset=1
          AND m.is_deleted=0 AND m.attachment_purged=0
          AND (m.attachment_expires_at IS NULL OR m.attachment_expires_at>${now})
          AND m.id NOT IN (SELECT value FROM json_each(${ids}))`.execute(trx) : null;
    // Add before removing. In particular a scratchpad conflict/recovery copy is
    // registered before releasing the previous main document.
    if (ids !== '[]') {
        // A newly saved reference cancels even an explicitly requested cleanup, including a later undo.
        await sql`UPDATE messages SET scratch_cleanup_after=NULL,scratch_unreferenced_since=NULL WHERE user_id=${owner} AND is_deleted=0
            AND (scratch_cleanup_after IS NOT NULL OR scratch_unreferenced_since IS NOT NULL) AND id IN (SELECT value FROM json_each(${ids}))`.execute(trx);
        await sql`INSERT OR IGNORE INTO composition_references(user_id,kind,source_id,asset_id)
            SELECT ${owner},${kind},${source},id FROM messages
            WHERE user_id=${owner} AND composition_parent_id IS NOT NULL AND is_deleted=0 AND attachment_purged=0
              AND (attachment_expires_at IS NULL OR attachment_expires_at > ${new Date().toISOString()})
              AND id IN (SELECT value FROM json_each(${ids}))`.execute(trx);
    }
    await sql`DELETE FROM composition_references WHERE user_id=${owner} AND kind=${kind} AND source_id=${source}
        AND asset_id NOT IN (SELECT value FROM json_each(${ids}))`.execute(trx);
    if (undoCandidates?.rows.length) {
        // The existing removal trigger tombstones the last composed reference.
        // Before this transaction becomes visible, transfer only those last-note
        // assets to the ordinary note-image grace policy. No file is copied and
        // its bytes continue counting against the same owner's storage quota.
        const candidates=JSON.stringify(undoCandidates.rows.map(row=>row.id));
        const cleanupAfter=new Date(Date.parse(now)+SCRATCH_IMAGE_CLEANUP_DELAY_MS).toISOString();
        await sql`UPDATE messages SET is_deleted=0,composition_parent_id=NULL,composition_expires_at=NULL,
            attachment_expires_at=NULL,scratch_unreferenced_since=${now},scratch_cleanup_after=${cleanupAfter}
            WHERE user_id=${owner} AND id IN (SELECT value FROM json_each(${candidates}))
              AND is_deleted=1 AND attachment_purged=0 AND composition_parent_id IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM composition_references WHERE asset_id=messages.id)`.execute(trx);
    }
}

/** Collecting cannot revive a purged image still present in the record's text. */
export async function hasExpiredCompositionImage(trx: Transaction<Database>, parentId: string, content: string, now: string) {
    const refs = JSON.stringify(imageIDs(content));
    const result = await sql`SELECT id FROM messages WHERE composition_parent_id=${parentId}
        AND (attachment_purged != 0 OR is_deleted=1 OR attachment_expires_at<=${now})
        AND id IN (SELECT value FROM json_each(${refs})) LIMIT 1`.execute(trx);
    return result.rows.length > 0;
}

/** Include encoded destinations, literal examples, collected records and historical recovery copies. */
export async function referencedImages(trx: Transaction<Database>, userId: string, candidates:string[]) {
    const wanted=new Set(candidates.map(id=>id.toLowerCase()));
    const documents = trx.selectFrom('scratchpads').select('content').where('user_id','=',userId)
        .unionAll(trx.selectFrom('scratchpad_conflicts').select('content').where('user_id','=',userId))
        .unionAll(trx.selectFrom('messages').select('text_content as content').where('user_id','=',userId)
            .where('is_deleted','=',0).where('type','=','text').where('text_content','is not',null).$narrowType<{content:string}>()).stream();
    const references=new Set<string>();
    for await(const {content} of documents){
        for(const id of imageIDs(content))if(wanted.has(id))references.add(id);
        if(references.size===wanted.size)break;
    }
    return references;
}
