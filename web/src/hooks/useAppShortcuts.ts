import { useEffect, useLayoutEffect, useRef } from 'react';
import { defaultShortcuts, matchShortcut, normalizeShortcutInput, shortcutCommands } from '../utils/appShortcuts';
import type { ShortcutCommand } from '../utils/appShortcuts';

const desktop = window.syncaDesktop;
const mac = desktop ? desktop.platform === 'macOS' : /Mac/.test(navigator.platform);
const config = defaultShortcuts(mac ? 'mac' : 'windows');

/** Fixed application commands; obsolete saved custom bindings are never read. */
export function useShortcutPreferences() { return { config }; }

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
      !document.activeElement?.closest('[data-capture-shortcut]') && actions.current[command]?.();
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
