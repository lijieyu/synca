import {Due,ScheduleContext,useLabels} from './Schedule';
import {imageContextAttachment,openImagePreview} from '../utils/imagePreview';
import { formatMessageTime } from '../utils/messageTime';
import { LockKeyhole } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, MessageEditError, StorageError, type MessageCategory, type SyncaMessage } from '../api/client';
import { Check, Copy, Download, FileArchive, FileSpreadsheet, FileText, FileType2, Presentation, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Modal } from './Modal';
import { Toast } from './Toast';
import { CategoryAssignmentMenu } from './CategoryAssignmentMenu';
import { MessageMarkdown } from './MessageMarkdown';
import { observeFeed } from '../utils/feedViewport';
import { OwnedMarkdownImage, ProtectedMarkdownImage } from './MarkdownImage';
import { toggleMarkdownTask } from '../markdown/parse';
import { ExpandableMessageText } from './ExpandableMessageText';
import type { RecordMenuItem, RecordMenuOptions } from './SettingsPanel';
import { copyOwnedMarkdownImage, copyProtectedImage, copyText } from '../utils/clipboard';
import {classifyRecordCopy} from '../utils/imageCopyPolicy';
import { RecordContextMenu, type RecordContextMenuState } from './RecordContextMenu';

interface Props {
  agenda?: boolean;
  showsSeparator?: boolean;
  message: SyncaMessage;
  categories: MessageCategory[];
  onUpdate: () => void;
  onTextSaved: (message: SyncaMessage) => void;
  onCollected: (message: SyncaMessage) => void;
  onRemoveFocus: (row: HTMLDivElement) => void;
  onEdit: (message: SyncaMessage) => void;
}

