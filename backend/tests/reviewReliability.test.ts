import { createHash, randomUUID } from 'node:crypto';
import { FREE_DAILY_MESSAGE_LIMIT } from '../src/usagePolicy.js';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { runMigrations } from '../src/migrate.js';
import { sqlite } from '../src/db.js';
import { createSession, createUser, listMessageCategories, listMessages, resetDb } from '../src/store.js';
import app from '../src/app.js';
import { syncState } from '../src/syncEvents.js';

let userId: string, token: string;
beforeAll(async () => { await runMigrations(); });
beforeEach(async () => {
    await resetDb();
    userId = randomUUID(); token = randomUUID();
    await createUser({id:userId,appleUserId:null,nickname:'Demo',now:new Date().toISOString()});
    await createSession(token,userId);
});
const auth = (req:request.Test, credential=token) => req.set('Authorization','Bearer '+credential).set('X-Synca-Features','collections');

it('creates one default for new accounts and repairs missing categories concurrently',async()=>{
    const defaults=()=>sqlite.prepare('SELECT id FROM message_categories WHERE user_id=? AND is_default=1').all(userId);
    const initial=defaults();
    sqlite.prepare('DELETE FROM message_categories WHERE user_id=?').run(userId);
    const results=await Promise.all([listMessages({userId}),listMessageCategories(userId),syncState(userId),listMessageCategories(userId)]);
    expect(defaults()).toHaveLength(1);
    expect(results[1]).toEqual(results[3]);
    expect(initial).toHaveLength(1);
});

it.each([
    ['session','sessions','/messages'],
    ['list','messages','/messages'],
    ['categories','message_categories','/message-categories'],
    ['delete','messages','/messages/'+randomUUID()],
    ['admin','users','/api/admin/users'],
])('forwards a single %s read failure and recovers without hanging', async (kind,table,url)=>{
    const prepare=sqlite.prepare;
    let injected=false;
    const spy=vi.spyOn(sqlite,'prepare').mockImplementation(function(sql:string) {
        if(!injected&&new RegExp('from ["`]?'+table+'\\b','i').test(sql)){
            injected=true;throw Object.assign(Error('private-test-context'),{code:'SQLITE_BUSY'});
        }
        return prepare.call(sqlite,sql);
    });
    try {
        const res=await auth(kind==='delete'?request(app).delete(url):request(app).get(url)).timeout(1300);
        expect(injected).toBe(true);
        expect(res.status).toBe(500);
        expect(res.body).toEqual({error:'internal_error',requestId:res.headers['x-request-id']});
        expect(res.text).not.toContain('private-test-context');
    } finally { spy.mockRestore(); }
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await auth(request(app).get('/messages'))).status).toBe(200);
});

it('guards a deletion using the version before a second device moved the item',async()=>{
    const item=(await auth(request(app).post('/messages')).send({textContent:'before'})).body;
    const path='/messages/'+item.id;
    const second=randomUUID();await createSession(second,userId);
    const updated=await auth(request(app).patch(path+'/collect'),second).send({expectedUpdatedAt:item.updatedAt});
    expect(updated.status).toBe(200);
    expect((await auth(request(app).delete(path)).send({expectedUpdatedAt:item.updatedAt})).status).toBe(409);
    expect(await listMessages({userId})).toMatchObject([{textContent:'before',collectedAt:updated.body.collectedAt}]);
    expect((await auth(request(app).delete(path)).send({expectedUpdatedAt:updated.body.updatedAt})).status).toBe(200);
});

import { getSession, listActiveDevicePushTokens } from '../src/store.js';

const logoutKey = (value: string) => createHash('sha256').update('synca-logout-v1:' + value).digest('hex');
const register = (credential:string,device:string) => auth(request(app).post('/me/push-token'),credential)
    .send({token:device,platform:'ios'}).expect(200);

