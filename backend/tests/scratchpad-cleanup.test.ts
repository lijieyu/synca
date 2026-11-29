import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {sql} from 'kysely';
import request from 'supertest';
import {afterEach, beforeAll, beforeEach, expect, it, vi} from 'vitest';
import app from '../src/app.js';
import {db} from '../src/db.js';
import {runMigrations} from '../src/migrate.js';
import {createMessage, createSession, purgeMessageMedia, resetDb} from '../src/store.js';
import {preserveScratchpadCopy, readScratchpad, releaseScheduledScratchImages, writeScratchpad} from '../src/scratchpad.js';
let account: string, token: string, directory: string;
const observed = '2030-01-01T00:00:00.000Z', due = '2030-01-31T00:00:00.000Z';
const ref = (id: string) => `![photo](synca-image:${id})`;
const state = (id: string) => db.selectFrom('messages').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
async function upload() {
    const id = randomUUID(); await fs.writeFile(path.join(directory, id + '.png'), 'original');
    await createMessage({id, userId: account, type: 'image', scratchpadAsset: true, isCollected: true,
        imagePath: id + '.png', now: '2020-01-01T00:00:00.000Z'}); return id;
}
const save = (content: string, expectedRevision: number) => writeScratchpad(account, {content, expectedRevision, mutationId: randomUUID()});
beforeAll(runMigrations);
beforeEach(async () => {
    await resetDb(); account = randomUUID(); token = randomUUID();
    await db.insertInto('users').values({id: account, apple_user_id: randomUUID(), nickname: 'Cleanup fixture',
        lifetime_purchased_at: observed, created_at: observed, updated_at: observed}).execute();
    await createSession(token, account); directory = await fs.mkdtemp(path.join(os.tmpdir(), 'synca-auto-cleanup-'));
});
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(directory, {recursive: true, force: true}); });
it('starts a full thirty days on first unreferenced observation, never on upload age', async () => {
    const id = await upload(); await releaseScheduledScratchImages(observed);
    expect((await state(id)).scratch_cleanup_after).toBe(due);
    await releaseScheduledScratchImages('2030-01-30T23:59:59.999Z'); expect((await state(id)).is_deleted).toBe(0);
    await releaseScheduledScratchImages(due); const released = await state(id); expect(released.is_deleted).toBe(1);
    await purgeMessageMedia(released, directory, directory, due); expect((await state(id)).attachment_purged).toBe(1);
    await expect(fs.stat(path.join(directory, id + '.png'))).rejects.toMatchObject({code: 'ENOENT'});
});
it('replaces historical seven-day queues with a fresh grace and preserves it on migration reruns', async () => {
    const id = await upload(); await db.updateTable('messages').set({scratch_cleanup_after: '2020-01-08T00:00:00.000Z'}).where('id', '=', id).execute();
    await runMigrations(); await releaseScheduledScratchImages(observed);
    expect(await state(id)).toMatchObject({is_deleted: 0, scratch_cleanup_after: due});
    await runMigrations(); await releaseScheduledScratchImages('2030-01-02T00:00:00.000Z'); expect((await state(id)).scratch_cleanup_after).toBe(due);
});
it('cancels on re-reference and restarts grace only after the next unreferenced observation', async () => {
    const id = await upload(); await releaseScheduledScratchImages(observed);
    expect((await save(ref(id), 0)).status).toBe(200); expect((await state(id)).scratch_cleanup_after).toBeNull();
    await save('', 1); await releaseScheduledScratchImages('2030-01-20T00:00:00.000Z');
    expect((await state(id)).scratch_cleanup_after).toBe('2030-02-19T00:00:00.000Z');
    await releaseScheduledScratchImages(due); expect((await state(id)).is_deleted).toBe(0);
});
it('protects unindexed encoded recovery, collected and completed record references; excludes composed images', async () => {
    const copy = await upload(), collected = await upload(), completed = await upload(), composed = await upload();
    await releaseScheduledScratchImages(observed);
    await db.insertInto('scratchpad_conflicts').values({id: randomUUID(), user_id: account,
        content: `![photo](synca-image&colon;${copy})`, created_at: observed}).execute();
    for (const [id, clear] of [[collected, 0], [completed, 1]] as const) {
        const recordId = randomUUID(); await createMessage({id: recordId, userId: account, type: 'text', textContent: ref(id), isCollected: !clear, now: observed});
        if (clear) await db.updateTable('messages').set({is_cleared: 1}).where('id', '=', recordId).execute();
    }
    await db.updateTable('messages').set({composition_parent_id: randomUUID()}).where('id', '=', composed).execute();
    await releaseScheduledScratchImages(due);
    for (const id of [copy, collected, completed, composed]) expect((await state(id)).is_deleted).toBe(0);
    expect((await state(copy)).scratch_cleanup_after).toBeNull();
});
it('rechecks a recovery copy saved after release before claiming physical purge', async () => {
    const id = await upload(); await releaseScheduledScratchImages(observed); await releaseScheduledScratchImages(due); const released = await state(id); expect(released.is_deleted).toBe(1);
    await preserveScratchpadCopy(account, {content: ref(id), mutationId: randomUUID()}); await purgeMessageMedia(released, directory, directory, due);
    expect(await state(id)).toMatchObject({is_deleted: 0, attachment_purged: 0, attachment_expires_at: null});
    expect(await fs.readFile(path.join(directory, id + '.png'), 'utf8')).toBe('original');
});
it('retries failed unlink safely and rejects missing-image saves without overwriting the main note', async () => {
    const id = await upload(); await save('keep cloud content', 0); await releaseScheduledScratchImages(observed); await releaseScheduledScratchImages(due);
    const fail = vi.spyOn(fs, 'unlink').mockRejectedValueOnce(Object.assign(new Error('busy'), {code: 'EBUSY'}));
    await expect(purgeMessageMedia(await state(id), directory, directory, due)).rejects.toThrow('busy'); fail.mockRestore();
    expect((await state(id)).attachment_purged).toBe(2); await purgeMessageMedia(await state(id), directory, directory, due);
    expect((await state(id)).attachment_purged).toBe(1); expect((await save('offline draft ' + ref(id), 1)).status).toBe(422);
    expect((await readScratchpad(account)).content).toBe('keep cloud content');
    await preserveScratchpadCopy(account, {content: 'offline draft ' + ref(id), mutationId: randomUUID()});
    expect((await readScratchpad(account)).content).toBe('keep cloud content');
});
it('renews an old-client duplicate-upload retry without keeping the old deadline', async () => {
    const id = await upload(); await releaseScheduledScratchImages(observed);
    const response = await request(app).post('/scratchpad/images').set('Authorization', `Bearer ${token}`).set('X-Upload-ID', id);
    expect(response.status).toBe(201); expect((await state(id)).scratch_cleanup_after).toBeNull();
    await releaseScheduledScratchImages('2030-01-20T00:00:00.000Z'); expect((await state(id)).scratch_cleanup_after).toBe('2030-02-19T00:00:00.000Z');
});
it('does not treat an upload reservation still in progress as abandoned', async () => {
    const id = await upload(); await releaseScheduledScratchImages(observed);
    await sql`INSERT INTO upload_reservations(id,user_id,bytes,kind,expires_at) VALUES(${id},${account},8,'image','2030-02-01T00:00:00.000Z')`.execute(db);
    await releaseScheduledScratchImages(due); expect(await state(id)).toMatchObject({is_deleted: 0, scratch_cleanup_after: null});
});

