import {deadlineSchema} from './schedule.js';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { AIError, assertActive, hash, operation, publicOrigin, readMessage, requireScope, versionedId, type Actor } from './aiCore.js';
import { allowedImageMimeTypes, imageExtensionForMimeType } from './attachmentPolicy.js';
import { imageIDs, referencedImages, syncCompositionReferences } from './compositionReferences.js';
import { db } from './db.js';
import type { Database } from './db_types.js';
import { nextMessageTimestamp } from './messageRevision.js';
import { isRecordTextWithinLimit, MAX_RECORD_TEXT_LENGTH } from './recordText.js';
import { MAX_SCRATCHPAD_LENGTH, readScratchpad, saveScratchpad } from './scratchpad.js';
import { storagePolicy } from './storagePolicy.js';
import { createMessage } from './store.js';

const keySchema = z.string().uuid();
const notePage = {
    offset: z.number().int().min(0).max(MAX_SCRATCHPAD_LENGTH).default(0).describe('UTF-16 offset from the preceding nextOffset.'),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().describe('Pin subsequent pages to the first response revision.'),
};
export const readScratchpadSchema = z.object({
    ...notePage,
    limit: z.number().int().min(1).max(16000).default(8000),
}).strict();
export const searchScratchpadSchema = z.object({
    ...notePage,
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(50).default(20),
}).strict();
export const updateScratchpadSchema = z.object({
    mode: z.enum(['append', 'replace']),
    content: z.string().max(MAX_SCRATCHPAD_LENGTH),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    idempotencyKey: keySchema,
}).strict();

function noteMetadata(note: Awaited<ReturnType<typeof readScratchpad>>) {
    return { revision: note.revision, updatedAt: note.updatedAt, totalLength: note.content.length };
}

function checkNoteRevision(note: Awaited<ReturnType<typeof readScratchpad>>, revision?: number) {
    if (revision !== undefined && note.revision !== revision) {
        throw new AIError(409, 'scratchpad_conflict', 'Read the latest note and review the changes before retrying.');
    }
}

// Keep valid surrogate pairs together even if a caller supplies an arbitrary offset.
function safeBoundary(text: string, index: number) {
    const code = text.charCodeAt(index);
    const previous = text.charCodeAt(index - 1);
    return code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff ? index + 1 : index;
}

function imageRows(trx: Transaction<Database>, userId: string, ids: string[]) {
    return trx.selectFrom('messages').where('user_id', '=', userId).where('type', '=', 'image')
        .where('scratchpad_asset', '=', 1)
        .where(sql<boolean>`id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`);
}

function unavailableImage(row: { is_deleted: number; attachment_purged: number; attachment_expires_at: string | null }, now: string) {
    return Boolean(row.is_deleted || row.attachment_purged || (row.attachment_expires_at && row.attachment_expires_at <= now));
}

function imageMimeType(row: { file_mime_type: string | null; image_path: string | null }) {
    if (row.file_mime_type) return row.file_mime_type;
    const extension = path.extname(row.image_path ?? '').toLowerCase();
    return allowedImageMimeTypes.find(type => imageExtensionForMimeType(type) === extension || (extension === '.jpeg' && type === 'image/jpeg')) ?? null;
}

async function imagesMetadata(trx: Transaction<Database>, userId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await imageRows(trx, userId, ids)
        .select(['id', 'file_mime_type', 'attachment_expires_at', 'attachment_purged', 'is_deleted', 'image_path']).execute();
    const byId = new Map(rows.map(row => [row.id, row]));
    const now = new Date().toISOString();
    return ids.flatMap(id => {
        const row = byId.get(id);
        if (!row) return [];
        return [{ id, mimeType: imageMimeType(row), expiresAt: row.attachment_expires_at, attachmentExpired: unavailableImage(row, now) || !row.image_path }];
    });
}

