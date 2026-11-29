import fs from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { db } from '../src/db.js';
import { connection, type Scope } from '../src/aiCore.js';
import { runMigrations } from '../src/migrate.js';
import { createUser, resetDb } from '../src/store.js';
import { writeScratchpad } from '../src/scratchpad.js';

if (!process.env.DB_PATH?.includes('test')) throw new Error('AI document tests require an isolated test DB_PATH');
const scopes: Scope[] = ['read', 'create', 'update', 'delete', 'attachments'];
const imageData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=';
let userId: string, token: string, clock = Date.now();
beforeAll(runMigrations);
beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(clock += 61000);
    await resetDb();
    ({ userId, token } = await account(scopes));
});
afterEach(async () => {
    for (const row of await db.selectFrom('messages').select('image_path').where('image_path', 'is not', null).execute()) {
        await fs.unlink(`uploads/${row.image_path}`).catch(() => {});
    }
    vi.useRealTimers();
});
async function account(permissions: Scope[]) {
    const id = randomUUID();
    await createUser({ id, appleUserId: id, nickname: 'AI document test', now: new Date().toISOString() });
    await db.updateTable('users').set({ lifetime_purchased_at: new Date().toISOString() }).where('id', '=', id).execute();
    return { userId: id, ...(await connection(id, 'AI document test', permissions, 30)) };
}
function rpc(method: string, params: unknown, credential = token) {
    return request(app).post('/mcp').set('Authorization', `Bearer ${credential}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: 1, method, params });
}
async function call(name: string, arguments_: object, credential = token) {
    const response = await rpc('tools/call', { name, arguments: { toolVersion: '2', ...arguments_ } }, credential);
    expect(response.status).toBe(200);
    expect(response.body.error).toBeUndefined();
    return response.body.result;
}
async function json(name: string, args: object = {}, credential = token) {
    const result = await call(name, args, credential);
    return JSON.parse(result.content[0].text);
}
async function stageImage() {
    const staged = await json('create_attachment', { destination: 'scratchpad', kind: 'image', fileName: 'pixel.png',
        mimeType: 'image/png', base64: imageData, idempotencyKey: randomUUID() });
    expect(staged).toMatchObject({ id: expect.any(String), created: true });
    return staged.id as string;
}
it('advertises version 2 capabilities on MCP and executes old collected search and omitted version calls', async () => {
    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('MCP test listener has no TCP port');
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    const client = new Client({ name: 'Synca MCP parity tests', version: '1' });
    let listed;
    try {
        await client.connect(transport);
        listed = (await client.listTools()).tools;
        const empty = await client.callTool({ name: 'read_scratchpad', arguments: { toolVersion: '2' } });
        expect(empty.isError).toBeUndefined();
        expect(empty.content).toEqual([{ type: 'text', text: expect.stringContaining('"revision":0') }]);
    } finally {
        await client.close();
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    expect(listed.map((tool: { name: string }) => tool.name)).toEqual(expect.arrayContaining([
        'read_scratchpad', 'search_scratchpad', 'update_scratchpad', 'create_composed_record', 'update_composed_record',
    ]));
    expect(listed.find((tool: { name: string }) => tool.name === 'search_records').inputSchema.properties.isCollected).toBeDefined();
    const oldWrite = await rpc('tools/call', { name: 'create_record', arguments: { textContent: 'reference', isCollected: true, idempotencyKey: randomUUID() } });
    expect(oldWrite.body.result.isError).toBeUndefined();
    const search = await call('search_records', { isCollected: true, toolVersion: '1' });
    expect(JSON.parse(search.content[0].text).messages).toHaveLength(1);
    expect(JSON.parse(search.content[1].text)).toMatchObject({ currentVersion: '2', reportedVersion: '1', blocking: false });
    expect(JSON.parse(oldWrite.body.result.content[1].text)).toMatchObject({ reportedVersion: null, blocking: false });
});
it('reads and searches one bounded note, fences client saves, replays originals and refuses clearing', async () => {
    const args = { mode: 'append', content: '甲😀笔记', expectedRevision: 0, idempotencyKey: randomUUID() };
    const written = await json('update_scratchpad', args);
    expect(written).toMatchObject({ revision: 1, totalLength: 5 });
    expect(await json('read_scratchpad', { offset: 1, limit: 2 })).toMatchObject({ content: '😀', offset: 1, nextOffset: 3, revision: 1 });
    expect(await json('search_scratchpad', { query: '笔记' })).toMatchObject({ matches: [{ offset: 3, snippet: '甲😀笔记' }], nextOffset: null });
    expect(await json('read_scratchpad', { offset: 3, limit: 2, expectedRevision: 1 })).toMatchObject({ content: '笔记', nextOffset: null });
    expect((await writeScratchpad(userId, { content: 'native client update', expectedRevision: 1, mutationId: randomUUID() })).status).toBe(200);
    expect(await json('update_scratchpad', args)).toEqual(written);
    expect(await json('update_scratchpad', { ...args, content: 'different' })).toMatchObject({ code: 'idempotency_conflict' });
    expect(await json('update_scratchpad', { ...args, idempotencyKey: randomUUID() })).toMatchObject({ code: 'scratchpad_conflict' });
    expect(await json('read_scratchpad', { expectedRevision: 1 })).toMatchObject({ code: 'scratchpad_conflict' });
    expect(await json('update_scratchpad', { mode: 'replace', content: '', expectedRevision: 2, idempotencyKey: randomUUID() })).toMatchObject({ code: 'scratchpad_clear_requires_app' });
    expect(await json('update_scratchpad', { ...args, content: 'more', expectedRevision: 2, idempotencyKey: randomUUID() })).toMatchObject({ revision: 3 });
    expect(await json('read_scratchpad')).toMatchObject({ content: 'native client update\n\nmore', revision: 3 });
    expect(await json('update_scratchpad', { mode: 'replace', content: 'match match match', expectedRevision: 3, idempotencyKey: randomUUID() })).toMatchObject({ revision: 4 });
    expect(await json('search_scratchpad', { query: 'match', limit: 2 })).toMatchObject({ matches: [{ offset: 0 }, { offset: 6 }], revision: 4, nextOffset: 12 });
    expect(await json('search_scratchpad', { query: 'match', offset: 12, expectedRevision: 4 })).toMatchObject({ matches: [{ offset: 12 }], nextOffset: null });
});
it('stages hidden images, binds attachment reads to a live document, and keeps composition edits atomic', async () => {
    const a = await stageImage(), b = await stageImage();
    const original = await json('create_attachment', { kind: 'image', fileName: 'original.png', mimeType: 'image/png',
        base64: imageData, idempotencyKey: randomUUID() });
    expect((await json('search_records')).messages.map((m: { id: string }) => m.id)).toEqual([original.id]);
    const create = { imageIds: [b, a], idempotencyKey: randomUUID(), isCollected: true };
    expect(await json('create_composed_record', { ...create, imageIds: [original.id] })).toMatchObject({ code: 'image_not_available' });
    expect(await call('create_composed_record', { ...create, imageIds: [a, a] })).toMatchObject({ isError: true });
    const record = await json('create_composed_record', create);
    expect(record).toMatchObject({ id: expect.any(String), created: true, updatedAt: expect.any(String) });
    expect(await json('create_composed_record', create)).toEqual(record);
    expect(await json('read_record', { id: record.id })).toMatchObject({ composedImageIds: [b, a], images: [{ id: b, mimeType: 'image/png' }, { id: a, mimeType: 'image/png' }], textContent: `![](synca-image:${b}) ![](synca-image:${a})` });
    expect(await json('read_record', { id: a })).toMatchObject({ code: 'message_not_found' });
    expect(await json('read_attachment', { recordId: a })).toMatchObject({ code: 'message_not_found' });
    const scope = { recordId: a, parent: { type: 'record', id: record.id } };
    const foreign = await account(scopes);
    expect(await json('read_attachment', scope, foreign.token)).toMatchObject({ code: 'attachment_not_found' });
    expect((await call('read_attachment', scope)).content[0]).toMatchObject({ type: 'image', data: imageData });
    expect(await json('read_attachment', { ...scope, parent: { type: 'record', id: original.id } })).toMatchObject({ code: 'attachment_not_found' });
    const transfer = await json('attachment_transfer', { action: 'download', ...scope });
    const url = new URL(transfer.url);
    expect((await request(app).get(url.pathname + url.search).set('Authorization', `Bearer ${token}`)).status).toBe(200);
    const hidden = await db.selectFrom('messages').select(['image_path', 'composition_parent_id']).where('id', '=', a).executeTakeFirstOrThrow();
    expect(hidden.composition_parent_id).toBe(record.id);
    expect((await request(app).get(`/api/media/${hidden.image_path}`).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect(await json('update_records', { items: [{ id: record.id, expectedUpdatedAt: record.updatedAt }], textContent: 'unsafe legacy edit' }))
        .toMatchObject({ code: 'use_update_composed_record' });
    expect(await json('update_scratchpad', { mode: 'replace', content: `![](synca-image:${a})`, expectedRevision: 0, idempotencyKey: randomUUID() })).toMatchObject({ revision: 1 });
    expect(await json('read_scratchpad')).toMatchObject({ images: [{ id: a, mimeType: 'image/png', expiresAt: null }] });
    const noteParent = { recordId: a, parent: { type: 'scratchpad' } };
    expect((await call('read_attachment', noteParent)).content[0]).toMatchObject({ type: 'image', data: imageData });
    const edit = { id: record.id, expectedUpdatedAt: record.updatedAt, textContent: 'caption only', imageIds: [], idempotencyKey: randomUUID() };
    expect(await json('update_composed_record', { ...edit, textContent: '' })).toMatchObject({ code: 'use_record_deletion_confirmation' });
    expect(await json('update_composed_record', edit)).toMatchObject({ id: record.id, updatedAt: expect.any(String) });
    expect(await json('update_composed_record', edit)).toMatchObject({ id: record.id });
    expect(await json('update_composed_record', { ...edit, idempotencyKey: randomUUID(), textContent: 'stale' })).toMatchObject({ code: 'version_conflict' });
    expect((await request(app).get(url.pathname + url.search).set('Authorization', `Bearer ${token}`)).status).toBe(404);
    expect((await call('read_attachment', noteParent)).content[0]).toMatchObject({ type: 'image', data: imageData });
    expect(await json('read_record', { id: record.id })).toMatchObject({ textContent: 'caption only' });
});
it('enforces scopes, foreign ownership, revocation and expiration', async () => {
    const image = await stageImage();
    const other = await account(scopes);
    const readOnly = await connection(userId, 'read only', ['read'], 30);
    const noAttachments = await connection(userId, 'read and write', ['read', 'create', 'update'], 30);
    const available = (await rpc('tools/list', {}, readOnly.token)).body.result.tools.map((tool: { name: string }) => tool.name);
    expect(available).toContain('read_scratchpad');
    expect(available).not.toContain('update_scratchpad');
    expect(available).not.toContain('create_composed_record');
    const create = { imageIds: [image], idempotencyKey: randomUUID() };
    const permission = await request(app).post('/api/ai/tools/create_composed_record')
        .set('Authorization', `Bearer ${noAttachments.token}`).send(create);
    expect(permission.body).toMatchObject({ error: 'scope_required:attachments' });
    expect(await json('create_composed_record', create, other.token)).toMatchObject({ code: 'image_not_available' });
    await db.updateTable('messages').set({ attachment_expires_at: new Date(Date.now() - 1).toISOString() }).where('id', '=', image).execute();
    expect(await json('create_composed_record', create)).toMatchObject({ code: 'image_not_available' });
    await db.updateTable('ai_connections').set({ revoked_at: new Date().toISOString() }).where('id', '=', other.id).execute();
    expect((await rpc('tools/list', {}, other.token)).status).toBe(401);
});

it('stages a larger image over multipart and replays the scoped transfer without exposing a regular record', async () => {
    const png = Buffer.concat([Buffer.from(imageData, 'base64'), Buffer.alloc(5 * 1024 * 1024)]);
    const transfer = await json('attachment_transfer', { action: 'upload_scratchpad_image' });
    expect(transfer).toMatchObject({ method: 'POST', fileField: 'image' });
    const url = new URL(transfer.url);
    const uploadId = randomUUID();
    const upload = () => request(app).post(url.pathname).set('Authorization', `Bearer ${token}`)
        .set('X-Upload-ID', uploadId).set('X-Upload-Size', String(png.length)).attach('image', png, 'big.png');
    const uploaded = await upload();
    expect(uploaded.status).toBe(201);
    expect(uploaded.body).toMatchObject({ scratchpadAsset: true, id: expect.any(String) });
    expect((await upload()).body.id).toBe(uploaded.body.id);
    expect((await json('search_records')).messages).toEqual([]);
    const record = await json('create_composed_record', { imageIds: [uploaded.body.id], idempotencyKey: randomUUID() });
    const retained = await db.selectFrom('messages').select(['composition_parent_id', 'attachment_expires_at'])
        .where('id', '=', uploaded.body.id).executeTakeFirstOrThrow();
    expect(retained).toEqual({ composition_parent_id: record.id, attachment_expires_at: new Date(Date.now() + 30 * 86400000).toISOString() });
    const attachment = { recordId: uploaded.body.id, parent: { type: 'record', id: record.id } };
    expect(await json('read_attachment', attachment)).toMatchObject({ code: 'use_attachment_transfer' });
    const download = await json('attachment_transfer', { action: 'download', ...attachment });
    const result = await request(app).get(new URL(download.url).pathname).set('Authorization', `Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(Buffer.isBuffer(result.body) && result.body.equals(png)).toBe(true);
});

it('requires the attachment scope for hidden references through legacy text writes', async () => {
    const image = await stageImage();
    const connectionWithoutAssets = await connection(userId, 'text only', ['read', 'create', 'update'], 30);
    const credential = connectionWithoutAssets.token;
    const marker = `![](synca-image:${image})`;
    expect(await json('create_record', { textContent: marker, idempotencyKey: randomUUID() }, credential))
        .toMatchObject({ code: 'scope_required:attachments' });
    const plain = await json('create_record', { textContent: `literal synca-image:${randomUUID()}`, idempotencyKey: randomUUID() }, credential);
    const current = await json('read_record', { id: plain.id }, credential);
    expect(await json('update_records', { items: [{ id: plain.id, expectedUpdatedAt: current.updatedAt }], textContent: marker }, credential))
        .toMatchObject({ code: 'scope_required:attachments' });
    expect(await json('update_records', { items: [{ id: plain.id, expectedUpdatedAt: current.updatedAt }], textContent: 'edit plain text' }, credential))
        .toMatchObject({ operationId: expect.any(String) });
});
