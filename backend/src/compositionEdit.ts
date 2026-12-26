import { enqueueTask } from './paimonOutbox.js';
import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { sql } from 'kysely';
import { db } from './db.js';
import { getMessage, MessageWriteError } from './store.js';
import { reserveUpload, releaseUpload } from './storage.js';
import { FILE_LIMIT, storagePolicy } from './storagePolicy.js';
import { syncCompositionReferences, imageIDs } from './compositionReferences.js';
import { nextMessageTimestamp } from './messageRevision.js';

export function editImageID(user:string,parent:string,mutation:string,index:number) {
    const hex=createHash('sha256').update([user,parent,mutation,index].join(':')).digest('hex');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

/** Editing spends storage only; it must still work after the daily send quota is used. */
export const prepareCompositionEdit:RequestHandler=async(req,res,next)=>{
    try {
        const userId=(req as any).userId as string, mutation=req.header('X-Upload-ID')??'',size=req.header('X-Upload-Size');
        if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(mutation)||size===undefined)return void res.status(400).json({error:'upload_headers_required'});
        const bytes=Number(size);
        if(!Number.isSafeInteger(bytes)||bytes<0||bytes>FILE_LIMIT)return void res.status(413).json({error:'file_too_large'});
        const user=await db.selectFrom('users').select(['lifetime_purchased_at','subscription_expires_at']).where('id','=',userId).executeTakeFirst();
        if(!user)return void res.status(401).json({error:'unauthorized'});
        const policy=storagePolicy(Boolean(user.lifetime_purchased_at||(user.subscription_expires_at&&user.subscription_expires_at>new Date().toISOString())));
        const previous=await db.selectFrom('messages').select('id').where('id','=',editImageID(userId,req.params.id,mutation,0)).where('user_id','=',userId).executeTakeFirst();
        // Zero-byte edits must remain available for reducing storage or changing captions.
        const capacity=bytes===0?Number.MAX_SAFE_INTEGER:policy.limitBytes+(previous?bytes:0);
        const reservationId=await reserveUpload(userId,bytes,capacity,'composition',mutation);
        if(!reservationId)return void res.status(413).json({error:'storage_limit_reached'});
        res.locals.upload={reservationId,bytes};
        const deadline=setTimeout(()=>req.destroy(),15*60*1000);deadline.unref();res.once('close',()=>clearTimeout(deadline));
        req.setTimeout(15*60*1000,()=>req.destroy());
        next();
    }catch(error){next(error);}
};

type Image={id:string;filename:string;size:number;mimeType:string};
export async function editComposition(input:{id:string;userId:string;caption:string;deadline?:string|null;ids:string[];images:Image[];expectedUpdatedAt:string;reservationId:string;allowCollected:boolean;baseUrl:string}) {
    const suffix=input.ids.map(id=>`![](synca-image:${id})`).join(' ');
    const content=suffix?(input.caption.trim()?input.caption+'\n\n'+suffix:suffix):input.caption;
    const result=await db.transaction().execute(async trx=>{
        const existing=await trx.selectFrom('messages').selectAll().where('id','=',input.id).where('user_id','=',input.userId).where('is_deleted','=',0).where('scratchpad_asset','=',0).executeTakeFirst();
        if(!existing||(existing.collected_at&&!input.allowCollected))return {status:404,error:'message_not_found'};
        if(existing.type!=='text'||existing.image_path||existing.file_path)return {status:422,error:'message_not_text'};
        if(input.deadline!==undefined&&(existing.is_cleared||existing.collected_at))return {status:409,error:'message_edit_conflict'};
        const sameContent=existing.text_content===content&&(existing.composition_image_ids??null)===(input.ids.length?JSON.stringify(input.ids):null);
        // Same final content and deterministic new asset IDs are an acknowledged retry, not a second edit.
        if(sameContent&&(input.deadline===undefined||input.deadline===existing.deadline))return {status:200};
        if(existing.updated_at!==input.expectedUpdatedAt)return {status:409,error:'message_edit_conflict'};
        if(sameContent) {
            // Date-only edits must not revalidate or rewrite existing media.
            await trx.updateTable('messages').set({deadline:input.deadline,updated_at:nextMessageTimestamp(new Date().toISOString())})
                .where('id','=',input.id).where('user_id','=',input.userId).execute();
            return {status:200};
        }
        const now=new Date().toISOString(),newIds=new Set(input.images.map(image=>image.id));
        const retained=input.ids.filter(id=>!newIds.has(id));
        // Validate every reference, including any image embedded in the caption.
        const referenced=[...new Set([...retained,...imageIDs(input.caption)])].filter(id=>!newIds.has(id));
        if(referenced.length){
            const valid=await trx.selectFrom('messages').select('id').where('user_id','=',input.userId).where('scratchpad_asset','=',1).where('type','=','image').where('is_deleted','=',0).where('attachment_purged','=',0)
                .where(eb=>eb.or([eb('attachment_expires_at','is',null),eb('attachment_expires_at','>',now)])).where('id','in',referenced).execute();
            if(valid.length!==referenced.length)return {status:422,error:'message_image_missing'};
        }
        const user=await trx.selectFrom('users').selectAll().where('id','=',input.userId).executeTakeFirstOrThrow();
        const policy=storagePolicy(Boolean(user.lifetime_purchased_at||(user.subscription_expires_at&&user.subscription_expires_at>now)));
        const bytes=input.images.reduce((total,image)=>total+image.size,0);
        if(bytes){
            const usage=await trx.selectFrom('messages').select(eb=>eb.fn.sum<number>('file_size').as('bytes')).where('user_id','=',input.userId).where('is_deleted','=',0).where('attachment_purged','!=',1).where('type','in',['image','file']).executeTakeFirst();
            if(Number(usage?.bytes??0)+bytes>policy.limitBytes)throw new MessageWriteError('storage_limit_reached');
            const expires=new Date(Date.now()+policy.retentionDays*86400000).toISOString();
            await trx.insertInto('messages').values(input.images.map(image=>({id:image.id,user_id:input.userId,type:'image' as const,scratchpad_asset:1,composition_parent_id:input.id,
                composition_expires_at:expires,attachment_expires_at:existing.collected_at?null:expires,image_path:image.filename,file_size:image.size,file_mime_type:image.mimeType,
                category_id:existing.category_id,is_cleared:0,is_deleted:0,created_at:now,updated_at:now}))).execute();
        }
        const consumed=await sql`DELETE FROM upload_reservations WHERE id=${input.reservationId} AND user_id=${input.userId} AND kind='composition' AND bytes>=${bytes} AND expires_at>${now}`.execute(trx);
        if(consumed.numAffectedRows!==1n)throw new MessageWriteError('upload_cancelled');
        await trx.updateTable('messages').set({...(input.deadline!==undefined?{deadline:input.deadline}:{}),text_content:content,composition_image_ids:input.ids.length?JSON.stringify(input.ids):null,updated_at:nextMessageTimestamp(new Date(Math.max(Date.now(),Date.parse(existing.updated_at)+1)).toISOString(),input.userId)})
            .where('id','=',input.id).where('user_id','=',input.userId).execute();
        await syncCompositionReferences(trx,input.userId,'record',input.id,content);
        await enqueueTask(trx, input.userId, input.id, existing.text_content ?? '');
        return {status:200};
    });
    // Unconsumed reservations are failed/replayed uploads, never committed image files.
    await releaseUpload(input.reservationId);
    return result.error?result:{status:200,message:await getMessage(input.id,input.baseUrl)};
}
