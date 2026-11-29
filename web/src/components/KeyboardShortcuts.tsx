import { CaptureSettings } from './CaptureSettings';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shortcutInput, useShortcutPreferences } from '../hooks/useAppShortcuts';
import { captureShortcutChord, ignoresShortcutInput, defaultShortcuts, shortcutAria, shortcutCommands, shortcutForKey, shortcutLabels } from '../utils/appShortcuts';
import type { ShortcutCommand, ShortcutError } from '../utils/appShortcuts';

const labels = {
  search: 'shortcuts.search', sync: 'shortcuts.sync', settings: 'preferences.title',
  'clear-completed': 'message_list.clear_completed',
};
type Recording = { action: ShortcutCommand; ready: boolean };

export function KeyboardShortcuts() {
  const { t } = useTranslation();
  const { config, availability, updateShortcut, resetShortcuts, recordNative } = useShortcutPreferences();
  const desktop = window.syncaDesktop;
  const mac = desktop ? desktop.platform === 'macOS' : /Mac/.test(navigator.platform);
  const [recording, setRecording] = useState<Recording | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  const firstRecorder = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShortcutError | 'reset_capture'>();
  const [captureShortcut, setCaptureShortcut] = useState<string | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureRevision, setCaptureRevision] = useState(0);

  const stop = useCallback(() => {
    if (!recordingRef.current) return;
    recordingRef.current = null;
    setRecording(null);
    void recordNative?.('app', false).catch(() => {
      if (!recordingRef.current) setError('save');
    });
  }, [recordNative]);

  useEffect(() => {
    const blur = () => {
      if (!recordingRef.current) return;
      setError(undefined);
      stop();
    };
    const unsubscribe = recordNative && desktop?.subscribe('shortcut-capture-conflict', () => {
      if (recordingRef.current) setError('capture');
    });
    window.addEventListener('blur', blur);
    return () => {
      unsubscribe?.();
      window.removeEventListener('blur', blur);
      if (recordingRef.current) {
        recordingRef.current = null;
        void recordNative?.('app', false).catch(() => {});
      }
    };
  }, [desktop, recordNative, stop]);

  async function begin(action: ShortcutCommand) {
    if (recordingRef.current?.action === action) {
      stop();
      setError(undefined);
      return;
    }
    setError(undefined);
    const next = { action, ready: !recordNative };
    recordingRef.current = next;
    setRecording(next);
    if (!recordNative) return;
    try {
      await recordNative('app', true);
      if (recordingRef.current === next) {
        next.ready = true;
        setRecording({ ...next });
      }
    } catch {
      if (recordingRef.current === next) {
        stop();
        setError('save');
      }
    }
  }

  async function save(action: ShortcutCommand | null, chord: string | null) {
    setError(undefined);
    setBusy(true);
    const active = recordingRef.current;
    const result = await updateShortcut(action, chord);
    setBusy(false);
    if (active !== recordingRef.current) return;
    if ('error' in result) setError(result.error);
    else stop();
  }

  const editable = availability === 'ready';
  const keycaps = (chord: string) => <span className="shortcut-keys" aria-hidden="true">
    {shortcutLabels(chord, mac).map((key, index) => <kbd key={index}>{key}</kbd>)}
  </span>;
  const defaults = defaultShortcuts(mac ? 'mac' : 'windows');
  const hasCustom = shortcutCommands.some(action => config[action] !== defaults[action]) ||
    captureShortcut !== null && captureShortcutChord(captureShortcut, mac ? 'mac' : 'windows') !==
      captureShortcutChord(mac ? 'Alt+Q' : 'CommandOrControl+Shift+A', mac ? 'mac' : 'windows');
  const note = recording
    ? t(recording.ready ? 'shortcuts.recording' : 'shortcuts.starting', { action: t(labels[recording.action]) })
    : availability === 'loading' ? t('message_list.loading')
    : availability === 'error' ? t('shortcuts.load_error') : null;
  async function reset() {
    if (busy || captureBusy) return;
    stop();
    setError(undefined);
    setBusy(true);
    const result = await resetShortcuts();
    setBusy(false);
    if ('error' in result) setError(result.error === 'capture' ? 'reset_capture' : result.error);
    else {
      setCaptureShortcut(result.capture.shortcut);
      setCaptureRevision(value => value + 1);
      requestAnimationFrame(() => firstRecorder.current?.focus({ preventScroll: true }));
    }
  }

  return <section className="settings-shortcuts" aria-labelledby="keyboard-shortcuts-heading" aria-describedby={note ? "keyboard-shortcuts-note" : undefined}>
    <div className="shortcut-heading">
      <h3 id="keyboard-shortcuts-heading">{t('shortcuts.title')}</h3>
      {editable && desktop?.resetShortcuts && hasCustom && <button type="button" className="shortcut-reset-button"
        aria-disabled={busy || captureBusy || undefined} onClick={() => void reset()}>{t('shortcuts.reset')}</button>}
    </div>
    {note && <p id="keyboard-shortcuts-note" role="status">{note}</p>}
    {error && <p className="shortcut-error" role="alert">{t('shortcuts.error_' + error)}</p>}
    <dl>{config && shortcutCommands.map(action => {
      const chord = config[action];
      const current = chord ? shortcutAria(chord) : t('shortcuts.unassigned');
      const active = recording?.action === action;
      return <div className="settings-shortcut-row" key={action}>
        <dt>{t(labels[action])}</dt>
        <dd>{editable ? <>
          <button ref={action === 'search' ? firstRecorder : undefined} type="button" className="shortcut-record-button" data-recording-shortcut={active || undefined}
            aria-pressed={active} aria-disabled={busy || captureBusy || undefined} aria-describedby={note ? "keyboard-shortcuts-note" : undefined}
            aria-label={t('shortcuts.change_label', { action: t(labels[action]), keys: current })}
            onClick={event => {
              if (busy || captureBusy) return;
              event.currentTarget.focus({ preventScroll: true });
              void begin(action);
            }}
            onBlur={() => { if (recordingRef.current?.action === action) { setError(undefined); stop(); } }}
            onKeyDown={event => {
              if (recordingRef.current?.action !== action) return;
              const input = shortcutInput(event.nativeEvent);
              if (ignoresShortcutInput(input) || event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) return;
              event.preventDefault();
              event.stopPropagation();
              if (input.repeat || ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(event.key)) return;
              if (event.key === 'Escape') { setError(undefined); stop(); }
              else if (recordingRef.current.ready && !busy) void save(action, shortcutForKey(input));
            }}>
            {active ? t('shortcuts.listening') : chord ? keycaps(chord) : current}
          </button>
        </> : <span aria-label={current}>{chord ? keycaps(chord) : current}</span>}</dd>
      </div>;
    })}
    <CaptureSettings refreshKey={captureRevision} disabled={busy} onChange={setCaptureShortcut} onBusyChange={setCaptureBusy} /></dl>
  </section>;
}