it('renews authenticated image access, but not an unauthenticated request', async () => {
    const id = await upload(); const filename = id + '.png';
    await fs.copyFile(path.join(directory, filename), path.resolve('uploads', filename));
    try {
        await releaseScheduledScratchImages(observed);
        await request(app).get('/api/media/' + filename).expect(401);
        expect((await state(id)).scratch_cleanup_after).toBe(due);
        await request(app).get('/api/media/' + filename).set('Authorization', `Bearer ${token}`).expect(200);
        expect((await state(id)).scratch_cleanup_after).toBeNull();
    } finally { await fs.rm(path.resolve('uploads', filename), {force:true}); }
});
it('keeps a legacy manual endpoint compatible without allowing seven-day deadlines', async () => {
    const id = await upload();
    await db.updateTable('messages').set({scratch_cleanup_after: '2020-01-08T00:00:00.000Z'}).where('id', '=', id).execute();
    const response = await request(app).put('/scratchpad/unused-images/' + id).set('Authorization', `Bearer ${token}`).send({scheduled:true});
    expect(response.status).toBe(200);
    expect(Date.parse(response.body.cleanupAfter)-Date.now()).toBeGreaterThan(29.99*86400000);
    await request(app).put('/scratchpad/unused-images/' + id).set('Authorization', `Bearer ${token}`).send({scheduled:false}).expect(200);
    expect((await state(id)).scratch_cleanup_after).toBeNull();
});

it('protects surviving local draft images even when a different missing image rejects the save', async () => {
    const id = await upload(); await save('latest cloud', 0); await releaseScheduledScratchImages(observed);
    const result = await save(ref(id) + ref(randomUUID()), 1);
    expect(result.status).toBe(422); expect((await readScratchpad(account)).content).toBe('latest cloud');
    expect((await state(id)).scratch_cleanup_after).toBeNull();
    await releaseScheduledScratchImages('2030-01-20T00:00:00.000Z');
    expect((await state(id)).scratch_cleanup_after).toBe('2030-02-19T00:00:00.000Z');
});
