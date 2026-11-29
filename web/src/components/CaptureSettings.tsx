import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { shortcutInput } from '../hooks/useAppShortcuts';
import { ignoresShortcutInput, shortcutAccelerator, shortcutForKey } from '../utils/appShortcuts';

export function CaptureSettings() {
  const { t } = useTranslation();
  const desktop = window.syncaDesktop;
  const mac = desktop?.platform === 'macOS';
  const defaultShortcut = mac ? 'Alt+Q' : 'CommandOrControl+Shift+A';
  const [shortcut, setShortcut] = useState(defaultShortcut);
  const [error, setError] = useState<'app' | 'unavailable'>();
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const errorRef = useRef<HTMLSpanElement>(null);
  const session = useRef<{ ready: boolean } | null>(null);
  const recordNative = desktop?.shortcutRecord;
  const stop = useCallback(() => {
    if (!session.current) return;
    session.current = null;
    setRecording(false);
    void recordNative?.('capture', false).catch(() => setError('unavailable'));
  }, [recordNative]);
  useEffect(() => {
    let live = true;
    void desktop?.captureSettings?.().then(value => {
      if (live) { setShortcut(value.shortcut); setError(value.conflict === 'app' ? 'app' : value.error ? 'unavailable' : undefined); }
    }).catch(() => { if (live) setError('unavailable'); });
    let unsubscribe: (() => void) | undefined;
    try {
      if (recordNative) unsubscribe = desktop?.subscribe('shortcut-capture-current', () => {
        if (session.current) { setError(undefined); stop(); }
      });
    } catch { /* Older bridges may not expose this completion event. */ }
    window.addEventListener('blur', stop);
    return () => { live = false; unsubscribe?.(); window.removeEventListener('blur', stop); stop(); };
  }, [desktop, stop, recordNative]);
  useEffect(() => {
    if (error && recording) errorRef.current?.scrollIntoView({block:'nearest'});
  }, [error, recording]);
  if (!desktop?.captureShortcut) return null;

  async function begin() {
    if (session.current) { stop(); return; }
    if (!recordNative || busy) return;
    const next = { ready: false };
    session.current = next;
    setRecording(true);
    setError(undefined);
    try { await recordNative('capture', true); next.ready = true; }
    catch { if (session.current === next) { stop(); setError('unavailable'); } }
  }
  async function save(value: string) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await desktop!.captureShortcut!(value);
      setShortcut(result.shortcut);
      setError(result.conflict === 'app' ? 'app' : result.error ? 'unavailable' : undefined);
      if (!result.error) stop();
    } catch { setError('unavailable'); }
    finally { setBusy(false); }
  }
  const display = shortcut.replace('CommandOrControl', mac ? 'Command' : 'Control').split('+')
    .map(part => ({ Command: mac ? '⌘' : 'Meta', Control: mac ? '⌃' : 'Ctrl', Alt: mac ? '⌥' : 'Alt', Shift: mac ? '⇧' : 'Shift' }[part] || part));
  return <div className="settings-shortcut-row capture-shortcut-row">
    <dt>{t('capture.title')}</dt><dd>
      {recordNative ? <button type="button" className="shortcut-record-button shortcut-keys" data-capture-shortcut
        data-recording-shortcut={recording || undefined} aria-pressed={recording} aria-disabled={busy || undefined}
        aria-label={t('shortcuts.change_label', { action: t('capture.title'), keys: shortcut })}
        title={t('capture.help')} onClick={event => { event.currentTarget.focus(); void begin(); }} onBlur={stop}
        onKeyDown={event => {
          if (!session.current) return;
          const input = shortcutInput(event.nativeEvent);
          if (ignoresShortcutInput(input) || event.key === 'Tab' && !input.control && !input.meta && !input.alt) return;
          event.preventDefault(); event.stopPropagation();
          if (input.repeat || busy) return;
          if (event.key === 'Escape') { stop(); return; }
          if (!session.current.ready || !(input.meta || input.control || input.alt)) return;
          const chord = shortcutForKey(input);
          if (!/\+(?:Key[A-Z]|Digit[0-9])$/.test(chord)) return;
          void save(shortcutAccelerator(chord, mac ? 'mac' : 'windows')!.replace('Meta+', 'Super+'));
        }}>{recording ? t('shortcuts.listening') : display.map((part, index) => <kbd key={index} aria-hidden="true">{part}</kbd>)}</button> : <span className="shortcut-keys" aria-label={shortcut}>{display.map((part,index) => <kbd key={index} aria-hidden="true">{part}</kbd>)}</span>}
      {recordNative && shortcut !== defaultShortcut && <button type="button" className="shortcut-remove-button" aria-disabled={busy || undefined}
        aria-label={t('shortcuts.reset_label', { action: t('capture.title') })}
        onClick={() => { if (!busy) { stop(); void save(defaultShortcut); } }}><RotateCcw size={14} aria-hidden="true" /></button>}
      {error && <span ref={errorRef} className="capture-shortcut-error" role="alert">{t(error === 'app' ? 'capture.app_conflict' : 'capture.conflict')}</span>}
      {recording && <span className="capture-shortcut-help" role="status">{t('shortcuts.recording', { action: t('capture.title') })}</span>}
    </dd>
  </div>;
}
