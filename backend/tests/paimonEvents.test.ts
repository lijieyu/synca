import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { db, sqlite } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { createSession, createUser, resetDb } from '../src/store.js';
import { connection } from '../src/aiCore.js';

if (process.env.DB_PATH !== 'synca.test.sqlite') throw Error('Isolated test database required');
const owner = randomUUID(), other = randomUUID();
const auth = 'Bearer ' + randomUUID(), outsider = 'Bearer ' + randomUUID();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
const post = (path: string, session = auth) => request(app).post(path).set('Authorization', session);
const create = (textContent: string, extra = {}) => post('/messages').send({ textContent, ...extra }).expect(201);
const patch = (id: string, kind: string, data: object, session = auth) =>
    request(app).patch('/messages/' + id + '/' + kind).set('Authorization', session).set('X-Synca-Features', 'collections').send(data);
const events = () => sqlite.prepare('SELECT * FROM paimon_outbox ORDER BY rowid').all() as Record<string, unknown>[];

beforeAll(runMigrations);
beforeEach(async () => {
    await resetDb();
    for (const [id, token] of [[owner, auth], [other, outsider]]) {
        const now = new Date().toISOString();
        await createUser({ id, appleUserId: randomUUID(), nickname: 'private nickname', now });
        await createSession(token.slice(7), id);
        await db.updateTable('users').set({ lifetime_purchased_at: now }).where('id','=',id).execute();
    }
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('No provider traffic')));
});
afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    for (const { image_path, file_path } of sqlite.prepare('SELECT image_path,file_path FROM messages').all() as any[]) {
        if (image_path) await fs.rm('uploads/' + image_path, { force: true });
        if (file_path) await fs.rm('files/' + file_path, { force: true });
    }
    for (const { image_paths } of sqlite.prepare('SELECT image_paths FROM feedbacks').all() as any[]) {
        for (const file of JSON.parse(image_paths ?? '[]')) await fs.rm('feedback_uploads/' + file, { force: true });
    }
});

