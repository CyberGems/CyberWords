/** Shared types mirroring the Rust payloads. */

/** `selection` is text the user selected in the focused app, a phrase or a sentence. */
export type CaptureSource = 'uia' | 'edit' | 'msaa' | 'selection' | 'none';

export interface Capture {
  word: string;
  source: CaptureSource;
  elapsed_ms: number;
  process: string;
  /** Screen point the word was captured from, when it can be re-selected. */
  point?: [number, number];
}

export interface Sense {
  part_of_speech: string;
  terms: string[];
  reverse: string[];
  definition: string;
  example: string;
}

export type ProviderNoticeKind = 'timeout' | 'network' | 'http' | 'failed';

/** One provider failure, translated by the card instead of stored as text. */
export interface ProviderNotice {
  provider: string;
  kind: ProviderNoticeKind;
  status?: number;
}

export interface WordEntry {
  query: string;
  source_lang: string;
  target_lang: string;
  translation: string;
  phonetic: string;
  senses: Sense[];
  synonyms: string[];
  antonyms: string[];
  sources: string[];
  notices: ProviderNotice[];
  /** The translation was requested and no translator answered. */
  translation_missing?: boolean;
}

export interface HistoryRow {
  id: number;
  word: string;
  source_lang: string;
  target_lang: string;
  translation: string;
  looked_up_at: number;
  saved: boolean;
}

export interface Settings {
  ui_language: string;
  source_language: string;
  target_language: string;
  theme: string;
  /** Accent tint id; see `lib/tints.ts`. */
  accent_tint: string;
  lookup_shortcut: string;
  search_shortcut: string;
  shift_click_enabled: boolean;
  shift_click_modifier: string;
  shift_click_button: string;
  /** Read selections through Ctrl+C and the clipboard when accessibility fails. */
  clipboard_selection_enabled: boolean;
  use_google_translate: boolean;
  use_mymemory: boolean;
  use_datamuse: boolean;
  use_wiktionary: boolean;
  mymemory_email: string;
  pin_by_default: boolean;
  copy_on_click: boolean;
  history_limit: number;
  /** Look for a new release in the background on startup. */
  auto_check_updates: boolean;
  /** Version the user asked to stop hearing about. Empty when none. */
  skipped_update_version: string;
  /** Whether the user asked not to repeat the tray pinning reminder. */
  has_seen_tray_pin_tip: boolean;
  /** Whether the first-run welcome guide has been completed. */
  onboarding_done: boolean;
  /** Hide the panel when it loses focus. On by default; a pinned panel stays open. */
  hide_on_blur: boolean;
  /** Show the CyberGems suite recommendations in the tray menu. On by default. */
  show_suite_recommendations: boolean;
  /** The pin the user last chose; null means they never did. */
  pinned: boolean | null;
}

/** Panel views. The panel is a single window that swaps views. */
export type PanelView =
  'lookup' | 'search' | 'history' | 'settings' | 'update' | 'tray-menu' | 'onboarding' | 'about';

/** What the tray menu renders; one payload so its rows cannot disagree. */
export interface TrayMenuState {
  version: string;
  update_version: string | null;
  pinned: boolean;
  show_suite_recommendations: boolean;
}

/** Where the tray placement puts the reserved flyout slot around the card. */
export interface TrayMenuPlacement {
  opensRight: boolean;
  verticalAlign: 'bottom' | 'top';
  /** True when the work area is too narrow for card and flyout side by side. */
  narrow: boolean;
  /** Logical offsets inside the stage when `narrow` is true. */
  cardLeft: number;
  flyoutLeft: number;
  /** Logical width the flyout may use; smaller than natural only on very narrow screens. */
  flyoutMaxWidth: number;
  /** Logical height the card and flyouts may use before they scroll. */
  contentMaxHeight: number;
}

/** Registration result of one global shortcut; see `src-tauri/src/shortcuts.rs`. */
export type ShortcutState = 'ok' | 'empty' | 'invalid' | 'reserved' | 'duplicate' | 'taken';

export interface ShortcutReport {
  lookup: ShortcutState;
  search: ShortcutState;
}

/** `save_settings` returns the canonical settings plus the shortcut outcome. */
export interface SaveSettingsResult {
  settings: Settings;
  shortcuts: ShortcutReport;
}

export type ThemeId = 'cyberwords' | 'gray' | 'light' | 'system';
