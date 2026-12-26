import {Due,ScheduleContext} from './Schedule';
import { transferProgress } from '../utils/transferProgress';
import './ComposerTransfer.css';
import { ComposerImage } from './ComposerImages';
import { type ImageSubmission, createImageDrafts, imageRowLength, MAX_DRAFT_IMAGES, MAX_IMAGE_BYTES, MAX_COMPOSITION_BYTES, supportedImageTypes } from '../utils/imageDrafts';
import { createComposerDrafts } from '../utils/composerDrafts';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { api, type SyncaMessage, DailyLimitError, StorageError } from '../api/client';
import { ImagePlus, Paperclip, X, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { pasteRichList } from '../utils/richListMarkdown';
import { MESSAGE_TEXT_LIMIT, messageTextLength } from '../utils/messageText';
import {RecordDialog} from './RecordDialog';
import {Maximize2} from 'lucide-react';
import { Toast } from './Toast';
import { PlanDialog } from './PlanDialog';
import { useAuth } from '../contexts/AuthContext';

interface Props {
  defaultDue?:string;
  isCollected?: boolean;
  onSent: (sentScope:string, sent:SyncaMessage) => void;
  isActive?: boolean;
  categoryId?: string | null;
  focusRequest?: number;
  scopeId?: string;
  availableScopeIds?: readonly string[];
  fallbackScopeId?: string;
}

// SF Symbol: arrow.up.circle.fill equivalent as inline SVG
const SendIcon = ({ size = 30, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="15" cy="15" r="14" fill={color} />
    <path d="M15 22V9M15 9L10.5 13.5M15 9L19.5 13.5" stroke="var(--send-icon-arrow-color)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const InputBar: React.FC<Props> = ({ defaultDue,onSent, categoryId, isCollected = false, isActive = true, scopeId, availableScopeIds, fallbackScopeId, focusRequest = 0 }) => {
  const { accessStatus, token: ownerToken } = useAuth();
  const uploadController = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  type FileRetry = {file:File; scope:string; categoryId:string|null; isCollected:boolean};
  const [retryAttachment,setRetryAttachment] = useState<FileRetry|null>(null);
  const [imageRetries,setImageRetries] = useState<readonly ImageSubmission[]>([]);
  const mounted = useRef(false);
  const sending = useRef(false);
  React.useLayoutEffect(()=>{
    mounted.current=true;
    return ()=>{ mounted.current=false; uploadController.current?.abort(); };
  },[]);
  const [drafts] = useState(() => createComposerDrafts());
  const [imageDrafts] = useState(createImageDrafts);
  const scope = scopeId ?? categoryId ?? 'default';
  const calendar=React.useContext(ScheduleContext)?.c;
  const [dates,choose]=useState<Record<string,string|null|undefined>>({});
  const due=(key:string)=>isCollected?{}:{deadline:dates[key]===undefined?defaultDue:dates[key],recognizeDeadline:dates[key]===undefined&&calendar?.smart||undefined};

  const {text} = React.useSyncExternalStore(drafts.subscribe, () => drafts.get(scope));
  const images = React.useSyncExternalStore(imageDrafts.subscribe,()=>imageDrafts.files(scope));
  const characterCount = messageTextLength(text) + imageRowLength(images.length,Boolean(text.trim()));
  const overLimit = characterCount > MESSAGE_TEXT_LIMIT;
  const hasContent = Boolean(text.trim() || images.length);
  const tooManyImages = images.length > MAX_DRAFT_IMAGES;
  const activeScope = useRef<string|null>(isActive ? scope : null);
  React.useLayoutEffect(()=>{ activeScope.current=isActive ? scope : null; },[scope,isActive]);
  const [expandedScope,setExpandedScope]=useState<string|null>(null);
  const expanded=isActive&&expandedScope===scope;
  useEffect(()=>{if(!expanded)setExpandedScope(null);},[expanded]);
  const [isSending, setIsSending] = useState(false);
  const [toastErrorKey, setToastErrorKey] = useState<string>();
  const [limitReason, setLimitReason] = useState<'upload' | 'quota' | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const transferStatusRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();

  const maxDocumentSize = 200 * 1024 * 1024;
  useEffect(() => {
    if (activeScope.current) textareaRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (activeScope.current && focusRequest > 0) textareaRef.current?.focus({ preventScroll: true });
  }, [focusRequest]);

  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  }, []);

  const previousScope = useRef(scope);
  React.useLayoutEffect(() => {
    // Let an in-flight send clear its captured draft before recovering deleted scopes.
    if (!isSending && availableScopeIds && fallbackScopeId) {
      // An unresolved send must keep its original draft, whether its scope was
      // deleted or is the destination for another deleted category's draft.
      const pending = imageRetries.map(submission => submission.scope);
      drafts.recoverScopes(availableScopeIds, fallbackScopeId, previousScope.current, pending);
      imageDrafts.recover(availableScopeIds, fallbackScopeId, pending);
    }
    previousScope.current = scope;
  }, [drafts, imageDrafts, scope, availableScopeIds, fallbackScopeId, isSending, imageRetries]);

  React.useLayoutEffect(() => {
    const draft = drafts.get(scope);
    textareaRef.current?.setSelectionRange(draft.start, draft.end, draft.direction);
  }, [drafts, scope, text]);
  React.useLayoutEffect(autoGrow, [text, scope, autoGrow]);

  const retireRetry = (origin: string) => {
    drafts.discardAttempt(origin);
    setImageRetries(previous => previous.some(item => item.scope === origin)
      ? previous.filter(item => item.scope !== origin) : previous);
  };

  const rememberDraft = (field: HTMLTextAreaElement) => {
    if (field.value !== drafts.get(scope).text) retireRetry(scope);
    drafts.set(scope, field.value, field.selectionStart, field.selectionEnd, field.selectionDirection);
  };

  const keepAttachmentFocus = () => {
    const active = document.activeElement;
    if (active === imageInputRef.current || active === documentInputRef.current || transferStatusRef.current?.contains(active)) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  };

  const showError = (key:string) => { setToastErrorKey(key); };

  const handleSendText = async (retry?: ImageSubmission) => {
    if (sending.current || (!retry && (!hasContent || overLimit || tooManyImages))) return;
    if (!retry && images.reduce((total,file)=>total+file.size,0)>MAX_COMPOSITION_BYTES) {
      showError('storage.image_batch_too_large');
      return;
    }
    const submission = retry ?? (images.length ? imageDrafts.attempt(scope,text,categoryId ?? null,isCollected) : undefined);
    const origin = submission?.scope ?? scope;
    const caption = submission?.text ?? text;
    textareaRef.current?.focus({preventScroll:true});
    sending.current=true;
    setIsSending(true);
    const controller = new AbortController();
    uploadController.current=controller;
    try {
      let sent: SyncaMessage;
      if (submission) {
        setProgress(0);
        sent = await api.sendComposedMessage(submission.text,submission.files,submission.id,submission.categoryId,{
          ...due(origin),isCollected:submission.isCollected, ownerToken, signal:controller.signal,
          onProgress:value=>{if(mounted.current)setProgress(value);},
        });
      } else {
        const schedule = due(origin);
        const attempt = drafts.textAttempt(origin, categoryId ?? null, isCollected, schedule);
        sent = await api.sendTextMessage(caption.trim(),categoryId,isCollected,ownerToken,{...schedule,...attempt});
      }
      if (!mounted.current) return;
      if (drafts.get(origin).text===caption) drafts.set(origin,'',0,0);
      if (submission && imageDrafts.files(origin)===submission.files) imageDrafts.clear(origin);
      retireRetry(origin);
      choose(old=>({...old,[origin]:undefined}));onSent(origin, sent);
    } catch (error) {
      if (!mounted.current) return;
      if (submission) setImageRetries(previous=>[...previous.filter(item=>item.scope!==origin),submission]);
      if (error instanceof DailyLimitError) setLimitReason('quota');
      else if (error instanceof StorageError && error.code==='storage_limit_reached') showError('storage.full');
      else if (!(error instanceof DOMException && error.name==='AbortError')) showError(submission?'storage.image_send_failed':'storage.text_send_failed');
    } finally {
      uploadController.current=null;
      sending.current=false;
      if (mounted.current) {
        if (activeScope.current===origin) keepAttachmentFocus();
        setProgress(null);
        setIsSending(false);
      }
    }
  };

  const sendFile = async (file:File, target:FileRetry={file,scope,categoryId:categoryId??null,isCollected}) => {
    if (sending.current) return;
    if (!accessStatus?.isUnlimited) { setRetryAttachment(target); setLimitReason('upload'); return; }
    if (file.size>maxDocumentSize) { showError('message_file.error_too_large'); return; }
    const controller=new AbortController();
    uploadController.current=controller;
    sending.current=true;
    keepAttachmentFocus();
    setRetryAttachment(null);
    setProgress(0);
    setIsSending(true);
    try {
      const sent = await api.sendFileMessage(file,target.categoryId,{...due(target.scope),ownerToken,signal:controller.signal,onProgress:value=>{if(mounted.current)setProgress(value);},isCollected:target.isCollected});
      if (mounted.current){choose(old=>({...old,[target.scope]:undefined}));onSent(target.scope, sent);}
    } catch (error) {
      if (!mounted.current) return;
      setRetryAttachment(target);
      if (error instanceof DailyLimitError) setLimitReason('quota');
      else if (error instanceof StorageError && error.code==='file_upload_requires_paid') setLimitReason('upload');
      else if (!(error instanceof DOMException && error.name==='AbortError')) showError(error instanceof StorageError && error.code==='storage_limit_reached'?'storage.full':'storage.file_send_failed');
    } finally {
      uploadController.current=null;
      sending.current=false;
      if (mounted.current) {
        if(activeScope.current===target.scope) keepAttachmentFocus();
        setProgress(null); setIsSending(false);
      }
    }
  };

  const stageImages = (files:File[]) => {
    if (!files.length || sending.current) return false;
    const all = [...imageDrafts.files(scope),...files];
    const error = files.some(file=>!supportedImageTypes.includes(file.type) || !file.size) ? 'storage.unsupported_image'
      : files.some(file=>file.size>MAX_IMAGE_BYTES) ? 'storage.image_too_large'
      : all.length>MAX_DRAFT_IMAGES ? 'storage.image_selection_limit'
      : all.reduce((sum,file)=>sum+file.size,0)>MAX_COMPOSITION_BYTES ? 'storage.image_batch_too_large' : null;
    if (error) { showError(error); return false; }
    retireRetry(scope);
    imageDrafts.add(scope,files);
    keepAttachmentFocus();
    return true;
  };
  const handleFileChange = (e:React.ChangeEvent<HTMLInputElement>) => {
    const files=Array.from(e.target.files??[]);
    e.target.value='';
    stageImages(files);
  };
  const handleDocumentChange = (e:React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];
    e.target.value='';
    if (file?.type.startsWith('image/')) stageImages([file]);
    else if (file) void sendFile(file);
  };
  const handlePaste = (e:React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (sending.current) return;
    const clipboard=e.clipboardData;
    const files=Array.from(clipboard.files);
    const pastedImages=files.filter(file=>file.type.startsWith('image/'));
    if (!pastedImages.length) {
      for (const item of clipboard.items) {
        if (!item.type.startsWith('image/')) continue;
        const file=item.getAsFile();
        if(file) pastedImages.push(file);
      }
    }
    if (pastedImages.length) {
      e.preventDefault();
      const plain=clipboard.getData('text/plain'), field=e.currentTarget;
      if (stageImages(pastedImages) && plain) {
        const start=field.selectionStart, end=field.selectionEnd;
        drafts.set(scope,text.slice(0,start)+plain+text.slice(end),start+plain.length,start+plain.length);
      }
      return;
    }
    if (files[0]) { e.preventDefault(); void sendFile(files[0]); return; }
    const input = e.currentTarget;
    pasteRichList(e, value => {
      const caret = input.selectionEnd + value.length - input.value.length;
      retireRetry(scope);
      drafts.set(scope, value, caret, caret);
    }, autoGrow);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Do not send while Enter is confirming Chinese/Japanese input (Safari also uses keyCode 229).
    if (isSending || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    // Enter alone (no meta, no shift) = send
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      handleSendText();
    } 
    // Cmd+Enter = explicit newline
    else if (e.key === 'Enter' && e.metaKey) {
      e.preventDefault();
      const el = textareaRef.current;
      if (!el) return;
      
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const value = el.value;
      
      // Update text state with newline at cursor
      const newText = value.substring(0, start) + "\n" + value.substring(end);
      retireRetry(scope);
      drafts.set(scope, newText, start + 1, start + 1);
      requestAnimationFrame(() => {
        if (el !== textareaRef.current || el.dataset.scope !== scope || el.value !== newText) return;
        el.setSelectionRange(start + 1, start + 1);
        if (el.scrollHeight > 160) el.scrollTop = el.scrollHeight;
      });
    }
  };

  const failedFile = retryAttachment?.scope===scope ? retryAttachment : null;
  const failedImages = imageRetries.find(item => {
    if (item.files !== imageDrafts.files(item.scope) || item.text !== drafts.get(item.scope).text) return false;
    const fallback = item.isCollected ? 'collection:'+fallbackScopeId : fallbackScopeId;
    const landingScope = scope === fallback || (item.isCollected && scope === 'collection:__all__');
    return item.scope === scope || (landingScope && availableScopeIds && !availableScopeIds.includes(item.scope));
  });
  const transfer = transferProgress(isSending, progress);
  const canSend = hasContent && !isSending && !overLimit && !tooManyImages;

  const previews=images.length>0&&<ul className="composer-images">{images.map((file,index)=>
    <ComposerImage key={index} file={file} disabled={isSending} onRemove={()=>{
      retireRetry(scope);
      imageDrafts.remove(scope,index);
      if(!expanded)textareaRef.current?.focus({preventScroll:true});
    }}/>)}</ul>;
  const collapse=()=>{
    setExpandedScope(null);
    requestAnimationFrame(()=>{
      if(activeScope.current===scope&&!document.querySelector('[aria-modal=true]'))textareaRef.current?.focus({preventScroll:true});
    });
  };

  const picker=!isCollected&&<Due disabled={isSending} value={due(scope).deadline} save={d=>{ drafts.discardAttempt(scope); choose(old=>({...old,[scope]:d})); }}/>;
  return (
    <>
      {expanded&&<RecordDialog composing deadlineControl={picker} value={text} count={characterCount} imageCount={images.length}
        busy={isSending} disabled={isSending} canSubmit={canSend} onClose={collapse}
        onSubmit={()=>{collapse();void handleSendText();}} onImages={stageImages}
        onChange={value=>{retireRetry(scope);drafts.set(scope,value,value.length,value.length);}}>
        {previews}
      </RecordDialog>}
      <div className="input-bar">
        {!expanded&&previews}
        <div className="input-shell">
          <div className="photo-upload">
            <ImagePlus size={24} />
            <input
              type="file"
              accept={supportedImageTypes.join(',')} multiple
              aria-label={t('storage.choose_image')}
              onChange={handleFileChange}
              ref={imageInputRef}
              disabled={isSending}
            />
          </div>

          <div className="photo-upload file-upload">
            <Paperclip size={22} />
            <input
              type="file"
              aria-label={t('storage.choose_file')}
              onChange={handleDocumentChange}
              ref={documentInputRef}
              disabled={isSending}
            />
          </div>

          {picker}
          <textarea
            ref={textareaRef}
            key={scope}
            data-scope={scope}
            className={isSending ? 'sending' : ''}
            placeholder={isSending ? t('message_list.sending_placeholder', 'Sending...') : t('message_list.input_placeholder', 'Capture your thoughts...')}
            value={text}
            onSelect={e => rememberDraft(e.currentTarget)}
            onBlur={e => rememberDraft(e.currentTarget)}
            onChange={e => rememberDraft(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            readOnly={isSending}
            aria-label={t('message_list.input_placeholder', 'Capture your thoughts...')}
            aria-invalid={overLimit || undefined}
            aria-describedby={overLimit ? "message-input-limit" : undefined}
            rows={1}
          />

          <button type="button" className="expand-record" disabled={isSending} aria-haspopup="dialog"
            aria-label={t('format.expand')} title={t('format.expand')} onClick={()=>setExpandedScope(scope)}>
            <Maximize2 size={17}/>
          </button>
          <div className="composer-transfer-tools" ref={transferStatusRef}>
            {progress !== null && <button type="button" aria-label={t('common.cancel')} title={t('common.cancel')}
              onClick={() => uploadController.current?.abort()}><X size={18}/></button>}
            {!isSending && (failedFile || failedImages) && <>
              <button type="button" aria-label={t('storage.retry')} title={t('storage.retry_hint')}
                onClick={() => failedFile ? void sendFile(failedFile.file,failedFile) : void handleSendText(failedImages)}><RotateCcw size={18}/></button>
              <button type="button" aria-label={t('common.cancel')} title={t('common.cancel')} onClick={() => { keepAttachmentFocus();
                if(failedFile)setRetryAttachment(null);
                else if(failedImages){imageDrafts.forgetAttempt(failedImages);retireRetry(failedImages.scope);}
              }}><X size={18}/></button>
            </>}
          </div>
          <button
            className="send-btn"
            data-sending={isSending || undefined}
            aria-label={t(isSending ? transfer.phase === 'uploading' ? 'storage.uploading' : 'message_list.sending_placeholder' : 'common.send')}
            onClick={() => void handleSendText()}
            disabled={!canSend}
          >
            {isSending ? <span className="composer-send-progress" role="progressbar" aria-label={t(transfer.phase === 'uploading' ? 'storage.uploading' : 'message_list.sending_placeholder')}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={transfer.phase === 'uploading' ? transfer.percent! : undefined}
              data-indeterminate={transfer.phase !== 'uploading' || undefined}>
              <svg viewBox="0 0 36 36" aria-hidden="true"><circle className="progress-track" cx="18" cy="18" r="15"/>
                <circle className="progress-value" cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${transfer.phase === 'uploading' ? transfer.percent : 28} 100`}/></svg>
              {transfer.percent !== null && <span>{transfer.percent}</span>}
            </span> : <SendIcon size={30} color={canSend ? 'var(--accent-color)' : 'var(--text-secondary)'} />}
          </button>
        </div>

      </div>

      {overLimit && <p id="message-input-limit" className="message-input-limit" role="status">{t('message_list.text_limit')} ({characterCount} / {MESSAGE_TEXT_LIMIT})</p>}

      {tooManyImages && <p className="message-input-limit" role="status">{t('storage.image_selection_limit')}</p>}

      {toastErrorKey && <Toast variant="error" duration={toastErrorKey === 'storage.full' ? 6000 : undefined}
        message={t(toastErrorKey)} visible onClose={() => setToastErrorKey(undefined)} />}

      {limitReason && <PlanDialog reason={limitReason} onClose={() => setLimitReason(null)} />}

    </>
  );
};
