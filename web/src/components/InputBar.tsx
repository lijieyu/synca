import { createComposerDrafts } from '../utils/composerDrafts';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { api, DailyLimitError, StorageError } from '../api/client';
import { ImagePlus, Paperclip } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { pasteRichList } from '../utils/richListMarkdown';
import { MESSAGE_TEXT_LIMIT, messageTextLength } from '../utils/messageText';
import { Toast } from './Toast';
import { PlanDialog } from './PlanDialog';
import { useAuth } from '../contexts/AuthContext';

interface Props {
  isCollected?: boolean;
  onSent: () => void;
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

export const InputBar: React.FC<Props> = ({ onSent, categoryId, isCollected = false, scopeId, availableScopeIds, fallbackScopeId, focusRequest = 0 }) => {
  const { accessStatus } = useAuth();
  const uploadController = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [retryAttachment, setRetryAttachment] = useState<{ file: File; image: boolean; categoryId?: string | null; isCollected: boolean } | null>(null);
  useEffect(() => () => uploadController.current?.abort(), []);
  const [drafts] = useState(() => createComposerDrafts());
  const scope = scopeId ?? categoryId ?? 'default';
  const { text } = React.useSyncExternalStore(drafts.subscribe, () => drafts.get(scope));
  const characterCount = messageTextLength(text);
  const overLimit = characterCount > MESSAGE_TEXT_LIMIT;
  const [isSending, setIsSending] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [showToast, setShowToast] = useState(false);
  const [limitReason, setLimitReason] = useState<'upload' | 'quota' | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const transferStatusRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();

  const supportedImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif']);
  const maxDocumentSize = 200 * 1024 * 1024;
  useEffect(() => {
    textareaRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (focusRequest > 0) textareaRef.current?.focus({ preventScroll: true });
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
      drafts.recoverScopes(availableScopeIds, fallbackScopeId, previousScope.current);
    }
    previousScope.current = scope;
  }, [drafts, scope, availableScopeIds, fallbackScopeId, isSending]);

  React.useLayoutEffect(() => {
    const draft = drafts.get(scope);
    textareaRef.current?.setSelectionRange(draft.start, draft.end, draft.direction);
  }, [drafts, scope, text]);
  React.useLayoutEffect(autoGrow, [text, scope, autoGrow]);

  const rememberDraft = (field: HTMLTextAreaElement) => {
    drafts.set(scope, field.value, field.selectionStart, field.selectionEnd, field.selectionDirection);
  };

  const keepAttachmentFocus = () => {
    const active = document.activeElement;
    if (active === imageInputRef.current || active === documentInputRef.current || transferStatusRef.current?.contains(active)) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  };

  const handleSendText = async () => {
    const trimmed = text.trim();
    if (!trimmed || isSending || overLimit) return;

    // Move focus before disabling the send button. The read-only editor can keep it
    // during the request, leaving subsequent navigation in control.
    textareaRef.current?.focus({ preventScroll: true });
    setIsSending(true);
    try {
      await api.sendTextMessage(trimmed, categoryId, isCollected);
      if (drafts.get(scope).text === text) drafts.set(scope, '', 0, 0);
      onSent();
    } catch (e) {
      console.error(e);
      if (e instanceof DailyLimitError) {
        setLimitReason('quota');
      } else {
        setToastMsg(t('storage.text_send_failed'));
        setShowToast(true);
      }
    }
    setIsSending(false);
  };