it('migrates an existing database without replaying any historical record or feedback', async () => {
    await create('old task');
    await post('/feedback', outsider).send({ content: 'old feedback', email:'old@example.com' }).expect(201);
    await runMigrations();
    expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE name='paimon_outbox'").get()).toEqual({name:'paimon_outbox'});
    expect(events()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
});

// Replace only the operator and recipient pins with synthetic identities. Exercise real auth and storage.
vi.mock('../src/paimonProtocol.js', async original => ({
    ...await original<typeof import('../src/paimonProtocol.js')>(), approvedOwner: () => owner,
    approvedRecipient: () => process.env.SYNCA_PAIMON_TO === 'operator+paimon@gmail.com' ? process.env.SYNCA_PAIMON_TO : null,
}));
function enable() {
    vi.stubEnv('SYNCA_RELEASE','isolation');
    vi.stubEnv('SYNCA_PAIMON_ENABLED','true');
    vi.stubEnv('SYNCA_PAIMON_TASKS_ENABLED','true');
    vi.stubEnv('SYNCA_PAIMON_FROM','alerts@example.com');
    vi.stubEnv('SYNCA_PAIMON_TO','operator+paimon@gmail.com');
    vi.stubEnv('ALIYUN_DM_ACCOUNT_NAME','alerts@example.com');
    vi.stubEnv('ALIYUN_DM_ACCESS_KEY_ID','synthetic');
    vi.stubEnv('ALIYUN_DM_ACCESS_KEY_SECRET','synthetic-only');
}
it('accepts only authenticated owner creates across Web and native, ignoring all client identity hints', async () => {
    enable();
    await post('/messages', outsider).set('X-Synca-Account', owner)
        .send({ textContent:'private other', userId:owner, sourceDevice:'iPhone', origin:'client' }).expect(201);
    await post('/messages','Bearer invalid').send({ textContent:'unauthorized' }).expect(401);
    await create('library', { isCollected:true });
    await create('  ');
    const web = await post('/messages').set('X-Synca-Client','web').send({textContent:'private web',sourceDevice:'AI: Paimon'}).expect(201);
    const ios = await create('private mobile', {sourceDevice:'iPhone'});
    expect(events()).toMatchObject([
        { message_id:web.body.id, event_type:'task.created', revision:web.body.updatedAt, state:'pending' },
        { message_id:ios.body.id, event_type:'task.created', revision:ios.body.updatedAt, state:'pending' },
    ]);
    expect(JSON.stringify(events())).not.toContain('private');
    expect(fetch).not.toHaveBeenCalled();
});
it('captures anonymous feedback but no client details and no failed validation', async () => {
    enable();
    await post('/feedback',outsider).send({ content:'',email:'private@example.com' }).expect(400);
    await post('/feedback',outsider).field('content','private feedback').field('email','private@example.com')
        .field('deviceModel','private phone').attach('images',png,'private.png').expect(201);
    const feedback = sqlite.prepare('SELECT id FROM feedbacks').get() as {id:string};
    expect(events()).toMatchObject([{ event_type:'feedback.created',feedback_id:feedback.id,message_id:null,revision:null }]);
    const serialized = JSON.stringify(events());
    for (const field of [other,owner,'private','@','feedback-','.png']) expect(serialized).not.toContain(field);
    const {image_paths} = sqlite.prepare('SELECT image_paths FROM feedbacks WHERE id=?').get(feedback.id) as {image_paths:string};
    for (const name of JSON.parse(image_paths)) await fs.rm('feedback_uploads/'+name, {force:true});
    sqlite.prepare('DELETE FROM feedbacks WHERE id=?').run(feedback.id);
    expect(events()).toEqual([]);
});
it('only emits a meaningful pending edit once, not metadata, retries, completed or collected edits', async () => {
    const legacy = (await create('old text')).body;
    enable();
    const edit = (m: any, textContent: string) => patch(m.id,'text',{ textContent, expectedUpdatedAt:m.updatedAt });
    const changed = (await edit(legacy,'new text').expect(200)).body;
    await edit(legacy,'new text').expect(409);
    const same = (await edit(changed,' new text\n').expect(200)).body;
    const category = (await post('/message-categories').send({name:'Private',color:'mint'}).expect(201)).body;
    const moved = (await patch(same.id,'category',{categoryId:category.id}).expect(200)).body;
    await patch(same.id,'deadline',{deadline:'2030-07-10',expectedUpdatedAt:moved.updatedAt}).expect(200);
    const completed = (await patch(same.id,'completion',{isCleared:true}).expect(200)).body;
    await edit(completed,'edited while done').expect(200);
    const reopened = (await patch(same.id,'completion',{isCleared:false}).expect(200)).body;
    const collected = (await patch(same.id,'collect',{expectedUpdatedAt:reopened.updatedAt}).expect(200)).body;
    await edit(collected,'edited in library').expect(200);
    expect(events()).toMatchObject([{message_id:legacy.id,event_type:'task.updated',revision:changed.updatedAt}]);
});
it('records one composed parent and one media reordering despite upload and edit retries', async () => {
    enable();
    const id = randomUUID(), editId = randomUUID();
    const send = () => post('/messages/composed').set('X-Upload-ID',id).set('X-Upload-Size',String(2*png.length))
        .field('textContent','private').attach('images',png,'1.png').attach('images',png,'2.png').expect(201);
    const first = (await send()).body;
    await send();
    const order = [...first.composedImageIds].reverse();
    const edit = () => post('/messages/'+id+'/composition').set('X-Upload-ID',editId).set('X-Upload-Size','0')
        .field('textContent','private').field('expectedUpdatedAt',first.updatedAt).field('imageOrder',JSON.stringify(order)).expect(200);
    const edited = (await edit()).body;
    await edit();
    await post('/scratchpad/images').set('X-Upload-ID',randomUUID()).set('X-Upload-Size',String(png.length)).attach('image',png,'hidden.png').expect(201);
    expect(events()).toMatchObject([
        {event_type:'task.created',message_id:id,revision:first.updatedAt},
        {event_type:'task.updated',message_id:id,revision:edited.updatedAt},
    ]);
});
it('includes visible standalone attachments only once and excludes AI upload sessions', async () => {
    enable();
    const {token} = await connection(owner,'iPhone',['read','create','attachments'],1);
    for (const kind of ['image','file']) {
        const upload = (session:string, id:string) => post('/messages/'+kind,session)
            .set('X-Upload-ID',id).set('X-Upload-Size',String(png.length)).field('sourceDevice','iOS')
            .attach(kind,png,kind==='image'?'shot.png':'doc.pdf').expect(201);
        const id=randomUUID();
        await upload(auth,id);
        await upload(auth,id);
        await upload('Bearer '+token,randomUUID());
    }
    expect(events().map(e=>e.event_type)).toEqual(['task.created','task.created']);
});
it('does not echo MCP, even under a human device name, retries or an AI edit of a manual task', async () => {
    const previous = (await create('ordinary')).body;
    enable();
    const {token} = await connection(owner,'iOS',['read','create','update','attachments'],1);
    const rpc = (name:string, args:object) => post('/mcp','Bearer '+token).set('Accept','application/json, text/event-stream')
        .send({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{toolVersion:'3',...args}}}).expect(200);
    const args = {textContent:'automated',idempotencyKey:randomUUID()};
    const [a,b] = await Promise.all([rpc('create_record',args),rpc('create_record',args)]);
    expect(a.body.result.isError).not.toBe(true);
    expect(a.body.result.content).toEqual(b.body.result.content);
    const edit = await rpc('update_records',{items:[{id:previous.id,expectedUpdatedAt:previous.updatedAt}],textContent:'bot update'});
    expect(edit.body.result.isError).not.toBe(true);
    await post('/messages','Bearer '+token).send({textContent:'bot',sourceDevice:'Web'}).expect(403);
    expect(sqlite.prepare("SELECT COUNT(*) n FROM messages WHERE text_content='automated'").get()).toEqual({n:1});
    expect(events()).toEqual([]);
});
it('rolls back record, edit, usage and feedback when their outbox insert fails', async () => {
    const old = (await create('untouched')).body;
    enable();
    sqlite.exec("CREATE TEMP TRIGGER fail_signal BEFORE INSERT ON paimon_outbox BEGIN SELECT RAISE(ABORT,'fixture'); END");
    try {
        await post('/messages').send({textContent:'rollback'}).expect(500);
        await patch(old.id,'text',{textContent:'rollback',expectedUpdatedAt:old.updatedAt}).expect(500);
        await post('/feedback',outsider).send({content:'rollback',email:'example@example.com'}).expect(500);
        expect(sqlite.prepare('SELECT text_content FROM messages').all()).toEqual([{text_content:'untouched'}]);
        expect(sqlite.prepare('SELECT COUNT(*) n FROM message_usage_events').get()).toEqual({n:1});
        expect(sqlite.prepare('SELECT id FROM feedbacks').all()).toEqual([]);
        expect(events()).toEqual([]);
    } finally { sqlite.exec('DROP TRIGGER fail_signal'); }
});

