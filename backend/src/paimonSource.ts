import SQLite from 'better-sqlite3';
import { isAbsolute } from 'node:path';
import { sql, Kysely, SqliteDialect } from 'kysely';
import type { Database } from './db_types.js';
import { approvedOwner, eventSchema } from './paimonProtocol.js';
import { z } from 'zod';

interface SourceRow {
    event_id: string;
    event_type: string;
    occurred_at: string;
    object_id: string;
    task_owner: string | null;
    revision: string;
    current_revision: string;
    finished_at: number | null;
}

// Re-check the actual object at delivery AND verification. Read only IDs and
// event metadata. No data from a mailbox can choose an account, table or query.
export async function currentSource(connection: Kysely<Database>, id: string, state: 'sending' | 'accepted') {
    const { rows: [row] } = await sql<SourceRow>`
        SELECT o.event_id, o.event_type, o.occurred_at, coalesce(m.id,f.id) AS object_id,
            m.user_id AS task_owner, coalesce(o.revision,f.created_at) AS revision,
            coalesce(m.updated_at,f.updated_at) AS current_revision, o.finished_at
        FROM paimon_outbox o
        LEFT JOIN messages m ON o.message_id=m.id
        LEFT JOIN feedbacks f ON o.feedback_id=f.id
        WHERE o.event_id=${id} AND o.state=${state} AND (
            (o.event_type='feedback.created' AND f.id IS NOT NULL) OR
            (o.event_type IN ('task.created','task.updated') AND m.user_id IS NOT NULL
                AND m.updated_at>=o.revision AND NOT EXISTS (
                    SELECT 1 FROM paimon_outbox newer
                    WHERE newer.message_id=o.message_id AND newer.revision>o.revision)
                AND m.is_deleted=0 AND m.is_cleared=0 AND m.collected_at IS NULL
                AND m.scratchpad_asset=0 AND m.composition_parent_id IS NULL
                AND (m.type='text' OR (m.attachment_purged=0 AND
                    (m.attachment_expires_at IS NULL OR m.attachment_expires_at>${new Date().toISOString()}))))
        )`.execute(connection);
    if (!row || (row.event_type !== 'feedback.created' &&
        (!row.task_owner || row.task_owner !== approvedOwner(row.task_owner)))) return null;
    const signal = eventSchema.safeParse({
        version: 1, eventId: row.event_id, project: 'synca', eventType: row.event_type,
        occurredAt: row.occurred_at, severity: 'info',
    });
    if (!signal.success || !z.uuid().safeParse(row.object_id).success ||
        !z.iso.datetime().safeParse(row.revision).success || !z.iso.datetime().safeParse(row.current_revision).success) return null;
    return {
        envelope: signal.data,
        sourceId: row.object_id,
        sourceType: row.event_type === 'feedback.created' ? 'feedback' : 'task',
        revision: row.revision,
        currentRevision: row.current_revision,
        committedAt: row.occurred_at, // Timestamp recorded in the committing transaction, not mail delivery.
        state,
        acceptedAt: state === 'accepted' && row.finished_at !== null ? new Date(row.finished_at).toISOString() : null,
    };
}

// Never import db.ts or dotenv here. Only the local operator supplies the
// absolute database path and owner. Mail is an untrusted, bounded stdin frame.
export const MAX_SIGNAL_BYTES = 1024;
// The production reader needs neither mail configuration nor a service credential.
// Exactly one lowercase random event UUID on stdin. Never trust a source ID from mail.
export async function verifyEventId(path: string, raw: string) {
    if (!isAbsolute(path) || raw.length > 37) return null;
    const id = raw.endsWith('\n') ? raw.slice(0,-1) : raw;
    if (!z.uuidv4().safeParse(id).success || id !== id.toLowerCase()) return null;
    let connection: Kysely<Database> | undefined;
    try {
        const file = new SQLite(path, { readonly: true, fileMustExist: true, timeout: 1000 });
        connection = new Kysely<Database>({ dialect: new SqliteDialect({ database: file }) });
        file.pragma('query_only = ON');
        file.pragma('trusted_schema = OFF');
        const verified = await currentSource(connection, id, 'accepted');
        return verified?.acceptedAt ? verified : null;
    } catch {
        return null;
    } finally {
        await connection?.destroy();
    }
}

export async function verifySignal(path: string, raw: string) {
    if (process.env.SYNCA_PAIMON_ENABLED !== 'true' || !approvedOwner() ||
        Buffer.byteLength(raw) > MAX_SIGNAL_BYTES) return null;
    try {
        const event = eventSchema.parse(JSON.parse(raw));
        if (event.project !== 'synca' || JSON.stringify(event) !== raw.trim()) return null;
        const verified = await verifyEventId(path, event.eventId);
        return verified && JSON.stringify(verified.envelope) === raw.trim()
            ? { envelope: verified.envelope, objectId: verified.sourceId } : null;
    } catch {
        return null;
    }
}
