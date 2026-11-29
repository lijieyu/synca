import { randomUUID } from 'node:crypto';
import {sql, type Transaction} from 'kysely';
import type {Database} from './db_types.js';
import { db } from './db.js';
import { listMessages, purgeMessageMedia } from './store.js';
import { nextMessageTimestamp } from './messageRevision.js';
import { imageIDs, referencedImages, syncCompositionReferences, SCRATCH_IMAGE_CLEANUP_DELAY_MS } from './compositionReferences.js';
export { imageIDs } from './compositionReferences.js';
export const MAX_SCRATCHPAD_LENGTH = 250000;
const empty = { content: '', revision: 0, updatedAt: null as string | null };
export async function readScratchpad(userId: string, executor: typeof db | Transaction<Database> = db) {
    const row = await executor.selectFrom('scratchpads').selectAll().where('user_id', '=', userId).executeTakeFirst();
    return row ? { content: row.content, revision: row.revision, updatedAt: row.updated_at } : empty;
}
export async function writeScratchpad(userId: string, input: { content: string; expectedRevision: number; mutationId: string; preserveCurrent?: boolean }) {
    return db.transaction().execute(async trx => {
        const ids = imageIDs(input.content);
        if (ids.length) {
            const assets = await trx.selectFrom('messages').select('id').where('user_id', '=', userId)
                .where('scratchpad_asset', '=', 1).where('is_deleted', '=', 0).where('attachment_purged', '=', 0)
                .where(eb => eb.or([eb('attachment_expires_at','is',null),eb('attachment_expires_at','>',new Date().toISOString())]))
                .where('id', 'in', ids).execute();
            if (assets.length !== ids.length) {
                // This rejected save still proves the client has a draft using the surviving assets.
                // Renew those assets without changing the main note or discarding any local content.
                if (assets.length) await trx.updateTable('messages').set({scratch_cleanup_after:null,scratch_unreferenced_since:null})
                    .where('user_id','=',userId).where('id','in',assets.map(asset=>asset.id)).execute();
                return { status: 422, body: { error: 'scratchpad_image_missing' } };
            }
        }
        const row = await trx.selectFrom('scratchpads').selectAll().where('user_id', '=', userId).executeTakeFirst();
        const current = row ? {content: row.content, revision: row.revision, updatedAt: row.updated_at} : empty;
        if (row?.mutation_id === input.mutationId || current.content === input.content) return {status: 200, body: current};
        const now = new Date().toISOString();
        if (current.revision !== input.expectedRevision) {
            await trx.insertInto('scratchpad_conflicts').values({id: input.mutationId, user_id: userId,
                content: input.content, created_at: now}).onConflict(oc => oc.columns(['user_id','id']).doNothing()).execute();
            const saved = await trx.selectFrom('scratchpad_conflicts').select('content').where('user_id','=',userId).where('id','=',input.mutationId).executeTakeFirstOrThrow();
            await syncCompositionReferences(trx,userId,'copy',input.mutationId,saved.content);
            return {status: 409, body: {error: 'scratchpad_conflict', current, conflictId: input.mutationId}};
        }
        if (input.preserveCurrent && row) {
            const copyId = randomUUID();
            await trx.insertInto('scratchpad_conflicts').values({id:copyId,user_id:userId,content:row.content,created_at:now}).execute();
            await syncCompositionReferences(trx,userId,'copy',copyId,row.content);
        }
        return { status: 200, body: await saveScratchpad(trx, userId, input.content, current.revision + 1, input.mutationId, now) };
    });
}

export async function saveScratchpad(trx: Transaction<Database>, userId: string, content: string, revision: number, mutationId: string, now: string) {
    const row = { user_id: userId, content, revision, updated_at: now, mutation_id: mutationId };
    await trx.insertInto('scratchpads').values(row).onConflict(oc => oc.column('user_id').doUpdateSet(row)).execute();
    await syncCompositionReferences(trx, userId, 'scratchpad', userId, content);
    return { content, revision, updatedAt: now };
}
// Save a recovery copy without ever writing the main page, even if another device advances it.
export async function preserveScratchpadCopy(userId: string, input: {content: string; mutationId: string}) {
    return db.transaction().execute(async trx => {
        await trx.insertInto('scratchpad_conflicts').values({id:input.mutationId,user_id:userId,
            content:input.content,created_at:new Date().toISOString()})
            .onConflict(oc=>oc.columns(['user_id','id']).doNothing()).execute();
        const saved = await trx.selectFrom('scratchpad_conflicts').select('content').where('user_id','=',userId).where('id','=',input.mutationId).executeTakeFirstOrThrow();
        await syncCompositionReferences(trx,userId,'copy',input.mutationId,saved.content);
        const row = await trx.selectFrom('scratchpads').selectAll().where('user_id','=',userId).executeTakeFirst();
        return row ? {content:row.content,revision:row.revision,updatedAt:row.updated_at} : empty;
    });
}
export async function scratchpadImages(userId: string, baseUrl: string) {
    return listMessages({userId,baseUrl,scratchpadAssets:true});
}
const cleanupDelayMs=SCRATCH_IMAGE_CLEANUP_DELAY_MS;

function noteUploads(trx:Transaction<Database>,userId:string) {
    return trx.selectFrom('messages').where('user_id','=',userId).where('scratchpad_asset','=',1)
        .where('type','=','image').where('composition_parent_id','is',null).where('is_deleted','=',0).where('attachment_purged','=',0);
}

