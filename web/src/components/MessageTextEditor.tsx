import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api, MessageEditError, SessionExpiredError, StorageError, type SyncaMessage } from '../api/client';
import { pasteRichList } from '../utils/richListMarkdown';
import { MESSAGE_TEXT_LIMIT, messageTextLength } from '../utils/messageText';
import { splitComposedRecord } from '../markdown/composedRecord';
import { moveRecordImage, recordEditAction, recordEditPayload, RECORD_IMAGE_LIMIT, type RecordEditImage } from '../utils/recordEditDraft';
import { Modal } from './Modal';
import './MessageTextEditor.css';

interface Props {message:SyncaMessage;onCancel:()=>void;onSaved:(updated:SyncaMessage)=>void;onDeleted?:(id:string)=>void}

function ImageThumbnail({image,account}:{image:RecordEditImage;account:string}) {
 const [loaded,setLoaded]=useState<{url:string;token:string|null}>();const token=localStorage.getItem('authToken');
 useEffect(()=>{
  if(!image.id)return;
  let live=true,url:string|undefined;const controller=new AbortController();
  void api.markdownImageAsset(account,image.id).then(async asset=>{
   if(!asset?.imageUrl||asset.attachmentExpired)return;
   const blob=await api.getProtectedFileBlob(asset.imageUrl,{cacheImage:true,signal:controller.signal,expiresAt:asset.attachmentExpiresAt});
   if(live&&token===localStorage.getItem('authToken')){url=URL.createObjectURL(blob);setLoaded({url,token});}
  }).catch(()=>{});
  return()=>{live=false;controller.abort();if(url)URL.revokeObjectURL(url);};
 },[image.id,account,token]);
 const src=image.preview??(loaded?.token===token?loaded.url:undefined);
 return src?<img src={src} alt="" draggable={false}/>:<span aria-hidden="true">▧</span>;
}

