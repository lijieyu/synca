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
import { storageUsage, storagePolicy } from '../src/storage.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==','base64');
let userId:string,auth:string;
beforeAll(runMigrations);
beforeEach(async()=>{await resetDb();userId=randomUUID();const token=randomUUID(),now=new Date().toISOString();await db.insertInto('users').values({id:userId,apple_user_id:userId,nickname:'edit',created_at:now,updated_at:now}).execute();await createSession(token,userId);auth='Bearer '+token;});
afterEach(async()=>{const rows=await db.selectFrom('messages').select('image_path').where('user_id','=',userId).execute();await Promise.all(rows.flatMap(r=>r.image_path?[fs.rm(path.resolve('uploads',r.image_path),{force:true})]:[]));});
async function original(collected=false){return (await request(app).post('/messages').set('Authorization',auth).send({textContent:'original',isCollected:collected}).expect(201)).body;}
function edit(m:any,caption:string,order:string[],mutationId=randomUUID(),bytes=0){return request(app).post('/messages/'+m.id+'/composition').set('Authorization',auth).set('X-Synca-Features','collections').set('X-Upload-ID',mutationId).set('X-Upload-Size',String(bytes)).field('textContent',caption).field('expectedUpdatedAt',m.updatedAt).field('imageOrder',JSON.stringify(order));}
it('atomically adds, reorders, removes all media preserving identity and collection without spending daily quota',async()=>{
 const m=await original(true);const first=await edit(m,'caption',['new:0','new:1'],undefined,png.length*2).attach('images',png,'a.png').attach('images',png,'b.png');
 expect(first.status).toBe(200);expect(first.body.id).toBe(m.id);expect(first.body.categoryId).toBe(m.categoryId);expect(first.body.collectedAt).toBe(m.collectedAt);
 const ids=first.body.composedImageIds;expect(ids).toHaveLength(2);
 expect((await db.selectFrom('messages').select('attachment_expires_at').where('id','in',ids).execute()).every(r=>r.attachment_expires_at===null)).toBe(true);
 const reordered=await edit(first.body,'caption',[ids[1],ids[0]]).expect(200);expect(reordered.body.composedImageIds).toEqual([ids[1],ids[0]]);
 const plain=await edit(reordered.body,'just text',[]).expect(200);expect(plain.body.textContent).toBe('just text');expect(plain.body.composedImageIds).toBeUndefined();
 expect(await db.selectFrom('message_usage_events').selectAll().execute()).toHaveLength(1);
});
it('retries an upload without new assets or timestamp changes and fences stale drafts',async()=>{
 const m=await original();const key=randomUUID();const send=()=>edit(m,'edited',['new:0'],key,png.length).attach('images',png,'a.png');
 const first=await send().expect(200),retry=await send().expect(200);expect(retry.body).toEqual(first.body);expect(await storageUsage(userId)).toBe(png.length);
 await edit(m,'stale',[]).expect(409);expect((await sql`SELECT * FROM upload_reservations`.execute(db)).rows).toHaveLength(0);
});
it('rolls back invalid uploads and rejects foreign or expired assets without changing original',async()=>{
 const m=await original();const before=await fs.readdir('uploads');
 await edit(m,'invalid',['new:0'],undefined,png.length).attach('images',Buffer.alloc(png.length),'a.png').expect(400);
 await edit(m,'foreign',[randomUUID()]).expect(422);
 expect((await fs.readdir('uploads')).sort()).toEqual(before.sort());
 const added=await edit(m,'valid',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 await db.updateTable('messages').set({attachment_expires_at:'2000-01-01T00:00:00.000Z'}).where('id','=',added.body.composedImageIds[0]).execute();
 await edit(added.body,'expired',added.body.composedImageIds).expect(422);
 expect((await db.selectFrom('messages').select('text_content').where('id','=',m.id).executeTakeFirstOrThrow()).text_content).toBe(added.body.textContent);
});
it('edits at the daily quota but enforces image count, aggregate bytes, storage and collection gating',async()=>{
 const m=await original();for(let i=0;i<19;i++)await request(app).post('/messages').set('Authorization',auth).send({textContent:'quota'}).expect(201);
 const added=await edit(m,'at quota',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 await edit(added.body,'too many',Array.from({length:13},()=>added.body.composedImageIds[0])).expect(400);
 await edit(added.body,'overflow',['new:0'],undefined,1).attach('images',png,'a.png').expect(413);
 await db.updateTable('messages').set({file_size:storagePolicy(false).limitBytes}).where('id','=',added.body.composedImageIds[0]).execute();
 await edit(added.body,'no space',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(413);
});
it('does not delete a newer edit from an emptied stale draft; confirmed deletion is retryable',async()=>{
 const m=await original();const edited=await edit(m,'newer',[]).expect(200);
 await request(app).delete('/messages/'+m.id).set('Authorization',auth).send({expectedUpdatedAt:m.updatedAt}).expect(409);
 await request(app).delete('/messages/'+m.id).set('Authorization',auth).send({expectedUpdatedAt:edited.body.updatedAt}).expect(200);
 await request(app).delete('/messages/'+m.id).set('Authorization',auth).send({expectedUpdatedAt:edited.body.updatedAt}).expect(200);
});
it('rejects real foreign assets and old clients editing collections',async()=>{
 const m=await original(true);await edit(m,'legacy',[]).unset('X-Synca-Features').expect(404);
 const first=await edit(m,'with image',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 const other=randomUUID(),token=randomUUID(),now=new Date().toISOString();await db.insertInto('users').values({id:other,apple_user_id:other,nickname:'other',created_at:now,updated_at:now}).execute();await createSession(token,other);
 const theirs=(await request(app).post('/messages').set('Authorization','Bearer '+token).send({textContent:'other record'}).expect(201)).body;
 await edit(theirs,'foreign',[first.body.composedImageIds[0]]).set('Authorization','Bearer '+token).expect(422);
});
it('removing an image keeps another document reference and never resets surviving image expiry',async()=>{
 const m=await original();const added=await edit(m,'images',['new:0','new:1'],undefined,png.length*2).attach('images',png,'a.png').attach('images',png,'b.png').expect(200);
 const ids=added.body.composedImageIds;
 await request(app).put('/scratchpad').set('Authorization',auth).send({content:`![](synca-image:${ids[0]})`,expectedRevision:0,mutationId:randomUUID()}).expect(200);
 const before=await db.selectFrom('messages').selectAll().where('id','=',ids[1]).executeTakeFirstOrThrow();
 await edit(added.body,'remaining',[ids[1]]).expect(200);
 const shared=await db.selectFrom('messages').selectAll().where('id','=',ids[0]).executeTakeFirstOrThrow();
 expect(shared.is_deleted).toBe(0);expect(shared.attachment_expires_at).toBeNull();await fs.stat(path.resolve('uploads',shared.image_path!));
 expect((await db.selectFrom('messages').selectAll().where('id','=',ids[1]).executeTakeFirstOrThrow()).attachment_expires_at).toBe(before.attachment_expires_at);
});
it('concurrent edits have one winner, and the losing upload leaves no extra assets',async()=>{
 const m=await original();const results=await Promise.all(['one','two'].map(caption=>edit(m,caption,['new:0'],undefined,png.length).attach('images',png,'a.png')));
 expect(results.map(r=>r.status).sort()).toEqual([200,409]);expect(await storageUsage(userId)).toBe(png.length);
 expect((await sql`SELECT * FROM upload_reservations`.execute(db)).rows).toHaveLength(0);
});
it('allows text-only and removal edits when an account is already over storage quota',async()=>{
 const m=await original();const added=await edit(m,'image',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 await db.updateTable('messages').set({file_size:storagePolicy(false).limitBytes+1}).where('id','=',added.body.composedImageIds[0]).execute();
 const caption=await edit(added.body,'new caption',added.body.composedImageIds).expect(200);
 await edit(caption.body,'removed image',[]).expect(200);
});
it('keeps a formerly composed note image undoable after its last note reference is autosaved away',async()=>{
 const m=await original();const added=await edit(m,'image',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 const id=added.body.composedImageIds[0],content=`![](synca-image:${id})`;
 const note=(text:string,revision:number)=>request(app).put('/scratchpad').set('Authorization',auth).send({content:text,expectedRevision:revision,mutationId:randomUUID()});
 await note(content,0).expect(200);await edit(added.body,'record without image',[]).expect(200);
 await note('',1).expect(200);
 const removed=await db.selectFrom('messages').selectAll().where('id','=',id).executeTakeFirstOrThrow();
 expect(removed.is_deleted).toBe(0);expect(removed.scratch_cleanup_after).not.toBeNull();expect(await storageUsage(userId)).toBe(png.length);
 const {cleanupExpiredAttachments}=await import('../src/storage.js');await cleanupExpiredAttachments();
 await note(content,2).expect(200);
 const restored=await db.selectFrom('messages').selectAll().where('id','=',id).executeTakeFirstOrThrow();
 expect(restored.attachment_purged).toBe(0);expect(restored.scratch_cleanup_after).toBeNull();expect(restored.user_id).toBe(userId);
 await fs.stat(path.resolve('uploads',restored.image_path!));
});
it('releases an abandoned formerly composed note image after the established note grace period',async()=>{
 const m=await original();const added=await edit(m,'image',['new:0'],undefined,png.length).attach('images',png,'a.png').expect(200);
 const id=added.body.composedImageIds[0];
 await request(app).put('/scratchpad').set('Authorization',auth).send({content:`![](synca-image:${id})`,expectedRevision:0,mutationId:randomUUID()}).expect(200);
 await edit(added.body,'text',[]).expect(200);
 await request(app).put('/scratchpad').set('Authorization',auth).send({content:'',expectedRevision:1,mutationId:randomUUID()}).expect(200);
 const {cleanupExpiredAttachments}=await import('../src/storage.js');
 await cleanupExpiredAttachments(new Date(Date.now()+29*86400000));expect(await storageUsage(userId)).toBe(png.length);
 await cleanupExpiredAttachments(new Date(Date.now()+31*86400000));expect(await storageUsage(userId)).toBe(0);
 await request(app).put('/scratchpad').set('Authorization',auth).send({content:`![](synca-image:${id})`,expectedRevision:2,mutationId:randomUUID()}).expect(422);
});
it('does not revive expired or already purged composed assets when a note drops them',async()=>{
 const m=await original();const added=await edit(m,'images',['new:0','new:1'],undefined,png.length*2).attach('images',png,'a.png').attach('images',png,'b.png').expect(200);
 const ids=added.body.composedImageIds,content=ids.map((id:string)=>`![](synca-image:${id})`).join(' ');
 await request(app).put('/scratchpad').set('Authorization',auth).send({content,expectedRevision:0,mutationId:randomUUID()}).expect(200);
 await edit(added.body,'text',[]).expect(200);
 await db.updateTable('messages').set({attachment_expires_at:'2000-01-01T00:00:00.000Z'}).where('id','=',ids[0]).execute();
 await db.updateTable('messages').set({attachment_purged:1}).where('id','=',ids[1]).execute();
 await request(app).put('/scratchpad').set('Authorization',auth).send({content:'',expectedRevision:1,mutationId:randomUUID()}).expect(200);
 const rows=await db.selectFrom('messages').selectAll().where('id','in',ids).execute();
 expect(rows.every(row=>row.is_deleted===1&&row.composition_parent_id===m.id)).toBe(true);
 await request(app).put('/scratchpad').set('Authorization',auth).send({content,expectedRevision:2,mutationId:randomUUID()}).expect(422);
});

it('sets, preserves, reschedules and explicitly clears a deadline in one edit', async () => {
    const m = await original();
    const due = '2027-03-09T14:30';
    const scheduled = await edit(m,'original',[]).field('deadline',due).expect(200);
    expect(scheduled.body.deadline).toBe(due);
    expect(scheduled.body.updatedAt).not.toBe(m.updatedAt);
    await edit(m,'original',[]).field('deadline',due).expect(200);
    await edit(m,'stale',[]).field('deadline','').expect(409);
    const legacy = await edit(scheduled.body,'legacy edit',[]).expect(200);
    expect(legacy.body.deadline).toBe(due);
    const mixed = await edit(legacy.body,'new caption',['new:0'],undefined,png.length)
        .field('deadline','2027-03-10').attach('images',png,'image.png').expect(200);
    expect(mixed.body.deadline).toBe('2027-03-10');
    const cleared = await edit(mixed.body,'new caption',mixed.body.composedImageIds).field('deadline','').expect(200);
    expect(cleared.body.deadline ?? null).toBeNull();
    expect(cleared.body.composedImageIds).toEqual(mixed.body.composedImageIds);
    expect(cleared.body.textContent).toBe(mixed.body.textContent);
});

it('rejects invalid dates and edits to deadlines on collected and completed records', async () => {
    const m = await original();
    await edit(m,'bad',[]).field('deadline','2027-02-30').expect(400);
    const collected = await original(true);
    await edit(collected,'bad',[]).field('deadline','2027-02-23').expect(409);
    const completed = await request(app).patch('/messages/'+m.id+'/completion')
        .set('Authorization',auth).send({isCleared:true}).expect(200);
    await edit(completed.body,'bad',[]).field('deadline','2027-02-23').expect(409);
    const row = await db.selectFrom('messages').select(['text_content','deadline']).where('id','=',m.id).executeTakeFirst();
    expect(row).toEqual({text_content:'original', deadline:null});
});
