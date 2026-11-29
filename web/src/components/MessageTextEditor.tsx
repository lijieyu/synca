import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, MessageEditError, SessionExpiredError, type SyncaMessage } from '../api/client';
import { pasteRichList } from '../utils/richListMarkdown';
import { MESSAGE_TEXT_LIMIT, messageTextLength } from '../utils/messageText';
import { splitComposedRecord, editedRecordBody } from '../markdown/composedRecord';
import { Modal } from './Modal';

interface Props {
  message: SyncaMessage;
  onCancel: () => void;
  onSaved: (updated: SyncaMessage) => void;
}

/** Owned by the list, so polling, category changes and row reordering preserve the draft. */
export const MessageTextEditor: React.FC<Props> = ({ message, onCancel, onSaved }) => {
  const { t } = useTranslation();
  const [parts] = useState(() => splitComposedRecord(message.textContent ?? '', message.composedImageIds));
  const originalCaption = parts?.caption ?? message.textContent ?? '';
  const [draft, setDraft] = useState(originalCaption);
  const [errorMessage, setErrorMessage] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const saveInFlight = useRef(false);
  const inputId = React.useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const didPositionInitialCaret = useRef(false);
  useEffect(() => api.retainEditingDraft(() => setSessionExpired(true)), []);
  useEffect(() => {
    if (!isSaving && (errorMessage || sessionExpired)) inputRef.current?.focus();
  }, [isSaving, errorMessage, sessionExpired]);
  const hasChanges = draft !== originalCaption;
  const body = editedRecordBody(draft, parts);
  const characterCount = messageTextLength(body);
  const canSave = hasChanges && !isSaving && !sessionExpired && Boolean(body.trim()) && characterCount <= MESSAGE_TEXT_LIMIT;
  useEffect(() => {
    if (!hasChanges) return;
    const preserveDraft = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', preserveDraft);
    return () => window.removeEventListener('beforeunload', preserveDraft);
  }, [hasChanges]);
  const cancel = () => {
    if (saveInFlight.current) return;
    if (hasChanges) setConfirmDiscard(true);
    else onCancel();
  };
  const save = async () => {
    if (!canSave || saveInFlight.current) return;
    saveInFlight.current = true; setIsSaving(true); setErrorMessage('');
    try {
      const updated = await api.updateMessageText(message.id, body, message.updatedAt);
      onSaved(updated);
    } catch (error) {
      if (error instanceof SessionExpiredError) setSessionExpired(true);
      setErrorMessage(t(error instanceof SessionExpiredError ? 'message_edit.session_expired' : error instanceof MessageEditError
        ? error.code === 'message_edit_conflict' ? 'message_edit.conflict' : 'message_edit.unavailable'
        : 'message_edit.failed'));
    } finally { saveInFlight.current = false; setIsSaving(false); }
  };

  return <>
    <Modal title={t(parts?'scratch.caption_title':'message_edit.title')} message=""
      confirmText={t(isSaving ? 'message_edit.saving' : 'common.save')} cancelText={t('common.cancel')}
      onConfirm={() => void save()} onCancel={cancel} confirmDisabled={!canSave} cancelDisabled={isSaving}
      className="message-text-editor" closeDisabled={isSaving}>
      <textarea ref={inputRef} id={inputId} className="message-editor-input" value={draft} disabled={isSaving}
        onFocus={event => {
          if (didPositionInitialCaret.current) return;
          didPositionInitialCaret.current = true;
          const field = event.currentTarget;
          field.setSelectionRange(field.value.length, field.value.length);
          field.scrollTop = field.scrollHeight;
        }}
        onPaste={event => pasteRichList(event, setDraft)}
        onChange={event => setDraft(event.target.value)} data-initial-focus
        aria-label={t(parts?'scratch.caption':'message_edit.content')} aria-invalid={characterCount > MESSAGE_TEXT_LIMIT || undefined} aria-describedby={`${inputId}-count`}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault(); void save();
          }
        }} />
      {parts && <p className="message-editor-count">{t('scratch.caption_images',{count:parts.images.split(' ').length})}</p>}
      <p id={`${inputId}-count`} className={`message-editor-count${characterCount > MESSAGE_TEXT_LIMIT ? ' over-limit' : ''}`}>{characterCount} / {MESSAGE_TEXT_LIMIT}</p>
      {(sessionExpired || errorMessage) && <p className="message-editor-error" role="alert">{sessionExpired ? t('message_edit.session_expired') : errorMessage}</p>}
    </Modal>
    {confirmDiscard && <Modal title={t('message_edit.discard_title')} message=""
      confirmText={t('message_edit.discard')} cancelText={t('message_edit.keep')} destructive
      onConfirm={onCancel} onCancel={() => setConfirmDiscard(false)} />}
  </>;
};