  const sendAttachment = async (file: File, image: boolean, targetCategoryId = categoryId, targetCollection = isCollected) => {
    if (isSending) return;
    if (!image && !accessStatus?.isUnlimited) { setRetryAttachment({ file, image, categoryId: targetCategoryId ?? null, isCollected: targetCollection }); setLimitReason('upload'); return; }
    if (file.size > (image ? 50 * 1024 * 1024 : maxDocumentSize)) {
      setToastMsg(t(image ? 'storage.image_too_large' : 'message_file.error_too_large')); setShowToast(true); return;
    }
    const controller = new AbortController();
    uploadController.current = controller;
    keepAttachmentFocus();
    setRetryAttachment(null);
    setProgress(0);
    setIsSending(true);
    try {
      const options = { signal: controller.signal, onProgress: setProgress, isCollected: targetCollection };
      if (image) await api.sendImageMessage(file, targetCategoryId, options);
      else await api.sendFileMessage(file, targetCategoryId, options);
      onSent();
    } catch (error) {
      setRetryAttachment({ file, image, categoryId: targetCategoryId ?? null, isCollected: targetCollection });
      if (error instanceof DailyLimitError) setLimitReason('quota');
      else if (error instanceof StorageError && error.code === 'file_upload_requires_paid') setLimitReason('upload');
      else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setToastMsg(t(error instanceof StorageError && error.code === 'storage_limit_reached' ? 'storage.full' : image ? 'storage.image_send_failed' : 'storage.file_send_failed'));
        setShowToast(true);
      }
    } finally {
      uploadController.current = null;
      keepAttachmentFocus();
      setProgress(null);
      setIsSending(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
      if (documentInputRef.current) documentInputRef.current.value = '';
    }
  };
  const sendImage = (file: File) => sendAttachment(file, true);
  const sendFile = (file: File) => sendAttachment(file, false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      await sendImage(file);
    }
  };

  const handleDocumentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      if (supportedImageMimeTypes.has(file.type)) {
        await sendImage(file);
      } else {
        await sendFile(file);
      }
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isSending) return;
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (supportedImageMimeTypes.has(items[i].type)) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          await sendImage(file);
          return;
        }
      }
    }

    const files = Array.from(e.clipboardData.files);
    const supportedFile = files.find((file) => !supportedImageMimeTypes.has(file.type));
    if (supportedFile) {
      e.preventDefault();
      await sendFile(supportedFile);
      return;
    }
    const input = e.currentTarget;
    pasteRichList(e, value => {
      const caret = input.selectionEnd + value.length - input.value.length;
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
      drafts.set(scope, newText, start + 1, start + 1);
      requestAnimationFrame(() => {
        if (el !== textareaRef.current || el.dataset.scope !== scope || el.value !== newText) return;
        el.setSelectionRange(start + 1, start + 1);
        if (el.scrollHeight > 160) el.scrollTop = el.scrollHeight;
      });
    }
  };

  return (
    <>
      <div className="input-bar">
        <div className="input-shell">
          <div className="photo-upload">
            <ImagePlus size={24} />
            <input
              type="file"
              accept="image/*"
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

          <button
            className="send-btn"
            aria-label={t('common.send')}
            onClick={handleSendText}
            disabled={!text.trim() || isSending || overLimit}
          >
            <SendIcon size={30} color={text.trim() && !isSending && !overLimit ? 'var(--accent-color)' : 'var(--text-secondary)'} />
          </button>
        </div>
      </div>

      {overLimit && <p id="message-input-limit" className="message-input-limit" role="status">{t('message_list.text_limit')} ({characterCount} / {MESSAGE_TEXT_LIMIT})</p>}

      {(progress !== null || (retryAttachment && !isSending)) && <div className="transfer-status" ref={transferStatusRef} aria-live="polite">
        {progress !== null && <div className="transfer-progress">
          <progress value={progress} max={1} aria-label={t('storage.uploading')} />
          <span>{Math.round(progress * 100)}%</span>
          <button onClick={() => uploadController.current?.abort()}>{t('common.cancel')}</button>
        </div>}
        {retryAttachment && !isSending && <div className="transfer-progress">
          <span>{t('storage.retry_hint')}</span>
          <button onClick={() => void sendAttachment(retryAttachment.file, retryAttachment.image, retryAttachment.categoryId, retryAttachment.isCollected)}>{t('storage.retry')}</button>
          <button onClick={() => { keepAttachmentFocus(); setRetryAttachment(null); }}>{t('common.cancel')}</button>
        </div>}
      </div>}
      <Toast variant="error" duration={6000} message={toastMsg} visible={showToast} onClose={() => setShowToast(false)} />

      {limitReason && <PlanDialog reason={limitReason} onClose={() => setLimitReason(null)} />}

    </>
  );
};
