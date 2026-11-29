import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { defaultShortcuts, matchShortcut, readShortcuts, shortcutCommands } from '../utils/appShortcuts';
import type { ShortcutCommand, ShortcutConfig, ShortcutInput, ShortcutPlatform, ShortcutResult } from '../utils/appShortcuts';
import { readWebShortcuts, saveWebShortcut, WEB_SHORTCUTS_KEY } from '../utils/webShortcutPreferences';

const desktop = window.syncaDesktop;
const platform: ShortcutPlatform = desktop ? desktop.platform === 'macOS' ? 'mac' : 'windows' : 'web';
const bridge = desktop?.shortcuts && desktop.shortcutChange && desktop.shortcutRecord ? {
  load: desktop.shortcuts, change: desktop.shortcutChange, record: desktop.shortcutRecord,
} : null;

type State = { config: ShortcutConfig | null; availability: 'ready' | 'loading' | 'legacy' | 'error' };
const listeners = new Set<() => void>();
function readWebConfig() {
  try { return readWebShortcuts(window.localStorage); }
  catch { return defaultShortcuts('web'); }
}
let state: State = {
  config: bridge ? null : desktop ? defaultShortcuts(platform) : readWebConfig(),
  availability: bridge ? 'loading' : desktop ? 'legacy' : 'ready',
};
let loading = false;
function publish(next: State) {
  state = next;
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const getSnapshot = () => state;

if (!desktop) window.addEventListener('storage', event => {
  if (event.storageArea === window.localStorage && (event.key === WEB_SHORTCUTS_KEY || event.key === null))
    publish({ config: readWebConfig(), availability: 'ready' });
});

async function updateShortcut(action: ShortcutCommand | null, chord: string | null): Promise<ShortcutResult> {
  try {
    if (desktop && !bridge) return { error: 'save' };
    const result = bridge ? await bridge.change(action, chord) : saveWebShortcut(window.localStorage, action, chord);
    if ('config' in result) {
      const config = readShortcuts(result.config, platform);
      if (!config) return { error: 'save' };
      publish({ config, availability: 'ready' });
    }
    return result;
  } catch {
    return { error: 'save' };
  }
}

export function useShortcutPreferences() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    if (!bridge || loading) return;
    loading = true;
    void bridge.load().then(value => {
      const config = readShortcuts(value, platform);
      publish({ config, availability: config ? 'ready' : 'error' });
    }).catch(() => publish({ config: null, availability: 'error' }));
  }, []);
  return { ...snapshot, updateShortcut, recordNative: bridge?.record };
}

export function shortcutInput(event: KeyboardEvent): ShortcutInput {
  return {
    code: event.code, key: event.key, control: event.ctrlKey, alt: event.altKey,
    shift: event.shiftKey, meta: event.metaKey, composing: event.isComposing || event.keyCode === 229,
    altGraph: event.getModifierState('AltGraph'), repeat: event.repeat,
  };
}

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
      !document.querySelector('[data-recording-shortcut]') && actions.current[command]?.();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || composing || !state.config) return;
      const command = matchShortcut(state.config, shortcutInput(event));
      // Older packages already send sync, settings and clear through their native menu or key hook.
      if (command && (!desktop || !bridge && command === 'search') && invoke(command)) event.preventDefault();
    };
    if (!bridge) window.addEventListener('keydown', keydown);
    const unsubs = desktop && shortcutCommands
      .filter(command => (bridge || command !== 'search') && actions.current[command])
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