export async function readNote(actor: Actor, args: z.infer<typeof readScratchpadSchema>) {
    requireScope(actor, 'read');
    return db.transaction().execute(async trx => {
        await assertActive(actor, trx);
        const note = await readScratchpad(actor.userId, trx);
        checkNoteRevision(note, args.expectedRevision);
        const offset = safeBoundary(note.content, Math.min(args.offset, note.content.length));
        const end = safeBoundary(note.content, Math.min(note.content.length, offset + args.limit));
        const content = note.content.slice(offset, end);
        // Metadata catches an ordinary image marker split across a page boundary.
        const imageContext = note.content.slice(Math.max(0, offset - 60), Math.min(note.content.length, end + 60));
        const images = await imagesMetadata(trx, actor.userId, imageIDs(imageContext));
        return { ...noteMetadata(note), content, offset, nextOffset: end < note.content.length ? end : null, images };
    });
}

export async function searchNote(actor: Actor, args: z.infer<typeof searchScratchpadSchema>) {
    requireScope(actor, 'read');
    return db.transaction().execute(async trx => {
        await assertActive(actor, trx);
        const note = await readScratchpad(actor.userId, trx);
        checkNoteRevision(note, args.expectedRevision);
        const matches: { offset: number; snippet: string }[] = [];
        let offset = note.content.indexOf(args.query, args.offset);
        while (offset >= 0 && matches.length < args.limit) {
            const start = safeBoundary(note.content, Math.max(0, offset - 80));
            const end = safeBoundary(note.content, offset + args.query.length + 80);
            matches.push({ offset, snippet: note.content.slice(start, end) });
            offset = note.content.indexOf(args.query, offset + args.query.length);
        }
        return { ...noteMetadata(note), matches, nextOffset: offset >= 0 ? offset : null };
    });
}

async function idempotent<T>(
    actor: Actor, kind: string, args: { idempotencyKey: string },
    run: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
    return db.transaction().execute(async trx => {
        await assertActive(actor, trx);
        const payload = { requestHash: hash(JSON.stringify(args)) };
        const previous = await trx.selectFrom('ai_operations').select(['kind', 'payload', 'result'])
            .where('user_id', '=', actor.userId).where('connection_id', '=', actor.id)
            .where('request_key', '=', args.idempotencyKey).executeTakeFirst();
        if (previous) {
            if (previous.kind !== kind || previous.payload !== JSON.stringify(payload)) throw new AIError(409, 'idempotency_conflict');
            return JSON.parse(previous.result!) as T;
        }
        const result = await run(trx);
        await trx.insertInto('ai_operations').values(operation(actor, kind, payload, result, args.idempotencyKey)).execute();
        return result;
    });
}

async function liveImages(trx: Transaction<Database>, userId: string, ids: string[], now: string) {
    if (!ids.length) return [];
    const rows = await imageRows(trx, userId, ids).selectAll().where('is_deleted', '=', 0).where('attachment_purged', '=', 0)
        .where('image_path', 'is not', null).where(eb => eb.or([eb('attachment_expires_at', 'is', null), eb('attachment_expires_at', '>', now)])).execute();
    if (rows.length !== ids.length) throw new AIError(422, 'image_not_available');
    for (let offset = 0; offset < rows.length; offset += 24) {
        const found = await Promise.all(rows.slice(offset, offset + 24).map(async row => {
            try { return (await fs.stat(imageFile(row.image_path))).isFile(); }
            catch { return false; }
        }));
        if (found.some(exists => !exists)) throw new AIError(422, 'image_not_available');
    }
    return rows;
}

export async function updateNote(actor: Actor, args: z.infer<typeof updateScratchpadSchema>) {
    requireScope(actor, 'update');
    return idempotent(actor, 'update_scratchpad', args, async trx => {
        const current = await readScratchpad(actor.userId, trx);
        checkNoteRevision(current, args.expectedRevision);
        if (!args.content.trim() && args.mode === 'replace' && current.content.trim()) {
            throw new AIError(409, 'scratchpad_clear_requires_app', 'To clear the note, open Note in Synca, select its content, and clear it there.');
        }
        const separator = current.content.endsWith('\n\n') || args.content.startsWith('\n\n') ? '' :
            current.content.endsWith('\n') || args.content.startsWith('\n') ? '\n' : '\n\n';
        const content = args.mode === 'append'
            ? current.content && args.content ? current.content + separator + args.content : current.content || args.content
            : args.content;
        if (current.content === content) return noteMetadata(current);
        if (content.length > MAX_SCRATCHPAD_LENGTH) throw new AIError(400, 'scratchpad_too_long');
        const currentImages = new Set(imageIDs(current.content));
        const ids = imageIDs(content);
        if (ids.some(id => !currentImages.has(id))) requireScope(actor, 'attachments');
        const now = new Date().toISOString();
        await liveImages(trx, actor.userId, ids, now);
        return noteMetadata(await saveScratchpad(trx, actor.userId, content, current.revision + 1, randomUUID(), now));
    });
}