it('revokes just the calling session, including its push route, and tolerates lost acknowledgements', async () => {
    const other = randomUUID();
    await createSession(other,userId);
    await register(token,'a'.repeat(64));
    await register(other,'b'.repeat(64));
    const key = logoutKey(token);
    await auth(request(app).get('/messages'),key).expect(401);
    await request(app).post('/me/logout').set('Authorization','Logout nonsense').expect(401);
    await request(app).post('/me/logout').set('Authorization','Logout '+logoutKey(randomUUID())).expect(204);
    expect(await getSession(token)).toBe(userId);
    for (let attempt = 0; attempt < 2; attempt++)
        await request(app).post('/me/logout').set('Authorization','Logout '+key).expect(204);
    await auth(request(app).get('/messages')).expect(401);
    await auth(request(app).get('/messages'),other).expect(200);
    expect((await listActiveDevicePushTokens(userId)).map(t=>t.token)).toEqual(['b'.repeat(64)]);
    await auth(request(app).post('/me/logout'),other).expect(204);
    expect(await listActiveDevicePushTokens(userId)).toHaveLength(0);
});
it('an offline logout cannot unlink a push token already registered to a different account',async()=>{
    const next=randomUUID(), nextUser=randomUUID();
    await createUser({id:nextUser,appleUserId:null,nickname:'Next',now:new Date().toISOString()});
    await createSession(next,nextUser);
    await register(token,'a'.repeat(64));
    await register(next,'a'.repeat(64));
    await request(app).post('/me/logout').set('Authorization','Logout '+logoutKey(token)).expect(204);
    expect(await listActiveDevicePushTokens(userId)).toHaveLength(0);
    expect(await listActiveDevicePushTokens(nextUser)).toHaveLength(1);
});
it('honors active legacy sessions, rejects expired sessions and filters expired push routes',async()=>{
    const old = randomUUID();
    sqlite.prepare("INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)").run(old,userId,new Date().toISOString());
    await runMigrations();
    await auth(request(app).get('/messages'),old).expect(200);
    await request(app).post('/me/logout').set('Authorization','Logout '+logoutKey(old)).expect(204);
    expect(await getSession(old)).toBeUndefined();
    await register(token,'b'.repeat(64));
    sqlite.prepare("UPDATE sessions SET created_at=? WHERE token=?").run(new Date(Date.now()-366*86400000).toISOString(),token);
    expect(await getSession(token)).toBeUndefined();
    expect(await listActiveDevicePushTokens(userId)).toHaveLength(0);
    await auth(request(app).get('/messages')).expect(401);
});

it('deduplicates parallel retries atomically, rejects mismatched payloads and admits an intentional repeat',async()=>{
    const payload={textContent:'collect notes',mutationId:randomUUID()};
    const post=(value:unknown,credential=token)=>auth(request(app).post('/messages'),credential).send(value as object);
    const responses=await Promise.all(Array.from({length:8},()=>post(payload).expect(201)));
    const id=responses[0].body.id;
    expect(new Set(responses.map(response=>response.body.id))).toEqual(new Set([id]));
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM message_usage_events WHERE user_id=?').get(userId)).toEqual({n:1});
    await post({...payload, textContent:'changed'}).expect(409);
    await post({...payload, isCollected:true}).expect(409);
    await post({...payload, deadline:'2027-02-01'}).expect(409);
    await post({...payload, mutationId:'invalid'}).expect(400);
    const edited=await auth(request(app).patch('/messages/'+id+'/text')).send({expectedUpdatedAt:responses[0].body.updatedAt,textContent:'later'}).expect(200);
    const retry=await post(payload).expect(201);
    expect(retry.body).toMatchObject({id,textContent:'later'});
    await auth(request(app).delete('/messages/'+id)).send({expectedUpdatedAt:edited.body.updatedAt}).expect(200);
    expect((await post(payload).expect(201)).body).toMatchObject({id,isDeleted:true});
    expect((await post({...payload,mutationId:randomUUID()}).expect(201)).body.id).not.toBe(id);
    const other=randomUUID(), otherToken=randomUUID();
    await createUser({id:other,appleUserId:null,nickname:'Second',now:new Date().toISOString()});
    await createSession(otherToken,other);
    expect((await post(payload,otherToken).expect(201)).body.id).not.toBe(id);
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM message_usage_events WHERE user_id=?').get(userId)).toEqual({n:2});
});
it('acknowledges a retry even when the original send consumed the last free slot',async()=>{
    const post=(id:string)=>auth(request(app).post('/messages')).send({textContent:'same',mutationId:id});
    for(let i=1;i<FREE_DAILY_MESSAGE_LIMIT;i++) await post(randomUUID()).expect(201);
    const lastId=randomUUID(), last=await post(lastId).expect(201);
    expect((await post(randomUUID()).expect(403)).body.error).toBe('daily_limit_reached');
    expect((await post(lastId).expect(201)).body.id).toEqual(last.body.id);
});

