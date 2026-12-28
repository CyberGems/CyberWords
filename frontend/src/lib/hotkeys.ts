/**
 * The panel's local shortcuts.
 *
 * These are one-modifier chords handled only while the window has focus, the
 * suite rule: two modifiers are reserved for the global hotkeys that work from
 * any application, and a local action never takes a chord the window resolves
 * first. The single source here feeds both the key handler and the tooltip
 * chips, so the advertised key and the key that actually fires cannot drift.
 */
export const TITLEBAR_HOTKEYS = {
  /** Toggle the window pin. */
  pin: 'Alt+P',
  /** Open history from anywhere in the panel. */
  history: 'Alt+H',
  /** Open settings from anywhere in the panel. */
  settings: 'Alt+S',
  /** Return to the search view. Not Alt+Left: inside a text field Windows
   *  already uses that for word-by-word cursor movement, and stealing it would
   *  break editing in the very field this panel is built around. */
  back: 'Alt+B',
  /** Dismiss the panel (the X button). Escape keeps its current meaning. */
  close: 'Alt+W',
  /** Open the keyboard shortcuts sheet from anywhere in the panel. */
  shortcuts: 'Alt+K',
} as const;

export type TitlebarHotkey = (typeof TITLEBAR_HOTKEYS)[keyof typeof TITLEBAR_HOTKEYS];

/** True for the space bar, which activates a focused button instead of typing. */
export function isSpaceKey(key: string): boolean {
  return key === ' ' || key === 'Spacebar';
}

/**
 * Builds the chord a keydown represents, in the same vocabulary as the map
 * above. The browser reports `ArrowLeft`/`Escape` while a map entry may write
 * `Left`/`Esc`, so both vocabularies are folded here. No current chord uses an
 * arrow key, but adding one without this fold would silently never fire.
 */
export function chordFromEvent(event: KeyboardEvent): string | null {
  if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return null;
  const name = event.key;
  if (name === 'Alt' || name === 'Control' || name === 'Shift' || name === 'Meta') return null;

  const named: Record<string, string> = {
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    Escape: 'Esc',
  };
  const key = named[name] ?? (name.length === 1 ? name.toUpperCase() : name);
  return `Alt+${key}`;
}
