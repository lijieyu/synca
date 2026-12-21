import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { sql } from 'kysely';
import app from '../src/app.js';
import { db } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { createSession, resetDb } from '../src/store.js';
import { cleanupExpiredAttachments, reserveUpload, trackUpload, storagePolicy, storageUsage } from '../src/storage.js';
import { imageIDs, preserveScratchpadCopy, writeScratchpad } from '../src/scratchpad.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
let userId: string, auth: string;
const paths = new Set<string>();
beforeAll(runMigrations);
beforeEach(async () => {
    await resetDb(); userId = randomUUID(); const token = randomUUID(), now = new Date().toISOString();
    await db.insertInto('users').values({ id: userId, apple_user_id: userId, nickname: 'composer', created_at: now, updated_at: now }).execute();
    await createSession(token, userId); auth = 'Bearer ' + token;
});
afterEach(async () => {
    const rows = await db.selectFrom('messages').select('image_path').where('user_id', '=', userId).execute();
    for (const row of rows) if (row.image_path) paths.add(path.resolve('uploads', row.image_path));
    await Promise.all([...paths].map(p => fs.rm(p, { force: true }))); paths.clear();
});
function send(id = randomUUID(), size = png.length * 2, collected = false, category?: string) {
    const req = request(app).post('/messages/composed').set('Authorization', auth).set('X-Upload-ID', id).set('X-Upload-Size', String(size))
        .field('textContent', 'caption').field('isCollected', String(collected));
    if (category) req.field('categoryId', category);
    return req;
}
async function compose(collected = false) {
    const id = randomUUID(); const result = await send(id, png.length * 2, collected).attach('images', png, 'first.png').attach('images', png, 'second.png');
    expect(result.status).toBe(201); const ids = imageIDs(result.body.textContent);
    expect(result.body.textContent).toBe('caption\n\n' + ids.map(asset => '![](synca-image:' + asset + ')').join(' ')); expect(ids).toHaveLength(2);
    expect(result.body.composedImageIds).toEqual(ids);
    return { id, ids, message: result.body };
}
it('commits one visible task, counts it once after migration and replays an acknowledged upload', async () => {
    const { id } = await compose();
    const list = await request(app).get('/messages').set('Authorization', auth);
    expect(list.body.messages.map((m: { id: string }) => m.id)).toEqual([id]);
    expect((await request(app).get('/messages/uncleared-count').set('Authorization', auth)).body.count).toBe(1);
    await runMigrations();
    expect(await db.selectFrom('message_usage_events').select('message_id').where('user_id', '=', userId).execute()).toEqual([{ message_id: id }]);
    expect((await send(id).attach('images', png, 'a.png').attach('images', png, 'b.png')).body.id).toBe(id);
    expect(await storageUsage(userId)).toBe(2 * png.length);
    expect((await sql`SELECT * FROM upload_reservations`.execute(db)).rows).toHaveLength(0);
});
it('rejects one invalid file atomically, cleans disk and refuses missing categories', async () => {
    const before = await fs.readdir('uploads');
    expect((await send().attach('images', png, 'ok.png').attach('images', Buffer.alloc(png.length), 'fake.png')).status).toBe(400);
    expect((await send(randomUUID(), png.length, false, randomUUID()).attach('images', png, 'ok.png')).status).toBe(409);
    await expect.poll(async () => (await sql`SELECT * FROM upload_reservations`.execute(db)).rows.length).toBe(0);
    expect((await fs.readdir('uploads')).sort()).toEqual(before.sort());
    expect(await storageUsage(userId)).toBe(0);
    expect(await db.selectFrom('messages').select('id').where('user_id', '=', userId).execute()).toHaveLength(0);
});
it('enforces aggregate declared bytes and account capacity', async () => {
    expect((await send(randomUUID(), png.length).attach('images', png, 'a.png').attach('images', png, 'b.png')).status).toBe(413);
    await compose();
    await db.updateTable('messages').set({ file_size: storagePolicy(false).limitBytes / 2 - 1 }).where('type', '=', 'image').execute();
    expect((await send().attach('images', png, 'a.png')).body.error).toBe('storage_limit_reached');
});
it('retains library assets and protects a recovery copy after deleting its parent', async () => {
    const { id, ids } = await compose(true);
    const assets = await db.selectFrom('messages').selectAll().where('id', 'in', ids).execute();
    expect(assets.every(a => a.attachment_expires_at === null)).toBe(true);
    const ref = '![](synca-image:' + ids[0] + ')', copyId = randomUUID();
    await preserveScratchpadCopy(userId, { content: ref, mutationId: copyId });
    expect((await request(app).delete('/messages/' + ids[0]).set('Authorization', auth).set('X-Synca-Features', 'collections')).status).toBe(409);
    expect((await request(app).delete('/messages/' + id).set('Authorization', auth).set('X-Synca-Features', 'collections')).status).toBe(200);
    await cleanupExpiredAttachments();
    expect(await storageUsage(userId)).toBe(png.length);
    await request(app).delete('/scratchpad/conflicts/' + copyId).set('Authorization', auth).expect(200);
    await cleanupExpiredAttachments(); expect(await storageUsage(userId)).toBe(0);
});
it('keeps a shared scratch image and expires an uncollected sibling', async () => {
    const { ids } = await compose();
    await writeScratchpad(userId, { content: '![](synca-image:' + ids[0] + ')', expectedRevision: 0, mutationId: randomUUID() });
    await cleanupExpiredAttachments(new Date(Date.now() + 31 * 86400000));
    expect(await storageUsage(userId)).toBe(png.length);
    const row = await db.selectFrom('messages').selectAll().where('id', '=', ids[0]).executeTakeFirstOrThrow();
    expect(row.attachment_expires_at).toBeNull();
    await request(app).get('/api/media/' + row.image_path).set('Authorization', auth).expect(200);
});
it('collects outstanding images with their parent and clears only visible tasks', async () => {
    const { id, ids, message } = await compose();
    await request(app).patch('/messages/' + id + '/collect').set('Authorization', auth).set('X-Synca-Features', 'collections').send({ expectedUpdatedAt: message.updatedAt }).expect(200);
    expect((await db.selectFrom('messages').select('attachment_expires_at').where('id', 'in', ids).execute()).every(r => r.attachment_expires_at === null)).toBe(true);
    expect((await request(app).post('/messages/clear-all').set('Authorization', auth)).body.clearedCount).toBe(0);
});
it('preserves a shared record across owner edits and releases it after deleting completed tasks', async () => {
    const { id, ids, message } = await compose();
    const ref = '![shared](SYNCA-IMAGE&#58;' + ids[0].toUpperCase() + ')';
    const other = await request(app).post('/messages').set('Authorization', auth).send({ textContent: ref }).expect(201);
    await request(app).patch('/messages/' + id + '/text').set('Authorization', auth).send({ textContent: 'updated', expectedUpdatedAt: message.updatedAt }).expect(200);
    expect(await storageUsage(userId)).toBe(png.length);
    const before = await request(app).post('/messages/clear-all').set('Authorization', auth);
    expect(before.body.clearedCount).toBe(2);
    await request(app).post('/messages/delete-completed').set('Authorization', auth).expect(200, { ok: true, deletedCount: 2 });
    await cleanupExpiredAttachments();
    expect(await storageUsage(userId)).toBe(0);
    expect((await db.selectFrom('messages').select('is_deleted').where('id', '=', other.body.id).executeTakeFirstOrThrow()).is_deleted).toBe(1);
});
it('admits a composition into the last free slot, replays it at quota, and rejects a new key and foreign reuse', async () => {
    for (let i = 0;i < 19;i++) await request(app).post('/messages').set('Authorization', auth).send({ textContent: 'Record ' + i }).expect(201);
    const { id, ids } = await compose();
    await send(id).attach('images', png, 'a.png').expect(201);
    expect((await send().attach('images', png, 'b.png')).body.error).toBe('daily_limit_reached');
    const foreign = randomUUID(), token = randomUUID(), now = new Date().toISOString();
    await db.insertInto('users').values({ id: foreign, apple_user_id: foreign, nickname: 'foreign', created_at: now, updated_at: now }).execute();
    await createSession(token, foreign);
    await send(id).set('Authorization', 'Bearer ' + token).attach('images', png, 'x.png').expect(409);
    const asset = await db.selectFrom('messages').select('image_path').where('id', '=', ids[0]).executeTakeFirstOrThrow();
    await request(app).get('/api/media/' + asset.image_path).set('Authorization', 'Bearer ' + token).expect(403);
});