const CheckCircleFill = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10" fill={color} />
    <path d="M8 12L11 15L16 9" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CheckCircleOutline = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
    <path d="M8 12L11 15L16 9" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const MessageBubble: React.FC<Props> = React.memo(({ agenda = false, message, categories, onUpdate, onEdit, onTextSaved, onCollected, onRemoveFocus, showsSeparator = true }) => {
  const schedule=React.useContext(ScheduleContext);
  const label=useLabels();
  const rowRef = useRef<HTMLDivElement>(null);
  const hasImages = message.type === 'image' || !!message.composedImageIds?.length;
  const [loadImages, setLoadImages] = useState(false);
  useEffect(() => {
    if (!hasImages || loadImages || !rowRef.current) return;
    const stop = observeFeed(rowRef.current, entry => {
      if (entry.isIntersecting) setLoadImages(true);
    });
    if (!stop) setLoadImages(true);
    return stop;
  }, [hasImages, loadImages]);
  const [actionError, setActionError] = useState('');
  const recordCopy=useMemo(()=>classifyRecordCopy(message.textContent??'',message.composedImageIds),[message.textContent,message.composedImageIds]);
  const multiImageCopy=message.type==='text'&&recordCopy.kind==='multiple-images';
  const canEditText = message.type === 'text' && !message.isDeleted && !message.imagePath && !message.imageUrl && !message.filePath && !message.fileUrl;
  const [copied, setCopied] = useState(false);
  const [isCopying, setIsCopying] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const [attachmentExpired, setAttachmentExpired] = useState(false);
  const expired = attachmentExpired || message.attachmentExpired || Boolean(message.attachmentExpiresAt && Date.parse(message.attachmentExpiresAt) <= Date.now());
  const [isProcessing, setIsProcessing] = useState(false);
  const [fileAction, setFileAction] = useState<'open' | 'download' | null>(null);
  const [deletion, setDeletion] = useState<{id:string;revision:string;token:string|null}>();
  // Sync can replace the row while confirmation is open.
  const confirmDelete = () => setDeletion({id:message.id,revision:message.updatedAt,token:localStorage.getItem('authToken')});
  const [browserMenu, setBrowserMenu] = useState<RecordContextMenuState | null>(null);
  const { t, i18n } = useTranslation();
  const reportError = (error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const expired = error instanceof StorageError && error.code === 'attachment_expired';
    if (expired) setAttachmentExpired(true);
    setActionError(expired ? 'storage.expired' : 'storage.action_failed');
  };
  const openPreview = (objectUrl: string, previewWindow: Window | null) => {
    if (previewWindow) previewWindow.location.href = objectUrl;
    else window.open(objectUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  };
  const fileExtension = useMemo(() => {
    if (!message.fileName) return '';
    const ext = message.fileName.split('.').pop();
    return ext ? ext.toUpperCase() : '';
  }, [message.fileName]);

  const fileIcon = useMemo(() => {
    const ext = fileExtension.toLowerCase();
    if (ext === 'pdf' || ext === 'txt' || ext === 'md') return <FileText size={22} />;
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return <FileSpreadsheet size={22} />;
    if (ext === 'ppt' || ext === 'pptx') return <Presentation size={22} />;
    if (ext === 'zip') return <FileArchive size={22} />;
    return <FileType2 size={22} />;
  }, [fileExtension]);

  const taskInFlight = useRef(false);
  const toggleTask = async (offset: number) => {
    const source = message.textContent;
    if (!canEditText || isProcessing || taskInFlight.current || !source) return;
    const text = toggleMarkdownTask(source, offset);
    if (text === null) return;
    taskInFlight.current = true;
    setIsProcessing(true);
    setActionError('');
    try {
      onTextSaved(await api.updateMessageText(message.id, text, message.updatedAt));
    } catch (error) {
      if (error instanceof MessageEditError) {
        setActionError(error.code === 'message_edit_conflict' ? 'message_task.conflict' : 'message_task.unavailable');
        onUpdate();
      } else {
        setActionError('message_task.failed');
      }
    } finally {
      taskInFlight.current = false;
      setIsProcessing(false);
    }
  };

  const handleCollect = async () => {
    if (isProcessing || expired || message.collectedAt) return;
    const row = rowRef.current;
    if (row?.contains(document.activeElement)) row.focus({ preventScroll: true });
    setActionError('');
    setIsProcessing(true);
    try {
      const updated = await api.collectMessage(message.id, message.updatedAt);
      if (row) onRemoveFocus(row);
      onCollected(updated);
    }
    catch (error) {
      if (error instanceof MessageEditError) {
        setActionError(error.code === 'message_edit_conflict' ? 'message_task.conflict' : 'message_task.unavailable');
        onUpdate();
      } else reportError(error);
    }
    finally { setIsProcessing(false); }
  };
  const handleClear = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      await api.setMessageCompletion(message.id, !message.isCleared);
      onUpdate();
    } catch (e) {
      reportError(e);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCopy = async () => {
    if (isCopying || isProcessing || multiImageCopy || (message.type === 'image' && expired)) return;
    setIsCopying(true); setCopied(false); setActionError('');
    try {
      if (message.type === 'text') {
        if(recordCopy.kind==='text')await copyText(recordCopy.text);
        else if(recordCopy.kind==='image')await copyOwnedMarkdownImage(recordCopy.id);
        else return;
      }
      else if (message.type === 'image' && message.imageUrl) await copyProtectedImage(message.imageUrl, message.attachmentExpiresAt);
      else return;
      setCopied(true);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (error instanceof StorageError && error.code === 'attachment_expired') reportError(error);
      else setActionError(message.type === 'image'||recordCopy.kind==='image' ? 'message_bubble.copy_image_failed' : 'message_bubble.copy_failed');
    } finally { setIsCopying(false); }
  };

  const handleDelete = async () => {
    if (!deletion || isProcessing) return;
    const row = rowRef.current;
    row?.focus({ preventScroll: true });
    setDeletion(undefined);
    setIsProcessing(true);
    try {
      await api.deleteMessage(deletion.id,deletion.revision,deletion.token);
      if (row) onRemoveFocus(row);
      onUpdate();
    } catch (e) {
      if (e instanceof MessageEditError) {
        setActionError(e.code === 'message_edit_conflict' ? 'message_task.conflict' : 'message_task.unavailable');
        onUpdate();
      } else reportError(e);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileOpen = async () => {
    if (expired || !message.fileUrl || isProcessing) return;
    const previewWindow = window.open('', '_blank');
    if (previewWindow) {
      previewWindow.opener = null;
    }
    setIsProcessing(true);
    setFileAction('open');
    try {
      const objectUrl = await api.openProtectedFile(message.fileUrl, message.attachmentExpiresAt);
      openPreview(objectUrl, previewWindow);
    } catch (e) {
      previewWindow?.close();
      reportError(e);
    } finally {
      setFileAction(null);
      setIsProcessing(false);
    }
  };

  const handleFileDownload = async (event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (expired || !message.fileUrl || isProcessing) return;
    setIsProcessing(true);
    setFileAction('download');
    try {
      await api.downloadProtectedFile(message.fileUrl, message.fileName, message.attachmentExpiresAt);
    } catch (e) {
      reportError(e);
    } finally {
      setFileAction(null);
      setIsProcessing(false);
    }
  };

  const handleCategoryChange = async (categoryId: string) => {
    if (isProcessing || categoryId === message.categoryId) return;
    setIsProcessing(true);
    try {
      await api.updateMessageCategoryAssignment(message.id, categoryId);
      onUpdate();
    } catch (e) {
      reportError(e);
    } finally {
      setIsProcessing(false);
    }
  };

  const openRecordMenu = async (event: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>) => {
    const nativeAttachmentAction = window.syncaDesktop?.attachmentAction;
    const target = event.target;
    const row = event.currentTarget;
    if (!(target instanceof Element) || !row.contains(target) ||
      target.closest('input:not([type=checkbox]), textarea, [contenteditable]:not([contenteditable=false])') ||
      ('key' in event && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229))) return;
    event.preventDefault();
    event.stopPropagation();
    const selection = window.getSelection();
    const hasSelection = Boolean(selection && !selection.isCollapsed && selection.rangeCount && selection.getRangeAt(0).intersectsNode(row));
    const href = target.closest<HTMLAnchorElement>('a[href]')?.href;
    const link = href && /^(?:https?:\/\/|mailto:|tel:)/i.test(href) ? href : undefined;
    const items: (RecordMenuItem | null)[] = [];
    if (hasSelection) items.push({id: 'copySelection', label: t('desktop_menu.copy_selection')});
    if (link) items.push({id: 'openLink', label: t('desktop_menu.open_link')}, {id: 'copyLink', label: t('desktop_menu.copy_link')});
    if (items.length) items.push(null);
    const imageAttachment=imageContextAttachment(target) ?? (
      message.type === 'text' && recordCopy.kind === 'image'
        ? (() => { const image = row.querySelector('[data-preview-url]'); return image ? imageContextAttachment(image) : undefined; })()
        : undefined);
    const url = message.type === 'image' ? message.imageUrl : message.fileUrl;
    const attachment = imageAttachment??(!expired && url && message.type !== 'text' ? {
      url, name: message.fileName || url.split('/').pop() || 'attachment', kind: message.type, expiresAt: message.attachmentExpiresAt,
    } : undefined);
    const enabled = !isProcessing;
    if (canEditText) items.push({id: 'edit', label: t('message_edit.title'), enabled});
    if(imageAttachment)items.push({id:'copyImage',label:t('image_preview.copy'),enabled:enabled&&!isCopying});
    else if (message.type === 'text' || attachment?.kind === 'image') items.push({id: 'copyRecord',
      label: t(multiImageCopy?'message_bubble.copy_images_individually':message.type === 'text' && hasSelection ? 'desktop_menu.copy_record' : 'common.copy'), enabled: enabled && !isCopying&&!multiImageCopy});
    if (attachment) {
      if (nativeAttachmentAction) {
        items.push({id: 'save', label: t(attachment.kind === 'image' ? 'image_preview.save' : 'common.save'), enabled},
          {id: 'saveAs', label: t('message_bubble.save_as'), enabled},
          {id: 'reveal', label: t(window.syncaDesktop?.platform === 'macOS' ? 'message_bubble.show_in_finder' : 'desktop_menu.show_folder'), enabled});
        if (attachment.kind === 'image' && window.syncaDesktop?.platform === 'macOS') items.push({id: 'preview', label: t('message_bubble.open_with_preview'), enabled});
        else items.push({id: 'openAttachment', label: t('desktop_menu.open_attachment'), enabled});
      } else {
        items.push({id: 'save', label: t(attachment.kind === 'image' ? 'image_preview.save' : 'common.save'), enabled},
          {id: 'openAttachment', label: t('desktop_menu.open_attachment'), enabled});
      }
    }
    if (items.length && items.at(-1) !== null) items.push(null);
    if (schedule?.c&&!message.collectedAt&&!message.isCleared) items.push({id:'deadline',label:label('due'),enabled});
    if (!message.collectedAt) items.push({id: 'collect', label: t('collections.move'), enabled: enabled && !expired});
    if (!message.collectedAt) items.push({id: 'complete', label: t(message.isCleared ? 'storage.mark_incomplete' : 'storage.mark_complete'), enabled});
    if (categories.length) items.push({id: 'category', label: t('storage.message_category'), enabled, options: categories.map(category => ({
      id: category.id, label: category.isDefault ? t('message_category.default_badge') : category.name, checked: category.id === message.categoryId,color:category.color,colorHex:category.colorHex,
    }))});
    items.push(null, {id: 'delete', label: t('common.delete'), enabled});
    const bounds = target.getBoundingClientRect();
    const options: RecordMenuOptions = {items, attachment, link,
      text: message.type === 'text'&&recordCopy.kind==='text' ? recordCopy.text : undefined,
      selection: hasSelection ? selection?.toString() : undefined,
      x: 'clientX' in event ? event.clientX : bounds.left + 8, y: 'clientY' in event ? event.clientY : bounds.top + 8};
    const active = document.activeElement;
    setBrowserMenu({ options, trigger: active instanceof HTMLElement && row.contains(active) ? active : row });
  };

  const runRecordAction = async (action: string, { attachment, link, selection }: RecordMenuOptions) => {
    try {
      if(action==='deadline')rowRef.current?.querySelector<HTMLButtonElement>('.due-chip')?.click();
      else if (action === 'edit') onEdit(message);
      else if (action === 'copied') setCopied(true);
      else if (action === 'copyRecord') await handleCopy();
      else if(action==='copyImage'&&attachment?.kind==='image'){await copyProtectedImage(attachment.url,attachment.expiresAt);setCopied(true);}
      else if (action === 'copySelection' || action === 'copyLink') {
        const value = action === 'copySelection' ? selection : link;
        if (!value) return;
        try { await copyText(value); setCopied(true); }
        catch { setActionError('message_bubble.copy_failed'); }
      } else if (action === 'openLink' && link) {
        window.open(link, '_blank', 'noopener,noreferrer');
      } else if (action === 'openAttachment' && attachment) {
        if (attachment.kind === 'file') await handleFileOpen();
        else await openImagePreview(attachment.url,attachment.expiresAt);
      } else if (action === 'collect') await handleCollect();
      else if (action === 'complete') await handleClear();
      else if (action === 'delete') confirmDelete();
      else if (action === 'save' && attachment) {
        if (attachment.kind === 'file') await handleFileDownload();
        else await api.downloadProtectedFile(attachment.url, attachment.name, attachment.expiresAt);
      } else if ((action === 'preview' || action === 'saveAs' || action === 'reveal') && attachment) {
        await window.syncaDesktop?.attachmentAction?.(action, attachment);
      } else if (action.startsWith('category:')) {
        const id = action.slice('category:'.length);
        if (categories.some(category => category.id === id)) await handleCategoryChange(id);
      }
    } catch (error) { reportError(error); }
  };

  const formatFileSize = (bytes: number | null) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const canSchedule = !message.collectedAt && !message.isCleared;
  const deadlineButton = canSchedule && (
    <Due disabled={isProcessing} value={message.deadline} save={async d => {
      await api.setDeadline(message, d);
      onUpdate();
    }} />
  );
  return (
    <>
      <div ref={rowRef} data-message-id={message.id} tabIndex={-1}
        data-record-in-use={!!(deletion || browserMenu || fileAction || isProcessing || isCopying || actionError) || undefined}
        onContextMenu={openRecordMenu}
        onKeyDown={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) void openRecordMenu(event); }}
        className={`message-bubble ${message.isCleared && !message.collectedAt ? 'cleared' : ''} ${showsSeparator ? '' : 'message-bubble-last'}`}>
        {message.type !== 'text' && expired && <p className="attachment-expiry">{t('storage.expired')}</p>}
        {message.type === 'text' && (
          <ExpandableMessageText text={message.textContent ?? ''}>
            <MessageMarkdown text={message.textContent ?? ''} composedImageIds={message.composedImageIds} taskLabel={t('message_task.label')}
              renderOwnedImage={node => <OwnedMarkdownImage node={node} defer={hasImages && !loadImages}/>}
              taskPending={isProcessing} onTaskToggle={canEditText ? toggleTask : undefined} />
          </ExpandableMessageText>
        )}
        
        {!expired && message.type === 'image' && message.imageUrl && (
          <ProtectedMarkdownImage asset={message} defer={!loadImages} alt={t('storage.shared_image')}/>
        )}

        {!expired && message.type === 'file' && (
          <button className="file-card" onClick={handleFileOpen} disabled={isProcessing}>
            <div className="file-card-icon">{fileIcon}</div>
            <div className="file-card-meta">
              <div className="file-card-name">{message.fileName ?? t('storage.shared_file')}</div>
              <div className="file-card-detail">
                {fileExtension && <span>{fileExtension}</span>}
                {message.fileSize != null && <span>{formatFileSize(message.fileSize)}</span>}
                {fileAction === 'open' && <span>{t('common.opening', 'Opening...')}</span>}
              </div>
            </div>
          </button>
        )}

        <div className="message-header">
          <div className="message-metadata" data-agenda={agenda || undefined}>
            {message.categoryName && (
              <CategoryAssignmentMenu categories={categories} categoryId={message.categoryId} disabled={isProcessing} onChange={handleCategoryChange} />
            )}
            {!agenda && !(canSchedule && message.deadline) && (
              <span className="message-created">{formatMessageTime(message.createdAt, i18n.language, t('message.date.yesterday'))}</span>
            )}
            {deadlineButton}
            {message.type !== 'text' && !expired && message.attachmentExpiresAt && (
              <span className="attachment-expiry">{t('storage.expires')}: <time dateTime={message.attachmentExpiresAt}>{new Date(message.attachmentExpiresAt).toLocaleString(i18n.language)}</time></span>
            )}
          </div>
          
          <div className="actions">
            {canEditText && <button className="action-btn" onClick={() => onEdit(message)} disabled={isProcessing}
              title={t('message_edit.title')} aria-label={t('message_edit.title')}><Pencil size={16} aria-hidden="true" /></button>}
            {!expired && message.type === 'file' && (
              <button className="action-btn" onClick={handleFileDownload} disabled={isProcessing} title={t('common.save', 'Save')}>
                {fileAction === 'download' ? <span className="action-spinner" aria-hidden="true" /> : <Download size={16} />}
              </button>
            )}
            {(message.type === 'text' || (message.type === 'image' && !expired && message.imageUrl)) && (
              <button className={`action-btn message-copy${copied ? ' is-copied' : ''}`} onClick={() => void handleCopy()} disabled={isProcessing || isCopying || multiImageCopy}
                title={t(multiImageCopy?'message_bubble.copy_images_individually':copied ? 'message_bubble.copied' : 'common.copy')} aria-label={t(multiImageCopy?'message_bubble.copy_images_individually':copied ? 'message_bubble.copied' : 'common.copy')} aria-busy={isCopying}>
                {isCopying ? <span className="action-spinner" aria-hidden="true" /> : copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              </button>
            )}
            <button className="action-btn" onClick={confirmDelete} disabled={isProcessing} title={t('common.delete', 'Delete')}>
              <Trash2 size={16} />
            </button>
            {!message.collectedAt && <button className="action-btn" onClick={handleCollect} disabled={isProcessing || expired} title={t('collections.move')} aria-label={t('collections.move')}><LockKeyhole size={16} aria-hidden="true"/></button>}
            {!message.collectedAt && <button
              className={`action-btn ${message.isCleared ? 'cleared-icon' : ''}`} 
              aria-label={t(message.isCleared ? 'storage.mark_incomplete' : 'storage.mark_complete')}
              onClick={handleClear} 
              disabled={isProcessing}
            >
              {message.isCleared ? (
                <CheckCircleFill size={18} color="var(--cleared-icon-color)" />
              ) : (
                <CheckCircleOutline size={18} color="var(--text-secondary)" />
              )}
            </button>}
          </div>
        </div>
      </div>

      <span className="copy-announcement" role="status">{copied ? t('message_bubble.copied') : ''}</span>
      {actionError && <Toast variant="error"
        duration={actionError === 'message_task.conflict' || actionError === 'message_bubble.copy_image_failed' ? 6000 : undefined}
        message={t(actionError)} visible onClose={() => setActionError('')} />}
      {browserMenu && <RecordContextMenu state={browserMenu} onClose={() => setBrowserMenu(null)}
        onAction={(action, options) => { void runRecordAction(action, options); }} />}
      {deletion && (
        <Modal
          title={t('message_bubble.delete_confirm_title', 'Confirm Delete')}
          message={t('message_bubble.delete_confirm_message', 'This will permanently delete this record from the cloud and cannot be undone.').replace('%@', '')}
          confirmText={t('common.delete', 'Delete')}
          cancelText={t('common.cancel', 'Cancel')}
          onConfirm={handleDelete}
          onCancel={() => setDeletion(undefined)}
          destructive
        />
      )}
    </>
  );
});
