import type { ShortcutState } from '../types';
import { TITLEBAR_HOTKEYS } from './hotkeys.ts';

export type ShortcutFieldId = 'lookup' | 'search';
export type ShortcutValidationError = 'invalid' | 'reserved' | 'duplicate';
export type ShortcutValidation = { ok: true } | { ok: false; error: ShortcutValidationError };

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  option: 'alt',
  super: 'super',
  meta: 'super',
  cmd: 'super',
  command: 'super',
  win: 'super',
};

const NAMED_KEYS: Record<string, string> = {
  arrowup: 'up',
  up: 'up',
  arrowdown: 'down',
  down: 'down',
  arrowleft: 'left',
  left: 'left',
  arrowright: 'right',
  right: 'right',
  ' ': 'space',
  space: 'space',
  escape: 'escape',
  esc: 'escape',
  enter: 'enter',
  return: 'enter',
  tab: 'tab',
  backspace: 'backspace',
  delete: 'delete',
  del: 'delete',
  home: 'home',
  end: 'end',
  pageup: 'pageup',
  prior: 'pageup',
  pagedown: 'pagedown',
  next: 'pagedown',
  insert: 'insert',
  ins: 'insert',
};

const KNOWN_KEY_NAMES = new Set([
  'up',
  'down',
  'left',
  'right',
  'space',
  'escape',
  'enter',
  'tab',
  'backspace',
  'delete',
  'home',
  'end',
  'pageup',
  'pagedown',
  'insert',
]);

const EVENT_KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  Escape: 'Escape',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

function normalizeKeyToken(token: string): string {
  const lower = token.toLowerCase();
  let stripped = lower;
  if (lower.startsWith('key') && lower.length > 3) stripped = lower.slice(3);
  else if (lower.startsWith('digit') && lower.length > 5) stripped = lower.slice(5);
  return NAMED_KEYS[stripped] ?? stripped;
}

/** Fold either accelerator vocabulary into the same canonical key as Rust. */
export function normalizeAccelerator(raw: string): string {
  const modifiers = new Set<string>();
  let key = '';
  for (const part of raw.split('+')) {
    const token = part.trim();
    if (!token) continue;
    const modifier = MODIFIER_ALIASES[token.toLowerCase()];
    if (modifier) modifiers.add(modifier);
    else key = normalizeKeyToken(token);
  }
  const sorted = [...modifiers].sort();
  if (!key) return sorted.join('+');
  if (sorted.length === 0) return key;
  return `${sorted.join('+')}+${key}`;
}

function isModifierToken(token: string): boolean {
  return Object.prototype.hasOwnProperty.call(MODIFIER_ALIASES, token.toLowerCase());
}

function isKnownKeyToken(token: string): boolean {
  const normalized = normalizeKeyToken(token);
  if (KNOWN_KEY_NAMES.has(normalized)) return true;
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(normalized)) return true;
  if (/^[a-z0-9]$/.test(normalized)) return true;
  return token.trim().length === 1;
}

const RESERVED_LOCAL_CHORDS = new Set(
  Object.values(TITLEBAR_HOTKEYS).map((chord) => normalizeAccelerator(chord))
);

/**
 * Validate a global shortcut before Settings saves it. Rejects modifier-less
 * chords, unparseable tokens, chords already controlled by a local panel
 * action, and the other global shortcut.
 */
export function validateShortcutChord(raw: string, other: string): ShortcutValidation {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'invalid' };
  const parts = trimmed.split('+');
  if (parts.some((part) => !part.trim())) return { ok: false, error: 'invalid' };

  let modifiers = 0;
  const keys: string[] = [];
  for (const part of parts) {
    const token = part.trim();
    if (isModifierToken(token)) modifiers += 1;
    else keys.push(token);
  }
  if (modifiers === 0 || keys.length !== 1) return { ok: false, error: 'invalid' };
  if (!isKnownKeyToken(keys[0])) return { ok: false, error: 'invalid' };

  const normalized = normalizeAccelerator(trimmed);
  if (RESERVED_LOCAL_CHORDS.has(normalized)) return { ok: false, error: 'reserved' };
  if (other.trim() && normalizeAccelerator(other) === normalized) {
    return { ok: false, error: 'duplicate' };
  }
  return { ok: true };
}

/** Readable key name for the recorder's chord builder. */
export function shortcutKeyName(key: string): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return null;
  if (EVENT_KEY_NAMES[key]) return EVENT_KEY_NAMES[key];
  return key.length === 1 ? key.toUpperCase() : key;
}

export function shortcutErrorKey(error: ShortcutValidationError): string {
  switch (error) {
    case 'reserved':
      return 'settings.shortcutErrors.reserved';
    case 'duplicate':
      return 'settings.shortcutErrors.duplicate';
    default:
      return 'settings.shortcutErrors.invalid';
  }
}

/** Localized message key for a registration state reported by Rust. */
export function shortcutStatusKey(state: ShortcutState): string | null {
  switch (state) {
    case 'taken':
      return 'settings.shortcutStatus.taken';
    case 'empty':
      return 'settings.shortcutStatus.empty';
    case 'invalid':
      return 'settings.shortcutErrors.invalid';
    case 'reserved':
      return 'settings.shortcutErrors.reserved';
    case 'duplicate':
      return 'settings.shortcutErrors.duplicate';
    default:
      return null;
  }
}