it('sweeps every file from a crashed multi-image reservation and allows retrying the key', async () => {
    const id = randomUUID();
    expect(await reserveUpload(userId, png.length * 2, storagePolicy(false).limitBytes, 'composition', id)).toBe(id);
    for (let i = 0;i < 2;i++) {
        const filename = randomUUID() + '.png', target = path.resolve('uploads', filename);
        await trackUpload(id, filename); await fs.writeFile(target, png); paths.add(target);
    }
    await cleanupExpiredAttachments(new Date(Date.now() + 2 * 3600000));
    for (const target of paths) await expect(fs.stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await send(id).attach('images', png, 'a.png').attach('images', png, 'b.png').expect(201);
});
it('preserves the normal expired-attachment collection boundary for a composed task', async () => {
    const { id, ids, message } = await compose();
    await db.updateTable('messages').set({ attachment_expires_at: '2000-01-01T00:00:00.000Z' }).where('id', '=', ids[0]).execute();
    await request(app).patch('/messages/' + id + '/collect').set('Authorization', auth).set('X-Synca-Features', 'collections')
        .send({ expectedUpdatedAt: message.updatedAt }).expect(410, { error: 'attachment_expired' });
    expect((await db.selectFrom('messages').select('collected_at').where('id', '=', id).executeTakeFirstOrThrow()).collected_at).toBeNull();
});
it('preserves Markdown indentation and trailing spaces in the caption', async () => {
    const caption = '    literal code  ';
    const result = await request(app).post('/messages/composed').set('Authorization', auth).set('X-Upload-ID', randomUUID())
        .set('X-Upload-Size', String(png.length)).field('textContent', caption).attach('images', png, 'a.png').expect(201);
    expect(result.body.textContent).toBe(caption + '\n\n![](synca-image:' + result.body.composedImageIds[0] + ')');
});
it('marks an account with only a composed send as operation-active',async()=>{
    await compose();
    const activity=await sql<{has_operation:number}>`SELECT has_operation FROM daily_activities WHERE user_id=${userId}`.execute(db);
    expect(activity.rows).toEqual([{has_operation:1}]);
});
