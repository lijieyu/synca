import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shortcutInput } from '../hooks/useAppShortcuts';
import { ignoresShortcutInput, shortcutAccelerator, shortcutForKey } from '../utils/appShortcuts';

export function CaptureSettings() {
  const { t } = useTranslation();
  const desktop = window.syncaDesktop;
  const recordNative = desktop?.shortcutRecord;
  const mac = desktop?.platform === 'macOS';
  const [shortcut, setShortcut] = useState('CommandOrControl+Shift+A');
  const [error, setError] = useState<'app' | 'unavailable'>();
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const session = useRef<{ ready: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    void desktop?.captureSettings?.().then(value => {
      if (!live) return;
      setShortcut(value.shortcut);
      setError(value.error ? 'unavailable' : undefined);
    }).catch(() => { if (live) setError('unavailable'); });
    return () => { live = false; };
  }, [desktop]);

  const begin = useCallback(() => {
    if (session.current) return;
    const active = { ready: !recordNative };
    session.current = active;
    setFocused(true);
    void recordNative?.('capture', true).then(() => { active.ready = true; }).catch(() => {
      if (session.current === active) setError('unavailable');
    });
  }, [recordNative]);

  const end = useCallback(() => {
    if (!session.current) return;
    session.current = null;
    setFocused(false);
    void recordNative?.('capture', false).catch(() => {});
  }, [recordNative]);

  useEffect(() => {
    const refocus = () => { if (document.activeElement === inputRef.current) begin(); };
    window.addEventListener('focus', refocus);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('focus', refocus);
      window.removeEventListener('blur', end);
      if (session.current) {
        session.current = null;
        void recordNative?.('capture', false).catch(() => {});
      }
    };
  }, [begin, end, recordNative]);

  if (!desktop?.captureShortcut) return null;

  const key = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const input = shortcutInput(event.nativeEvent);
    if (ignoresShortcutInput(input) || event.key === 'Tab' && !input.control && !input.meta && !input.alt) return;
    event.preventDefault();
    event.stopPropagation();
    if (input.repeat) return;
    if (event.key === 'Escape') {
      event.currentTarget.blur();
      return;
    }
    if (busy || !session.current?.ready || !(input.meta || input.control || input.alt)) return;
    const chord = shortcutForKey(input);
    if (!/\+(?:Key[A-Z]|Digit[0-9])$/.test(chord)) return;
    const value = shortcutAccelerator(chord, mac ? 'mac' : 'windows')!.replace('Meta+', 'Super+');
    setBusy(true);
    void desktop.captureShortcut!(value).then(result => {
      setShortcut(result.shortcut);
      setError(result.conflict === 'app' ? 'app' : result.error ? 'unavailable' : undefined);
    }).catch(() => setError('unavailable')).finally(() => setBusy(false));
  };

  return <>
    <h3>{t('capture.title')}</h3>
    <div className="settings-pref-group">
      <label>{t('capture.shortcut')}<input ref={inputRef}
        value={shortcut.replace('CommandOrControl', mac ? 'Command' : 'Control')}
        onFocus={begin} onBlur={end} onKeyDown={key} readOnly data-recording-shortcut={focused || undefined}
        aria-label={t('capture.shortcut')} aria-describedby="capture-shortcut-help" aria-busy={busy || undefined}/></label>
      <p id="capture-shortcut-help">{t('capture.help')}</p>
      {error && <p role="alert">{t(error === 'app' ? 'capture.app_conflict' : 'capture.conflict')}</p>}
      <div className="desk-row"><span>{t('capture.description')}</span><button onClick={() => void desktop.captureStart?.()}>{t('capture.start')}</button></div>
    </div>
  </>;
}
