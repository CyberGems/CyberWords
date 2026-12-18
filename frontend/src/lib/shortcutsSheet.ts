import { TITLEBAR_HOTKEYS } from './hotkeys.ts';

/**
 * Single source for the in-app keyboard shortcuts sheet.
 *
 * Every entry points to a label under `shortcutsSheet.items` in the six shipped
 * catalogs, and every chord matches the handler that actually fires it. The
 * keyboard inventory test pins each group to its dispatch site.
 */
export interface ShortcutSheetEntry {
  id: string;
  /** One or more equivalent chords for the action, rendered as key chips. */
  chords: string[];
}

export interface ShortcutSheetGroup {
  id: string;
  entries: ShortcutSheetEntry[];
}

export interface GlobalShortcutSheetEntry {
  id: string;
  setting: 'lookup_shortcut' | 'search_shortcut';
}

/** The configurable system-wide shortcuts; the sheet reads their current values. */
export const GLOBAL_SHORTCUTS: GlobalShortcutSheetEntry[] = [
  { id: 'lookup', setting: 'lookup_shortcut' },
  { id: 'search', setting: 'search_shortcut' },
];

export const SHORTCUTS_SHEET: ShortcutSheetGroup[] = [
  {
    id: 'panel',
    entries: [
      { id: 'openShortcuts', chords: [TITLEBAR_HOTKEYS.shortcuts] },
      { id: 'pin', chords: [TITLEBAR_HOTKEYS.pin] },
      { id: 'history', chords: [TITLEBAR_HOTKEYS.history] },
      { id: 'settings', chords: [TITLEBAR_HOTKEYS.settings] },
      { id: 'back', chords: [TITLEBAR_HOTKEYS.back] },
      { id: 'close', chords: [TITLEBAR_HOTKEYS.close] },
    ],
  },
  {
    id: 'search',
    entries: [
      { id: 'runLookup', chords: ['Enter'] },
      { id: 'typeToSearch', chords: ['A–Z'] },
      { id: 'escapeLookup', chords: ['Esc'] },
      { id: 'escapeSearch', chords: ['Esc'] },
    ],
  },
  {
    id: 'settings',
    entries: [
      { id: 'settingsSearch', chords: ['Ctrl+F'] },
      { id: 'settingsEscape', chords: ['Esc'] },
    ],
  },
  {
    id: 'layers',
    entries: [
      { id: 'escapeShortcuts', chords: ['Esc'] },
      { id: 'escapeDialog', chords: ['Esc'] },
      { id: 'escapeContextMenu', chords: ['Esc'] },
      { id: 'escapeTrayMenu', chords: ['Esc'] },
      { id: 'escapeTrayPin', chords: ['Esc'] },
      { id: 'escapeOnboarding', chords: ['Esc'] },
    ],
  },
];