it('pages a consistent, scoped feed with tied timestamps and catches edits, collections and tombstones after page one', async () => {
    const stamp='2026-02-01T00:00:00.000Z';
    const later='2026-02-01T00:00:00.001Z';
    const other=randomUUID();
    await createUser({id:other,appleUserId:null,nickname:'Other',now:stamp});
    const insert=sqlite.prepare("INSERT INTO messages(id,user_id,type,text_content,created_at,updated_at,is_deleted,scratchpad_asset) VALUES(?,?,'text',?,?,?,?,?)");
    for(let i=0;i<9;i++) insert.run('page-'+i,userId,'row',stamp,stamp,i===4?1:0,i===5?1:0);
    insert.run('page-11',other,'private',stamp,stamp,0,0);
    const page=async(cursor?:string)=>auth(request(app).get('/messages').query({pageSize:2,cursor})).expect(200);
    const first=(await page()).body;
    expect(first.messages.map((m:any)=>m.id)).toEqual(['page-0','page-1']);
    expect(first.checkpoint).toBe(stamp);
    expect(first.nextCursor).toBeTruthy();
    sqlite.prepare("UPDATE messages SET text_content='new', updated_at=? WHERE id='page-0'").run(later);
    sqlite.prepare("UPDATE messages SET is_deleted=1, updated_at=? WHERE id='page-1'").run(later);
    sqlite.prepare("UPDATE messages SET collected_at=?, updated_at=? WHERE id='page-2'").run(later,later);
    insert.run('page-00',userId,'new task',stamp,later,0,0);
    const rows=new Map(first.messages.map((m:any)=>[m.id,m]));
    let cursor=first.nextCursor, count=0;
    while(cursor){
        expect(++count).toBeLessThan(6);
        const next=(await page(cursor)).body;
        expect(next.checkpoint).toBe(stamp);
        expect(next.messages.length).toBeLessThanOrEqual(2);
        for(const m of next.messages){expect(rows.has(m.id)).toBe(false);rows.set(m.id,m);}
        cursor=next.nextCursor;
    }
    const changes=await auth(request(app).get('/messages').query({since:first.checkpoint})).expect(200);
    for(const m of changes.body.messages) m.isDeleted?rows.delete(m.id):rows.set(m.id,m);
    const complete=(await auth(request(app).get('/messages'))).body.messages;
    expect(rows).toEqual(new Map(complete.map((m:any)=>[m.id,m])));
    expect(rows.size).toBe(7);
    expect(rows.has('page-11')).toBe(false);
    expect((await auth(request(app).get('/messages?limit=2'))).body.messages).toHaveLength(2);
    expect((await request(app).get('/messages').set('Authorization','Bearer '+token)).body.messages.some((m:any)=>m.collectedAt)).toBe(false);
});

it('rejects invalid paging inputs instead of silently returning a partial sync',async()=>{
    for(const query of ['pageSize=0','pageSize=501','cursor=bad','pageSize=2&cursor=bad','pageSize=1&limit=1','since=x&pageSize=1','since[]=hi']){
        await auth(request(app).get('/messages?'+query)).expect(400);
    }
});

it('sync summary ignores hidden child records and advances on removal even when the badge stays at zero',async()=>{
    const stamp='2026-02-01T00:00:00.000Z';
    const later='2026-02-01T00:00:00.001Z';
    const insert=sqlite.prepare("INSERT INTO messages(id,user_id,type,created_at,updated_at,is_cleared,scratchpad_asset) VALUES(?,?,'text',?,?,1,?)");
    insert.run('visible',userId,stamp,stamp,0);
    const before=await syncState(userId);
    insert.run('hidden',userId,later,later,1);
    expect((await syncState(userId)).messages).toBe(before.messages);
    sqlite.prepare("UPDATE messages SET is_deleted=1, updated_at=? WHERE id='visible'").run(later);
    const after=await syncState(userId);
    expect(after.count).toBe(0);
    expect(after.latestMessage).toBe(later);
    expect(after.messages).not.toBe(before.messages);
});

it('never acknowledges an unprocessed logout from a draining previous release', async () => {
    const old = randomUUID();
    sqlite.prepare('INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)').run(old,userId,new Date().toISOString());
    const logout = () => request(app).post('/me/logout').set('Authorization','Logout '+logoutKey(old));
    await logout().expect(503);
    const { backfillSessionReferences } = await import('../src/sessions.js');
    expect(await backfillSessionReferences()).toBe(false);
    await logout().expect(204);
    expect(await getSession(old)).toBeUndefined();
    expect(await getSession(token)).toBe(userId);
    await logout().expect(204);
});