it.each([
    ['SYNCA_PAIMON_ENABLED','false'],['SYNCA_RELEASE',''],['SYNCA_PAIMON_TO',''],
    ['SYNCA_PAIMON_TO','a@example.com,b@example.com'],['SYNCA_PAIMON_TO','abc@example.com\nBcc:spy@example.com'],
    ['SYNCA_PAIMON_TO','operator@gmail.com'], ['SYNCA_PAIMON_TO','operator+paimon@outlook.com'],
    ['SYNCA_PAIMON_TO','someone+paimon@gmail.com'], ['SYNCA_PAIMON_FROM','other@example.com'],['SYNCA_PAIMON_TO','alerts@example.com'],
])('fails closed for missing or unsafe %s and leaves ordinary API access intact', async (key,value) => {
    enable();
    vi.stubEnv(key,value);
    await request(app).get('/auth/capabilities').expect(200);
    const made = (await create('legitimate task')).body;
    await patch(made.id,'text',{expectedUpdatedAt:made.updatedAt,textContent:'edited'}).expect(200);
    await post('/feedback',outsider).send({content:'feedback',email:'other@example.com'}).expect(201);
    await request(app).get('/messages').set('Authorization',auth).expect(200);
    await request(app).delete('/messages/'+made.id).set('Authorization',auth).expect(200);
    expect(events()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
});

const drain = async () => (await import('../src/paimonOutbox.js')).drainPaimon();
const accepted = () => new Response(JSON.stringify({RequestId:randomUUID(), Message:'untrusted reply'}));
const sent = (index = 0) => {
    const [url, options] = vi.mocked(fetch).mock.calls[index];
    expect(url).toBe('https://dm.aliyuncs.com/');
    expect(options?.redirect).toBe('error');
    const mail = new URLSearchParams(String(options?.body));
    expect(mail.get('AccountName')).toBe('alerts@example.com');
    expect(mail.get('ToAddress')).toBe('operator+paimon@gmail.com');
    expect(mail.has('HtmlBody')).toBe(false);
    const envelope = JSON.parse(mail.get('TextBody')!);
    expect(mail.get('Subject')).toBe('[Paimon-Event-v1]');
    return envelope;
};
it('sends exactly six allowlisted fields with a new event UUID and no content or caller credentials', async () => {
    enable();
    const sensitive = 'private text 13800000000 secret-token @example.com';
    const message = (await create(sensitive)).body;
    await post('/feedback',outsider).field('content',sensitive).field('email','sensitive@example.com').attach('images',png,'secret.png').expect(201);
    const log = vi.spyOn(console,'info').mockImplementation(()=>{});
    vi.mocked(fetch).mockImplementation(async()=>accepted());
    await drain();
    await drain();
    expect(fetch).toHaveBeenCalledTimes(2);
    const records = events();
    expect(records.map(r=>r.state)).toEqual(['accepted','accepted']);
    for (const [index,row] of records.entries()) {
        const event = sent(index);
        expect(event).toEqual({version:1,eventId:row.event_id,project:'synca',eventType:row.event_type,
            occurredAt:row.occurred_at,severity:'info'});
        expect(event.eventId).toMatch(/^[a-f0-9-]{36}$/);
        expect(event.occurredAt).toEqual(new Date(event.occurredAt).toISOString());
        for (const secret of [message.id,owner,other,sensitive,'private','example.com','secret',row.feedback_id].filter(Boolean)) {
            expect(JSON.stringify([event,log.mock.calls])).not.toContain(String(secret));
        }
    }
});
it('persists bounded retries with the same ID and never stores provider contents', async () => {
    enable();
    await create('network test');
    const secret = 'very private recipient and credential';
    const errorLog = vi.spyOn(console,'error').mockImplementation(()=>{});
    const warnLog = vi.spyOn(console,'warn').mockImplementation(()=>{});
    vi.mocked(fetch).mockRejectedValue(Error(secret));
    vi.useFakeTimers({toFake:['Date']});
    try {
        for (let i=1;i<=6;i++) {
            await drain();
            const [row] = events();
            expect(row).toMatchObject({ attempts:i, state:i<6?'pending':'failed', reason:'delivery_failed' });
            expect(sent(i-1)).toEqual(sent(0));
            if (i<6) {
                expect(row.due_at).toBe(Date.now()+15_000*2**(i-1));
                vi.setSystemTime(Number(row.due_at)-1);
                await drain();
                expect(fetch).toHaveBeenCalledTimes(i);
                vi.setSystemTime(Number(row.due_at));
            }
        }
        vi.setSystemTime(Date.now()+86400000);
        await drain();
        expect(fetch).toHaveBeenCalledTimes(6);
        expect(JSON.stringify([events(),errorLog.mock.calls,warnLog.mock.calls])).not.toContain(secret);
    } finally { vi.useRealTimers(); }
});
it('fences workers, recovers a crashed lease, and ignores late results from the old attempt', async () => {
    enable();
    await create('lease');
    let finish!: (response:Response)=>void;
    const stalled = new Promise<Response>(resolve=>{finish=resolve;});
    vi.mocked(fetch).mockReturnValueOnce(stalled).mockImplementation(async()=>accepted());
    const first = drain();
    await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));
    expect(events()[0]).toMatchObject({state:'sending',attempts:1});
    await Promise.all([drain(),drain()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    sqlite.prepare('UPDATE paimon_outbox SET due_at=0').run();
    await Promise.all([drain(),drain()]);
    finish(new Response('{}',{status:502}));
    await first;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sent(0)).toEqual(sent(1));
    expect(events()[0]).toMatchObject({state:'accepted',attempts:2,reason:null});
});
it('refuses to send when switched off or when the object ceased to be an active task', async () => {
    enable();
    const done = (await create('done')).body, library = (await create('library')).body, deleted = (await create('deleted')).body;
    vi.stubEnv('SYNCA_PAIMON_ENABLED','false');
    await drain();
    expect(events().every(e=>e.attempts===0)).toBe(true);
    await patch(done.id,'completion',{isCleared:true}).expect(200);
    await patch(library.id,'collect',{expectedUpdatedAt:library.updatedAt}).expect(200);
    await request(app).delete('/messages/'+deleted.id).set('Authorization',auth).expect(200);
    enable();
    await drain();
    expect(fetch).not.toHaveBeenCalled();
    expect(events().map(e=>e.state)).toEqual(['cancelled','cancelled','cancelled']);
});

