import { changeShortcut, defaultShortcuts, readShortcuts } from './appShortcuts.ts';
import type { ShortcutCommand, ShortcutResult } from './appShortcuts.ts';

export const WEB_SHORTCUTS_KEY = 'synca.app-shortcuts.v1';

function storedShortcuts(storage: Pick<Storage, 'getItem'>) {
  const value = storage.getItem(WEB_SHORTCUTS_KEY);
  try { return (value && readShortcuts(JSON.parse(value), 'web')) || defaultShortcuts('web'); }
  catch { return defaultShortcuts('web'); }
}

export function readWebShortcuts(storage: Pick<Storage, 'getItem'>) {
  try { return storedShortcuts(storage); }
  catch { return defaultShortcuts('web'); }
}

export function saveWebShortcut(storage: Pick<Storage, 'getItem' | 'setItem'>, action: ShortcutCommand | null, chord: string | null): ShortcutResult {
  try {
    const result = changeShortcut(storedShortcuts(storage), 'web', action, chord);
    if ('config' in result) storage.setItem(WEB_SHORTCUTS_KEY, JSON.stringify(result.config));
    return result;
  } catch {
    return { error: 'save' };
  }
}