const caption = z.string().trim().refine(isRecordTextWithinLimit).describe(
    `Complete caption, excluding image markers. The saved record including generated markers is limited to ${MAX_RECORD_TEXT_LENGTH} graphemes.`,
);
const imageIdSchema = z.string().uuid().transform(value => value.toLowerCase());
const uniqueImages = (ids: string[]) => ids.length === new Set(ids).size;
export const createComposedSchema = z.object({
    textContent: caption.default(''),
    imageIds: z.array(imageIdSchema).min(1).max(12).refine(uniqueImages, 'Duplicate images'),
    categoryId: z.string().uuid().optional(),
    isCollected: z.boolean().optional(),deadline:deadlineSchema.optional(),
    idempotencyKey: keySchema,
}).strict();
export const updateComposedSchema = versionedId.extend({
    textContent: caption,
    imageIds: z.array(imageIdSchema).max(12).refine(uniqueImages, 'Duplicate images'),
    idempotencyKey: keySchema,
}).strict();

function composition(caption: string, imageIds: string[]) {
    if (imageIDs(caption).length) throw new AIError(400, 'use_ordered_image_ids');
    const imageRow = imageIds.map(id => `![](synca-image:${id})`).join(' ');
    const content = [caption, imageRow].filter(Boolean).join('\n\n');
    if (!content) {
        throw new AIError(409, 'use_record_deletion_confirmation', 'Use prepare_delete_records, then obtain explicit confirmation before calling delete_records.');
    }
    if (!isRecordTextWithinLimit(content)) throw new AIError(400, 'composed_record_too_long');
    return content;
}

async function prepareCompositionImages(
    trx: Transaction<Database>, userId: string, parentId: string, ids: string[], now: string, isCollected: boolean,
) {
    const rows = await liveImages(trx, userId, ids, now);
    const standalone = rows.filter(row => row.composition_parent_id === null).map(row => row.id);
    if (!standalone.length) return;
    // Keep native note uploads with pre-existing references on the shared note
    // lifetime path. Fresh staging can become a record-owned asset without copying bytes.
    const referenced = await referencedImages(trx, userId, standalone);
    const fresh = standalone.filter(id => !referenced.has(id));
    if (!fresh.length) return;
    const expiresAt = new Date(Date.parse(now) + storagePolicy(true).retentionDays * 86400000).toISOString();
    await trx.updateTable('messages').set({
        collected_at: null, composition_parent_id: parentId, composition_expires_at: expiresAt,
        attachment_expires_at: isCollected ? null : expiresAt,
        scratch_cleanup_after: null, scratch_unreferenced_since: null,
    }).where('user_id', '=', userId).where('id', 'in', fresh).execute();
}

export async function createComposed(actor: Actor, args: z.infer<typeof createComposedSchema>) {
    requireScope(actor, 'create');
    requireScope(actor, 'attachments');
    return idempotent(actor, 'create_composed_record', args, async trx => {
        const id = randomUUID();
        const now = new Date().toISOString();
        const content = composition(args.textContent, args.imageIds);
        if (args.categoryId && !await trx.selectFrom('message_categories').select('id').where('user_id', '=', actor.userId)
            .where('id', '=', args.categoryId).executeTakeFirst()) throw new AIError(404, 'category_not_found');
        await prepareCompositionImages(trx, actor.userId, id, args.imageIds, now, Boolean(args.isCollected));
        await createMessage({
            id, userId: actor.userId, type: 'text', textContent: content, composedImageIds: args.imageIds, categoryId: args.categoryId,
            sourceDevice: `AI: ${actor.name}`.slice(0, 50), now, isCollected: args.isCollected,deadline:args.deadline,
        }, trx);
        const row = await trx.selectFrom('messages').select('updated_at').where('id', '=', id).executeTakeFirstOrThrow();
        return { id, created: true, updatedAt: row.updated_at };
    });
}