export function unusedScratchImages(userId:string) {
    return db.transaction().execute(async trx=>{
        const uploads=await noteUploads(trx,userId).select(['id','created_at as createdAt','scratch_cleanup_after as cleanupAfter','file_size as size'])
            .orderBy('created_at','desc').orderBy('id').execute();
        if(!uploads.length)return [];
        const refs=await referencedImages(trx,userId,uploads.map(row=>row.id));
        return uploads.filter(image=>!refs.has(image.id.toLowerCase()));
    });
}

export function setScratchCleanup(userId:string,id:string,scheduled:boolean) {
    return db.transaction().execute(async trx=>{
        const row=await noteUploads(trx,userId).select(['id','scratch_cleanup_after','scratch_unreferenced_since']).where('id','=',id).executeTakeFirst();
        if(!row)return {status:404,body:{error:'image_not_found'}};
        if(scheduled && (await referencedImages(trx,userId,[id])).has(id.toLowerCase()))return {status:409,body:{error:'scratchpad_image_in_use'}};
        const since=scheduled ? row.scratch_unreferenced_since??new Date().toISOString() : null;
        const cleanupAfter=since ? new Date(Date.parse(since)+cleanupDelayMs).toISOString() : null;
        await trx.updateTable('messages').set({scratch_cleanup_after:cleanupAfter,scratch_unreferenced_since:since}).where('user_id','=',userId).where('id','=',id).execute();
        return {status:200,body:{cleanupAfter}};
    });
}

/** Existing clients renew the window by opening an image or retrying its upload. */
export async function renewScratchImageUse(userId: string, id: string) {
    await db.updateTable('messages').set({scratch_cleanup_after:null,scratch_unreferenced_since:null})
        .where('user_id','=',userId).where('id','=',id).where('scratchpad_asset','=',1)
        .where('composition_parent_id','is',null).where('is_deleted','=',0).where('attachment_purged','=',0).execute();
}

/** Observe all standalone note uploads in bounded transactions. Creation age and old manual queues
 * are deliberately ignored until this policy has observed an unreferenced state itself. */
export async function releaseScheduledScratchImages(now:string) {
    let cursor='';
    while(true) {
        const last=await db.transaction().execute(async trx=>{
            const images=await trx.selectFrom('messages').select(['id','user_id','scratch_unreferenced_since','scratch_cleanup_after'])
                .where('scratchpad_asset','=',1).where('type','=','image').where('composition_parent_id','is',null)
                .where('is_deleted','=',0).where('attachment_purged','=',0).where('id','>',cursor)
                .orderBy('id').limit(200).execute();
            if(!images.length)return null;
            const reservations=(await sql<{id:string}>`SELECT id FROM upload_reservations
                WHERE id IN (SELECT value FROM json_each(${JSON.stringify(images.map(row=>row.id))}))
                AND expires_at > ${now}`.execute(trx)).rows;
            const pending=new Set(reservations.map(row=>row.id));
            for(const owner of new Set(images.map(row=>row.user_id))) {
                const owned=images.filter(row=>row.user_id===owner);
                const refs=await referencedImages(trx,owner,owned.map(row=>row.id));
                for(const row of owned) {
                    const protectedImage=refs.has(row.id.toLowerCase())||pending.has(row.id);
                    const since=protectedImage ? null : row.scratch_unreferenced_since??now;
                    const cleanupAfter=since ? new Date(Date.parse(since)+cleanupDelayMs).toISOString() : null;
                    const release=cleanupAfter!==null&&cleanupAfter<=now;
                    if(!release&&row.scratch_unreferenced_since===since&&row.scratch_cleanup_after===cleanupAfter)continue;
                    await trx.updateTable('messages').set({scratch_unreferenced_since:since,scratch_cleanup_after:release?null:cleanupAfter,
                        ...(release?{is_deleted:1,attachment_expires_at:now,updated_at:nextMessageTimestamp(now)}:{})})
                        .where('id','=',row.id).where('user_id','=',owner).execute();
                }
            }
            return images[images.length-1].id;
        });
        if(last===null)break;
        cursor=last;
    }
}

export async function deleteScratchpadImage(userId: string, id: string, uploadsDir: string, filesDir: string) {
    const result = await db.transaction().execute(async trx => {
        const row = await trx.selectFrom('messages').selectAll().where('user_id','=',userId).where('id','=',id)
            .where('scratchpad_asset','=',1).where('is_deleted','=',0).executeTakeFirst();
        if (!row) return {status: 404 as const};
        if ((await referencedImages(trx,userId,[id])).has(row.id.toLowerCase())) return {status:409 as const};
        await trx.updateTable('messages').set({is_deleted:1,scratch_cleanup_after:null,scratch_unreferenced_since:null,attachment_expires_at:new Date().toISOString(),updated_at:nextMessageTimestamp(new Date().toISOString())})
            .where('id','=',id).where('user_id','=',userId).execute();
        return {status:200 as const,row};
    });
    if (result.status === 200) {
        try { await purgeMessageMedia({...result.row!,is_deleted:1},uploadsDir,filesDir); }
        catch (error) { console.error('[scratchpad] media cleanup queued', id, error); }
    }
    return result.status;
}
