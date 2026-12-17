import {lazy,Suspense,useId,useRef,useState,type ReactNode} from 'react';
import {ImagePlus} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {MESSAGE_TEXT_LIMIT} from '../utils/messageText';
import {MAX_DRAFT_IMAGES,supportedImageTypes} from '../utils/imageDrafts';
import {pasteRichList} from '../utils/richListMarkdown';
import {Modal} from './Modal';
import './MessageTextEditor.css';

const MarkdownEditor=lazy(()=>import('./MarkdownEditor').then(m=>({default:m.MarkdownEditor})));

interface Props {
 composing?:boolean;
 value:string;
 count:number;
 imageCount:number;
 disabled:boolean;
 busy:boolean;
 canSubmit:boolean;
 onSubmit:()=>void;
 onClose:()=>void;
 onChange:(value:string)=>void;
 onImages:(files:File[])=>void;
 deadlineControl?:ReactNode;
 children?:ReactNode;
 error?:string;
}

export function RecordDialog({composing,value,count,imageCount,disabled,busy,canSubmit,onSubmit,onClose,onChange,onImages,deadlineControl,children,error}:Props){
 const {t}=useTranslation();
 const countId=useId();
 const [compact]=useState(()=>!composing&&!window.syncaDesktop&&window.matchMedia('(max-width:639px)').matches);
 const positioned=useRef(false);
 const input=useRef<HTMLInputElement>(null);
 const [invalid,setInvalid]=useState(false);
 const overLimit=count>MESSAGE_TEXT_LIMIT;
 const submit=()=>{if(canSubmit&&!invalid&&!busy)onSubmit();};
 const close=()=>{if(!busy&&!(composing&&invalid))onClose();};
 return <Modal title={t(composing?'format.new':'message_edit.title')} message="" className={compact?'message-text-editor':'message-text-editor formatted-record'}
  confirmText={t(composing?(busy?'message_list.sending_placeholder':'common.send'):(busy?'message_edit.saving':'common.save'))}
  cancelText={t(composing?'format.collapse':'common.cancel')} closeLabel={composing?t('format.collapse'):undefined}
  onConfirm={submit} onCancel={close} confirmDisabled={!canSubmit||invalid||busy} cancelDisabled={busy||(composing&&invalid)} closeDisabled={busy||(composing&&invalid)}>
  {compact?<textarea className="message-editor-input" data-initial-focus value={value} disabled={busy}
   aria-label={t('message_edit.content')} aria-invalid={overLimit} aria-describedby={countId}
   onFocus={e=>{
    if(positioned.current)return;
    positioned.current=true;
    e.target.setSelectionRange(value.length,value.length);
    e.target.scrollTop=e.target.scrollHeight;
   }}
   onPaste={e=>pasteRichList(e,onChange)} onChange={e=>onChange(e.target.value)}
   onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();submit();}}}/>
  :<Suspense fallback={<div className="record-field-loading" aria-busy="true"/>}>
   <MarkdownEditor showFormats record={{countId,overLimit,submit}} disabled={disabled} value={value}
    onChange={text=>{setInvalid(false);onChange(text);}} onImages={async files=>{onImages(files);return [];}}
    onError={()=>setInvalid(true)} label={t('message_edit.content')} placeholder={t('message_list.input_placeholder')}/>
  </Suspense>}
  {children}
  <div className="record-edit-tools">
   {deadlineControl}
   <button type="button" className="record-edit-add" onClick={()=>input.current?.click()} disabled={disabled||imageCount>=MAX_DRAFT_IMAGES}
    aria-label={t('message_edit.add_images')} title={t('message_edit.add_images')}><ImagePlus size={20}/></button>
   <input ref={input} type="file" accept={supportedImageTypes.join(',')} multiple hidden onChange={event=>{onImages(Array.from(event.target.files??[]));event.target.value='';}}/>
   <p id={countId} className={'message-editor-count'+(overLimit?' over-limit':'')}>{count} / {MESSAGE_TEXT_LIMIT}</p>
  </div>
  {(invalid||error)&&<p className="message-editor-error" role="alert">{invalid?t('scratch.editor_error'):error}</p>}
 </Modal>;
}