export async function updateComposed(actor: Actor, args: z.infer<typeof updateComposedSchema>) {
    requireScope(actor, 'update');
    if (args.imageIds.length) requireScope(actor, 'attachments');
    return idempotent(actor, 'update_composed_record', args, async trx => {
        const row = await trx.selectFrom('messages').selectAll().where('id', '=', args.id).where('user_id', '=', actor.userId)
            .where('is_deleted', '=', 0).where('scratchpad_asset', '=', 0).executeTakeFirst();
        if (!row) throw new AIError(404, 'message_not_found');
        if (row.type !== 'text') throw new AIError(400, 'text_message_required');
        if (row.updated_at !== args.expectedUpdatedAt) throw new AIError(409, 'version_conflict');
        const content = composition(args.textContent, args.imageIds);
        const now = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString();
        await prepareCompositionImages(trx, actor.userId, row.id, args.imageIds, now, Boolean(row.collected_at));
        const result = await trx.updateTable('messages').set({
            text_content: content, composition_image_ids: args.imageIds.length ? JSON.stringify(args.imageIds) : null,
            updated_at: nextMessageTimestamp(now, actor.userId),
        }).where('id', '=', row.id).where('user_id', '=', actor.userId).returning('updated_at').executeTakeFirstOrThrow();
        await syncCompositionReferences(trx, actor.userId, 'record', row.id, content);
        return { id: row.id, updatedAt: result.updated_at };
    });
}

export async function readRecordDocument(actor: Actor, id: string) {
    const message = await readMessage(actor, id);
    if (!message.textContent) return message;
    const ids = imageIDs(message.textContent);
    if (!ids.length) return message;
    const images = await db.transaction().execute(async trx => {
        await assertActive(actor, trx);
        return imagesMetadata(trx, actor.userId, ids);
    });
    return { ...message, images };
}

export const attachmentParentSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('scratchpad') }).strict(),
    z.object({ type: z.literal('record'), id: z.string().uuid() }).strict(),
]);
export type AttachmentParent = z.infer<typeof attachmentParentSchema>;

function imageFile(filename: string | null) {
    if (!filename || filename === '.' || filename === '..' || filename !== path.basename(filename)) throw new AIError(404, 'attachment_not_found');
    return path.resolve('uploads', filename);
}

export async function scopedImage(actor: Actor, id: string, parent: AttachmentParent) {
    requireScope(actor, 'read');
    requireScope(actor, 'attachments');
    return db.transaction().execute(async trx => {
        await assertActive(actor, trx);
        const content = parent.type === 'scratchpad'
            ? (await readScratchpad(actor.userId, trx)).content
            : (await trx.selectFrom('messages').select('text_content').where('id', '=', parent.id).where('user_id', '=', actor.userId)
                .where('is_deleted', '=', 0).where('scratchpad_asset', '=', 0).where('type', '=', 'text').executeTakeFirst())?.text_content;
        if (!content || !imageIDs(content).includes(id.toLowerCase())) throw new AIError(404, 'attachment_not_found');
        const asset = await imageRows(trx, actor.userId, [id.toLowerCase()]).selectAll().executeTakeFirst();
        if (!asset) throw new AIError(404, 'attachment_not_found');
        if (unavailableImage(asset, new Date().toISOString())) throw new AIError(410, 'attachment_expired');
        return { file: imageFile(asset.image_path), fileName: asset.file_name, mimeType: imageMimeType(asset) ?? 'application/octet-stream' };
    });
}

export function scopedImageUrl(id: string, parent: AttachmentParent) {
    return `${publicOrigin()}/api/ai/document-images/${id}/${parent.type === 'record' ? parent.id : 'scratchpad'}`;
}