/** Frozen original revision and local-only media drafts survive polling until explicit save. */
export const MessageTextEditor:React.FC<Props>=({message,onCancel,onSaved,onDeleted})=>{
 const {t}=useTranslation();const [original]=useState(message);
 const [parts]=useState(()=>splitComposedRecord(original.textContent??'',original.composedImageIds));
 const originalCaption=parts?.caption??original.textContent??'';
 const [initialImages]=useState<RecordEditImage[]>(()=>parts?[...parts.images.matchAll(/synca-image:([0-9a-f-]{36})/gi)].map(match=>({key:match[1],id:match[1]})):[]);
 const [images,setImages]=useState(initialImages),[draft,setDraft]=useState(originalCaption);
 const [ownerToken]=useState(()=>localStorage.getItem('authToken'));
 const [ownerAccount]=useState(()=>localStorage.getItem('userId')??'');
 const [errorMessage,setErrorMessage]=useState(''),[sessionExpired,setSessionExpired]=useState(false),[isSaving,setIsSaving]=useState(false);
 const [confirmDiscard,setConfirmDiscard]=useState(false),[confirmDelete,setConfirmDelete]=useState(false);
 const saveInFlight=useRef(false),mutation=useRef(crypto.randomUUID()),localURLs=useRef(new Set<string>()),dragged=useRef<number|null>(null);
 const inputId=React.useId(),inputRef=useRef<HTMLTextAreaElement>(null),fileRef=useRef<HTMLInputElement>(null),didPositionInitialCaret=useRef(false);
 useEffect(()=>api.retainEditingDraft(()=>setSessionExpired(true)),[]);
 useEffect(()=>()=>{for(const url of localURLs.current)URL.revokeObjectURL(url);},[]);
 useEffect(()=>{if(!isSaving&&(errorMessage||sessionExpired))inputRef.current?.focus();},[isSaving,errorMessage,sessionExpired]);
 const hasChanges=draft!==originalCaption||images.length!==initialImages.length||images.some((image,index)=>image.key!==initialImages[index]?.key);
 const imageSuffix=images.map(image=>`![](synca-image:${image.id??'00000000-0000-0000-0000-000000000000'})`).join(' ');
 const characterCount=messageTextLength(imageSuffix?(draft.trim()?draft+'\n\n'+imageSuffix:imageSuffix):draft);
 const canSave=hasChanges&&!isSaving&&!sessionExpired&&characterCount<=MESSAGE_TEXT_LIMIT;
 useEffect(()=>{if(!hasChanges)return;const preserve=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',preserve);return()=>window.removeEventListener('beforeunload',preserve);},[hasChanges]);
 const changeDraft=(text:string)=>{mutation.current=crypto.randomUUID();setDraft(text);};
 const changeImages=(next:RecordEditImage[])=>{mutation.current=crypto.randomUUID();setImages(next);};
 const cancel=()=>{if(saveInFlight.current)return;if(hasChanges)setConfirmDiscard(true);else onCancel();};
 const save=async(deleteConfirmed=false)=>{
  if(!canSave||saveInFlight.current)return;
  const deleting=recordEditAction(draft,images)==='confirm-delete';
  if(deleting&&!deleteConfirmed){setConfirmDelete(true);return;}
  saveInFlight.current=true;setIsSaving(true);setErrorMessage('');setConfirmDelete(false);
  try {
   if(deleting){await api.deleteMessage(original.id,original.updatedAt,ownerToken);if(onDeleted)onDeleted(original.id);else onCancel();}
   else {const payload=recordEditPayload(images);const updated=await api.updateMessageComposition(original.id,draft,payload.imageOrder,payload.images,original.updatedAt,mutation.current,ownerToken);onSaved(updated);}
  }catch(error){
   if(error instanceof SessionExpiredError)setSessionExpired(true);
   setErrorMessage(t(error instanceof SessionExpiredError?'message_edit.session_expired':error instanceof MessageEditError?
    error.code==='message_edit_conflict'?'message_edit.conflict':error.code==='message_image_missing'?'message_edit.image_missing':'message_edit.unavailable':
    error instanceof StorageError&&error.code==='storage_limit_reached'?'storage.full':'message_edit.failed'));
  }finally{saveInFlight.current=false;setIsSaving(false);}
 };
 const addImages=(files:FileList|null)=>{
  if(!files||saveInFlight.current||sessionExpired)return;const selected=[...files];
  if(images.length+selected.length>RECORD_IMAGE_LIMIT){setErrorMessage(t('message_edit.image_limit',{count:RECORD_IMAGE_LIMIT}));return;}
  if(selected.some(file=>!['image/png','image/jpeg','image/gif','image/webp','image/heic','image/heif'].includes(file.type)||file.size>50*1024*1024)){setErrorMessage(t('message_edit.image_invalid'));return;}
  const added=selected.map(file=>{const preview=URL.createObjectURL(file);localURLs.current.add(preview);return {key:crypto.randomUUID(),file,preview};});
  changeImages([...images,...added]);setErrorMessage('');
 };
 return <>
  <Modal title={t('message_edit.title')} message="" confirmText={t(isSaving?'message_edit.saving':'common.save')} cancelText={t('common.cancel')}
   onConfirm={()=>void save()} onCancel={cancel} confirmDisabled={!canSave} cancelDisabled={isSaving} className="message-text-editor" closeDisabled={isSaving}>
   <textarea ref={inputRef} id={inputId} className="message-editor-input" value={draft} disabled={isSaving}
    onFocus={event=>{if(didPositionInitialCaret.current)return;didPositionInitialCaret.current=true;const field=event.currentTarget;field.setSelectionRange(field.value.length,field.value.length);field.scrollTop=field.scrollHeight;}}
    onPaste={event=>pasteRichList(event,changeDraft)} onChange={event=>changeDraft(event.target.value)} data-initial-focus
    aria-label={t('message_edit.content')} aria-invalid={characterCount>MESSAGE_TEXT_LIMIT||undefined} aria-describedby={`${inputId}-count`}
    onKeyDown={event=>{if((event.metaKey||event.ctrlKey)&&event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();void save();}}}/>
   {images.length>0&&<div className="record-edit-images" role="list" aria-label={t('message_edit.images')}>
    {images.map((image,index)=><div key={image.key} className="record-edit-image" role="listitem" draggable={!isSaving}
      onDragStart={()=>{dragged.current=index;}} onDragOver={event=>event.preventDefault()} onDragEnd={()=>{dragged.current=null;}}
      onDrop={event=>{event.preventDefault();if(dragged.current!==null&&!isSaving)changeImages(moveRecordImage(images,dragged.current,index));dragged.current=null;}}>
     <ImageThumbnail image={image} account={ownerAccount}/>
     <button type="button" className="record-edit-image-remove" disabled={isSaving} aria-label={t('message_edit.remove_image',{index:index+1})} onClick={()=>changeImages(images.filter((_,i)=>i!==index))}><X size={14}/></button>
     <div className="record-edit-image-move"><button type="button" disabled={isSaving||index===0} aria-label={t('message_edit.move_left')} onClick={()=>changeImages(moveRecordImage(images,index,index-1))}><ChevronLeft size={14}/></button><button type="button" disabled={isSaving||index===images.length-1} aria-label={t('message_edit.move_right')} onClick={()=>changeImages(moveRecordImage(images,index,index+1))}><ChevronRight size={14}/></button></div>
    </div>)}
   </div>}
   <div className="record-edit-tools"><button type="button" className="record-edit-add" onClick={()=>fileRef.current?.click()} disabled={isSaving||sessionExpired||images.length>=RECORD_IMAGE_LIMIT} aria-label={t('message_edit.add_images')} title={t('message_edit.add_images')}><ImagePlus size={20}/></button>
    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif" multiple hidden onChange={event=>{addImages(event.target.files);event.target.value='';}}/>
    <p id={`${inputId}-count`} className={`message-editor-count${characterCount>MESSAGE_TEXT_LIMIT?' over-limit':''}`}>{characterCount} / {MESSAGE_TEXT_LIMIT}</p>
   </div>
   {(sessionExpired||errorMessage)&&<p className="message-editor-error" role="alert">{sessionExpired?t('message_edit.session_expired'):errorMessage}</p>}
  </Modal>
  {confirmDiscard&&<Modal title={t('message_edit.discard_title')} message="" confirmText={t('message_edit.discard')} cancelText={t('message_edit.keep')} destructive onConfirm={onCancel} onCancel={()=>setConfirmDiscard(false)}/>}
  {confirmDelete&&<Modal title={t('message_edit.delete_empty_title')} message={t('message_edit.delete_empty_body')} confirmText={t('common.delete')} cancelText={t('common.cancel')} destructive onConfirm={()=>void save(true)} onCancel={()=>setConfirmDelete(false)}/>}
 </>;
};