it('batches the old session migration and does not strand push bindings during expiry', async () => {
    const { backfillSessionReferences, pruneExpiredSessions } = await import('../src/sessions.js');
    const expired = new Date(Date.now()-366*86400000).toISOString();
    const add = sqlite.prepare('INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)');
    for (let i=0; i<257; i++) add.run(randomUUID(),userId,expired);
    expect(await backfillSessionReferences()).toBe(true);
    expect(sqlite.prepare("SELECT count(*) FROM sessions WHERE revocation_hash IS NULL").pluck().get()).toBe(129);
    expect(await backfillSessionReferences()).toBe(true);
    expect(await backfillSessionReferences()).toBe(false);
    await pruneExpiredSessions();
    expect(sqlite.prepare('SELECT count(*) FROM sessions').pluck().get()).toBe(2);
    await pruneExpiredSessions();
    expect(await getSession(token)).toBe(userId);
    expect(sqlite.prepare('SELECT count(*) FROM sessions').pluck().get()).toBe(1);
});

it('batches continuations, bounds work, and respects the snapshot across ties and deletions', async () => {
    const stamp = '2026-02-01T00:00:00.000Z';
    const insert = sqlite.prepare("INSERT INTO messages(id,user_id,type,text_content,created_at,updated_at) VALUES(?,?,'text',?,?,?)");
    const ids = Array.from({length: 25}, (_, i) => 'row-' + String(i).padStart(2, '0'));
    const text = '引号",] \\ 🐈';
    for (const id of ids) insert.run(id, userId, text, stamp, stamp);
    const page = async (cursor?: string) => (await auth(request(app).get('/messages')
        .query({pageSize: 1, cursor, batch: cursor ? '1' : undefined})).expect(200)).body;
    const first = await page();
    expect(first.messages).toHaveLength(1);
    const removed = ids.splice(3, 1)[0];
    sqlite.prepare("UPDATE messages SET is_deleted=1,updated_at='2026-02-01T00:00:01.000Z' WHERE id=?").run(removed);
    const second = await page(first.nextCursor);
    expect(second.messages).toHaveLength(20);
    const last = await page(second.nextCursor);
    expect(last.nextCursor).toBeUndefined();
    expect(last.checkpoint).toBe(stamp);
    const all = [...first.messages, ...second.messages, ...last.messages];
    expect(all.map(row => row.id)).toEqual(ids);
    expect(new Set(all.map(row => row.textContent))).toEqual(new Set([text]));
    const other = randomUUID(), key = randomUUID();
    await createUser({id:other, appleUserId:null, nickname:'Test', now:stamp});
    await createSession(key,other);
    const foreign = await auth(request(app).get('/messages').query({pageSize:1, cursor:first.nextCursor, batch:1}), key).expect(200);
    expect(foreign.body.messages).toEqual([]);
    await auth(request(app).get('/messages?pageSize=1&batch=2')).expect(400);
    await auth(request(app).get('/messages?batch=1')).expect(400);
});

it('completes an unchanged snapshot in one request and flags edits during the stream for reconciliation', async () => {
    const initial = '2026-02-01T00:00:00.000Z';
    const changed = '2026-02-01T00:00:00.001Z';
    const insert = sqlite.prepare("INSERT INTO messages(id,user_id,type,text_content,created_at,updated_at) VALUES(?,?,'text','test',?,?)");
    for (let i=0; i<4; ++i) insert.run('item-'+i,userId,initial,initial);
    const load = () => auth(request(app).get('/messages?pageSize=1&batch=1')).expect(200);
    const statements = vi.spyOn(sqlite, 'prepare');
    try {
        const stable = await load();
        expect(stable.body.messages).toHaveLength(4);
        expect(stable.body.nextCursor).toBeUndefined();
        expect(stable.body.needsDelta).toBeUndefined();
        const categoryChecks = statements.mock.calls.filter(([query]) =>
            query.includes('from "message_categories"') && query.includes('is_default'));
        expect(categoryChecks).toHaveLength(1);
    } finally { statements.mockRestore(); }
    const update = sqlite.prepare("UPDATE messages SET text_content=NULL,is_deleted=1,updated_at=? WHERE id='item-0'");
    const prepare = sqlite.prepare;
    let edited = false;
    const spy = vi.spyOn(sqlite,'prepare').mockImplementation(function(query:string) {
        if (!edited && query.includes('(messages.created_at, messages.id) >')) {
            edited = true;
            update.run(changed);
        }
        return prepare.call(sqlite, query);
    } as typeof sqlite.prepare);
    try {
        const result = await load();
        expect(edited).toEqual(true);
        expect(result.body.needsDelta).toEqual(true);
        expect(result.body.checkpoint).toEqual(initial);
        const delta = await auth(request(app).get('/messages').query({since:result.body.checkpoint})).expect(200);
        expect(delta.body.messages).toMatchObject([{id:'item-0',isDeleted:true}]);
    } finally { spy.mockRestore(); }
});