it('wakes delivery after a write and schedules the next attempt without waiting for a sweep', async () => {
    enable();
    const jobs = await import('../src/releaseJobs.js');
    const wake = vi.fn();
    vi.spyOn(jobs, 'releaseJobs', 'get').mockReturnValue({wake,enqueue:vi.fn()} as any);
    await create('signal');
    await new Promise(resolve => setImmediate(resolve));
    expect(wake).toHaveBeenCalledWith('paimon');
    wake.mockClear();
    await post('/feedback',outsider).send({content:'signal',email:'other@example.com'}).expect(201);
    await new Promise(resolve => setImmediate(resolve));
    expect(wake).toHaveBeenCalledWith('paimon');
    await drain();
    expect(wake).toHaveBeenCalledWith('paimon',events()[0].due_at);
    // A replaced process has lost all in-memory timers.
    wake.mockClear();
    await drain();
    expect(wake).toHaveBeenCalledWith('paimon',events()[0].due_at);
});

it('only resolves an exact, accepted, still-current signal through a separate read-only database', async () => {
    enable();
    const made = (await create('private text')).body;
    await post('/feedback', outsider).send({content:'private feedback',email:'secret@example.com'}).expect(201);
    const {verifySignal} = await import('../src/paimonSource.js');
    const verify = (data: unknown) => verifySignal(sqlite.name,JSON.stringify(data));
    const [row] = events();
    const signal = {version:1,eventId:row.event_id,project:'synca',eventType:row.event_type,occurredAt:row.occurred_at,severity:'info'};
    expect(await verify(signal)).toBeNull();
    vi.mocked(fetch).mockImplementation(async()=>accepted());
    await drain();
    const original = events();
    expect(await verify(sent(0))).toEqual({envelope:signal,objectId:made.id});
    expect(await verify(sent(1))).toEqual({envelope:sent(1),objectId:original[1].feedback_id});
    for (const fields of [{eventId:randomUUID()},{eventType:'task.updated'},{eventType:'feedback.created'},
        {project:'everbond'},{severity:'critical'},{occurredAt:'2025-01-01T00:00:00.000Z'},
        {name:'private'},{objectId:made.id},{version:2},{eventId:"' OR true --"}]) {
        expect(await verify({...signal,...fields})).toBeNull();
    }
    for (const raw of ['not json','{}','x'.repeat(4000),JSON.stringify(signal).replace('{','{"version":2,')]) {
        expect(await verifySignal(sqlite.name,raw)).toBeNull();
    }
    expect(events()).toEqual(original);
    await patch(made.id,'completion',{isCleared:true}).expect(200);
    expect(await verify(sent(0))).toBeNull();
    vi.stubEnv('SYNCA_PAIMON_ENABLED','false');
    expect(await verify(sent(1))).toBeNull();
    expect(await verifySignal('relative-file',JSON.stringify(signal))).toBeNull();
});
it('resolves one accepted UUID on a read-only host with no mail settings, dropping stale edits and identities', async () => {
    enable();
    const { verifyEventId } = await import('../src/paimonSource.js');
    const read = (id: unknown) => verifyEventId(sqlite.name, String(id));
    const made = (await create('private text')).body;
    await post('/feedback',outsider).send({content:'private feedback',email:'secret@example.com'}).expect(201);
    const [first,feedback] = events();
    expect(await read(first.event_id)).toBeNull();
    vi.mocked(fetch).mockImplementation(async()=>accepted());
    await drain();
    const original = events();
    vi.unstubAllEnvs();
    for (const [index,sourceType] of ['task','feedback'].entries()) {
        const row = original[index];
        const revision = index ? (sqlite.prepare('SELECT updated_at FROM feedbacks').pluck().get()) : made.updatedAt;
        expect(await read(row.event_id+'\n')).toEqual({
            envelope: sent(index), sourceId: index ? feedback.feedback_id : made.id, sourceType,
            revision, currentRevision: revision, committedAt: row.occurred_at,
            state:'accepted', acceptedAt:new Date(Number(row.finished_at)).toISOString(),
        });
    }
    for (const bad of [randomUUID(), String(first.event_id).toUpperCase(), ' '+first.event_id,
        first.event_id+'\n'+feedback.event_id, first.event_id+' extra', JSON.stringify(sent(0)), '', 'x'.repeat(10000)]) {
        expect(await read(bad)).toBeNull();
    }
    expect(await verifyEventId('missing.sqlite',String(first.event_id))).toBeNull();
    expect(events()).toEqual(original);
    enable();
    const dated = (await patch(made.id,'deadline',{deadline:'2030-07-10',expectedUpdatedAt:made.updatedAt}).expect(200)).body;
    expect(await read(first.event_id)).toMatchObject({revision:made.updatedAt,currentRevision:dated.updatedAt});
    const edit = (await patch(made.id,'text',{textContent:'second',expectedUpdatedAt:dated.updatedAt}).expect(200)).body;
    await patch(made.id,'text',{textContent:'stale',expectedUpdatedAt:dated.updatedAt}).expect(409);
    expect(await read(first.event_id)).toBeNull();
    await drain();
    const latest = events()[2].event_id;
    expect(await read(latest)).toMatchObject({revision:edit.updatedAt,currentRevision:edit.updatedAt,sourceId:made.id});
    sqlite.prepare('UPDATE messages SET user_id=? WHERE id=?').run(other,made.id);
    expect(await read(latest)).toBeNull();
    sqlite.prepare('DELETE FROM feedbacks').run();
    expect(await read(feedback.event_id)).toBeNull();
});

