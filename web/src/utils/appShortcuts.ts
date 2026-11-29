export const shortcutCommands = ['search', 'sync', 'settings', 'clear-completed'] as const;
export type ShortcutCommand = typeof shortcutCommands[number];
export type ShortcutPlatform = 'mac' | 'windows';
export type ShortcutConfig = Record<ShortcutCommand, string | null>;
export interface ShortcutInput {
  code: string;
  key: string;
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  altGraph?: boolean;
  composing?: boolean;
  repeat?: boolean;
}

const modifiers = ['Control', 'Alt', 'Shift', 'Meta'] as const;
const punctuation = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`',
};
const keyCodes = /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1\d|2[0-4])|Backspace|Delete|Enter|Space|Tab)$/;
export function defaultShortcuts(platform: ShortcutPlatform): ShortcutConfig {
  const primary = platform === 'mac' ? 'Meta' : 'Control';
  return {
    search: primary + '+KeyF', sync: primary + '+KeyR', settings: primary + '+Comma',
    'clear-completed': platform === 'mac' ? 'Shift+Meta+Backspace' : 'Control+Shift+Delete',
  };
}

function isKeyCode(code: string) {
  return keyCodes.test(code) || Object.hasOwn(punctuation, code);
}

function logicalCode(key: string): string {
  if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return 'Digit' + key;
  return Object.entries(punctuation).find(([, symbol]) => symbol === key)?.[0] ?? (key === ' ' ? 'Space' : key);
}

/** Alt (Option) can change the character entirely. Use the physical key there. */
export function shortcutForKey(input: ShortcutInput) {
  const down = [input.control, input.alt, input.shift, input.meta];
  const held = modifiers.filter((_, index) => down[index]);
  const logical = logicalCode(input.key);
  const key = !input.alt && isKeyCode(logical) ? logical : input.code || logical;
  return [...held, key].join('+');
}

export function normalizeShortcutInput(event: KeyboardEvent, mac: boolean): ShortcutInput {
  return {
    code: event.code, key: event.key, control: event.ctrlKey, alt: event.altKey,
    shift: event.shiftKey, meta: event.metaKey, composing: event.isComposing || event.keyCode === 229,
    // Firefox reports the Mac Option key as both Alt and AltGraph.
    altGraph: !mac && event.getModifierState('AltGraph'), repeat: event.repeat,
  };
}

export function ignoresShortcutInput(input: ShortcutInput) {
  return input.composing || input.altGraph || ['Dead', 'Process', 'Unidentified'].includes(input.key);
}

export function matchShortcut(config: ShortcutConfig, input: ShortcutInput, consumeRepeat = false) {
  if (ignoresShortcutInput(input) || input.repeat && !consumeRepeat) return;
  const chord = shortcutForKey(input);
  return shortcutCommands.find(command => config[command] === chord);
}

function keyLabel(code: string) {
  if (/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) return code.at(-1)!;
  return punctuation[code as keyof typeof punctuation] ?? code;
}

export function shortcutAria(chord: string | null) {
  if (!chord) return undefined;
  const parts = chord.split('+');
  parts.push(keyLabel(parts.pop()!));
  return parts.join('+');
}

export function shortcutLabels(chord: string, mac: boolean) {
  const parts = chord.split('+');
  const key = keyLabel(parts.pop()!);
  const names: Record<string, string> = mac
    ? { Control: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘', Backspace: '⌫', Delete: '⌦' }
    : { Control: 'Ctrl', Meta: 'Meta' };
  return [...parts, key].map(part => names[part] ?? part);
}

export function shortcutAccelerator(chord: string | null, platform: ShortcutPlatform) {
  const label = shortcutAria(chord);
  return platform === 'mac' ? label?.replace('Meta+', 'Command+') : label;
}

/** Canonicalize the older, Electron-format global screenshot preference. */
export function captureShortcutChord(accelerator: string | undefined, platform: ShortcutPlatform) {
  if (!accelerator) return;
  const parts = accelerator.split('+');
  const key = parts.pop() ?? '';
  if (!/^[A-Z0-9]$/i.test(key)) return;
  const aliases: Record<string, typeof modifiers[number]> = {
    commandorcontrol: platform === 'mac' ? 'Meta' : 'Control',
    command: 'Meta', super: 'Meta', control: 'Control', shift: 'Shift', alt: 'Alt',
  };
  const held = parts.map(part => aliases[part.toLowerCase()]);
  if (!held.length || held.some(modifier => !modifier)) return;
  return [...modifiers.filter(modifier => held.includes(modifier)), logicalCode(key)].join('+');
}
