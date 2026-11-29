import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { defaultShortcuts, matchShortcut, normalizeShortcutInput, readShortcuts, shortcutCommands } from '../utils/appShortcuts';
import type { ShortcutCommand, ShortcutConfig, ShortcutResult } from '../utils/appShortcuts';

const desktop = window.syncaDesktop;
const mac = desktop ? desktop.platform === 'macOS' : /Mac/.test(navigator.platform);
const platform = mac ? 'mac' : 'windows';
const config = defaultShortcuts(platform);
const bridge = desktop?.shortcuts && desktop.shortcutChange && desktop.shortcutRecord ? {
  load: desktop.shortcuts, change: desktop.shortcutChange, record: desktop.shortcutRecord,
} : null;
type State = { config: ShortcutConfig; availability: 'ready' | 'loading' | 'fixed' | 'error' };
let state: State = { config, availability: bridge ? 'loading' : 'fixed' };
let loading = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getSnapshot = () => state;
function publish(next: State) { state = next; listeners.forEach(listener => listener()); }
async function updateShortcut(action: ShortcutCommand | null, chord: string | null): Promise<ShortcutResult> {
  if (!bridge) return { error: 'save' };
  try {
    const result = await bridge.change(action, chord);
    if ('config' in result) {
      const next = readShortcuts(result.config, platform);
      if (!next) return { error: 'save' };
      publish({ config: next, availability: 'ready' });
    }
    return result;
  } catch { return { error: 'save' }; }
}
async function resetShortcuts() {
  if (!desktop?.resetShortcuts) return { error: 'save' as const };
  try {
    const result = await desktop.resetShortcuts();
    if ('config' in result) {
      const next = readShortcuts(result.config, platform);
      if (!next) return { error: 'save' as const };
      publish({ config: next, availability: 'ready' });
    }
    return result;
  } catch { return { error: 'save' as const }; }
}
export function useShortcutPreferences() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    if (!bridge || loading) return;
    loading = true;
    void bridge.load().then(value => {
      const next = readShortcuts(value, platform);
      publish({ config: next ?? config, availability: next ? 'ready' : 'error' });
    }).catch(() => publish({ config, availability: 'error' }));
  }, []);
  return { ...snapshot, updateShortcut, resetShortcuts, recordNative: bridge?.record };
}
export function shortcutInput(event: KeyboardEvent) { return normalizeShortcutInput(event, mac); }

export function activeShortcutDialog() {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')]
    .findLast(dialog => !dialog.closest('[hidden], [inert], [aria-hidden="true"]') && dialog.getClientRects().length);
}

export function useShortcutCommands(commands: Partial<Record<ShortcutCommand, () => boolean>>) {
  const actions = useRef(commands);
  useLayoutEffect(() => { actions.current = commands; });
  useEffect(() => {
    let composing = false;
    const start = () => { composing = true; };
    const stop = () => { composing = false; };
    window.addEventListener('compositionstart', start);
    window.addEventListener('compositionend', stop);
    window.addEventListener('blur', stop);
    const invoke = (command: ShortcutCommand) => !composing &&
      !document.querySelector('[data-recording-shortcut]') && !document.activeElement?.closest('[data-capture-shortcut]') && actions.current[command]?.();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || composing) return;
      const command = matchShortcut(config, normalizeShortcutInput(event, mac));
      // New desktop packages own keys before Chromium. Legacy packages own all but search.
      if (command && actions.current[command] && (!desktop || !desktop.fixedAppShortcuts && command === 'search')) {
        // Own the chord even when a modal/scope guard declines it: Cmd/Ctrl+R must
        // never fall through to browser reload and discard the user's draft.
        event.preventDefault();
        invoke(command);
      }
    };
    window.addEventListener('keydown', keydown);
    const unsubs = desktop && shortcutCommands
      .filter(command => (desktop.fixedAppShortcuts || command !== 'search') && actions.current[command])
      .map(command => desktop.subscribe(command, () => {
        if (document.hasFocus() && document.visibilityState === 'visible') invoke(command);
      }));
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('compositionstart', start);
      window.removeEventListener('compositionend', stop);
      window.removeEventListener('blur', stop);
      unsubs?.forEach(unsubscribe => unsubscribe());
    };
  }, []);
}