it('cancels a superseded notification before sending the latest human edit', async () => {
    enable();
    const made = (await create('private text')).body;
    await patch(made.id,'text',{textContent:'second',expectedUpdatedAt:made.updatedAt}).expect(200);
    vi.mocked(fetch).mockImplementation(async()=>accepted());
    await drain();
    expect(events().map(row=>row.state)).toEqual(['cancelled','accepted']);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sent().eventType).toBe('task.updated');
});

it('will not resolve or send a nonexistent, foreign, hidden, or expired object after intake',async()=>{
    enable();
    const made = (await create('owner')).body;
    const hidden = (await create('hidden')).body;
    sqlite.prepare('UPDATE messages SET user_id=? WHERE id=?').run(other,made.id);
    sqlite.prepare('UPDATE messages SET scratchpad_asset=1 WHERE id=?').run(hidden.id);
    const id=randomUUID();
    await post('/messages/image').set('X-Upload-ID',id).set('X-Upload-Size',String(png.length)).attach('image',png,'shot.png').expect(201);
    sqlite.prepare("UPDATE messages SET attachment_expires_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(id);
    await drain();
    expect(events().map(e=>e.state)).toEqual(['cancelled','cancelled','cancelled']);
    expect(fetch).not.toHaveBeenCalled();
});

it('the mail boundary refuses disabled, unconfigured and cross-project signals on its own', async () => {
    const { sendPaimonSignal } = await import('../src/emailDelivery.js');
    const signal = { version: 1, project: 'synca', eventId: randomUUID(), eventType: 'task.created',
        occurredAt: new Date().toISOString(), severity: 'info' } as const;
    enable();
    vi.mocked(fetch).mockImplementation(async () => accepted());
    await expect(sendPaimonSignal({ ...signal, project: 'everbond' })).rejects.toThrow('email_delivery_failed');
    await expect(sendPaimonSignal({ ...signal, eventType: 'ops.alert' })).rejects.toThrow('email_delivery_failed');
    await expect(sendPaimonSignal({ ...signal, severity: 'critical' })).rejects.toThrow('email_delivery_failed');
    vi.stubEnv('SYNCA_PAIMON_ENABLED', 'false');
    await expect(sendPaimonSignal(signal)).rejects.toThrow('email_delivery_failed');
    vi.stubEnv('SYNCA_PAIMON_ENABLED', 'true');
    vi.stubEnv('SYNCA_PAIMON_TO', '');
    await expect(sendPaimonSignal(signal)).rejects.toThrow('email_delivery_failed');
    expect(fetch).not.toHaveBeenCalled();
    enable();
    await sendPaimonSignal(signal);
    expect(sent()).toEqual(signal);
});

it.each([undefined, 'false', '1'])('pauses task intake and retries but delivers feedback with task flag %s', async flag => {
    enable();
    await create('queued');
    const prior = (await create('prior')).body;
    await patch(prior.id,'text',{textContent:'edited',expectedUpdatedAt:prior.updatedAt}).expect(200);
    sqlite.prepare("UPDATE paimon_outbox SET state='sending', attempts=1, due_at=? WHERE event_type='task.updated'").run(Date.now()+60000);
    vi.stubEnv('SYNCA_PAIMON_TASKS_ENABLED',flag);
    const current = (await create('new')).body;
    await patch(current.id,'text',{textContent:'changed',expectedUpdatedAt:current.updatedAt}).expect(200);
    expect(events()).toHaveLength(3);
    await post('/feedback',outsider).send({content:'feedback',email:'feedback@example.com'}).expect(201);
    vi.mocked(fetch).mockImplementation(async()=>accepted());
    await drain();
    expect(events().map(row=>row.state)).toEqual(['cancelled','cancelled','cancelled','accepted']);
    expect(sent().eventType).toBe('feedback.created');
    vi.stubEnv('SYNCA_PAIMON_TASKS_ENABLED','true');
    await drain();
    expect(fetch).toHaveBeenCalledTimes(1);
});

it('blocks task delivery at the transport even if the task was already claimed', async () => {
    enable();
    vi.stubEnv('SYNCA_PAIMON_TASKS_ENABLED','false');
    const { sendPaimonSignal } = await import('../src/emailDelivery.js');
    for (const eventType of ['task.created','task.updated'] as const) {
        await expect(sendPaimonSignal({
            version:1, eventId:randomUUID(), project:'synca', eventType,
            occurredAt:new Date().toISOString(), severity:'info',
        })).rejects.toThrow('email_delivery_failed');
    }
    expect(fetch).not.toHaveBeenCalled();
});
