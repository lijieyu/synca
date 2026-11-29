export const shortcutCommands = ['search', 'sync', 'settings', 'clear-completed'] as const;
export type ShortcutCommand = typeof shortcutCommands[number];
export type ShortcutPlatform = 'web' | 'mac' | 'windows';
export type ShortcutConfig = Record<ShortcutCommand, string | null>;
export type ShortcutError = 'modifier' | 'unsupported' | 'duplicate' | 'system' | 'browser' | 'editing' | 'capture' | 'save';
export type ShortcutRecorder = 'app' | 'capture';
export type ShortcutResult = { config: ShortcutConfig } | { error: ShortcutError };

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
const systemLetters = new Set('H M N Q T W'.split(' ').map(letter => 'Key' + letter));
const editingLetters = new Set('A B C I K U V X Y Z'.split(' ').map(letter => 'Key' + letter));
const browserLetters = new Set('D E F G J L O P R S'.split(' ').map(letter => 'Key' + letter));

export function defaultShortcuts(platform: ShortcutPlatform): ShortcutConfig {
  if (platform === 'web') return {
    search: 'Alt+Shift+KeyS', sync: 'Alt+Shift+KeyR', settings: 'Alt+Shift+Comma', 'clear-completed': null,
  };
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

function validateChord(chord: unknown, platform: ShortcutPlatform, command: ShortcutCommand): ShortcutError | undefined {
  if (chord === null) return;
  if (typeof chord !== 'string' || chord.length > 50) return 'unsupported';
  const parts = chord.split('+');
  const key = parts.pop()!;
  const ctrl = parts.includes('Control');
  const alt = parts.includes('Alt');
  const shift = parts.includes('Shift');
  const meta = parts.includes('Meta');
  const primary = ctrl || meta;
  const allowedOrder = modifiers.filter(modifier => parts.includes(modifier)).join('+');
  if (chord !== (allowedOrder ? allowedOrder + '+' + key : key)) return 'unsupported';
  if (['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight',
    'Shift', 'Control', 'Meta', 'Alt', 'AltGraph'].includes(key)) return 'modifier';
  if (!isKeyCode(key)) return 'unsupported';
  if (!primary && !alt && !/^F\d+$/.test(key)) return 'modifier';

  const defaults = defaultShortcuts(platform);
  if (command === 'clear-completed' && chord === defaults['clear-completed']) return;
  if (platform !== 'web' && [defaults.search, defaults.sync, defaults.settings].includes(chord)) return;

  if (key === 'Tab' || key === 'F2' || key === 'F10' || alt && key === 'F4' ||
      platform === 'windows' && meta || primary && (systemLetters.has(key) || key === 'Backquote') ||
      alt && !primary && !shift && /^(?:Key[DEFHVW]|Space)$/.test(key)) return 'system';
  if (['Backspace', 'Delete', 'Space', 'Enter'].includes(key) ||
      primary && (editingLetters.has(key) || /^(?:BracketLeft|BracketRight|Semicolon)$/.test(key)) ||
      ctrl && alt && platform !== 'mac') return 'editing';
  if (['F1', 'F3', 'F5', 'F6', 'F7', 'F11', 'F12'].includes(key) ||
      primary && (browserLetters.has(key) || /^(?:Digit[0-9]|Minus|Equal|Comma)$/.test(key))) return 'browser';
}

export function readShortcuts(value: unknown, platform: ShortcutPlatform): ShortcutConfig | null {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== shortcutCommands.length) return null;
  const config = value as ShortcutConfig;
  const chords = new Set<string>();
  for (const command of shortcutCommands) {
    const chord = config[command];
    if (!Object.hasOwn(config, command) || validateChord(chord, platform, command)) return null;
    if (chord !== null) {
      if (chords.has(chord)) return null;
      chords.add(chord);
    }
  }
  return { ...config };
}

export function changeShortcut(config: ShortcutConfig, platform: ShortcutPlatform, command: unknown, chord: unknown): ShortcutResult {
  if (command === null && chord === null) return { config: defaultShortcuts(platform) };
  if (!shortcutCommands.includes(command as ShortcutCommand)) return { error: 'unsupported' };
  const action = command as ShortcutCommand;
  const error = validateChord(chord, platform, action);
  if (error) return { error };
  if (chord !== null && shortcutCommands.some(other => other !== action && config[other] === chord)) return { error: 'duplicate' };
  return { config: { ...config, [action]: chord as string | null } };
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
