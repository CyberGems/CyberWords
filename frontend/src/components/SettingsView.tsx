import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Check, Copy, Info, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import type { Settings, ShortcutReport, ShortcutState } from '../types';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import { TextField } from './TextField';
import { Tooltip } from './Tooltip';
import { SOURCE_LANGUAGES } from '../data/languages';
import { LANGUAGE_OPTIONS } from '../i18n/languages';
import { ContextMenu, useTextFieldContextMenu } from './ContextMenu';
import { TintPicker } from './TintPicker';
import { fillOf, getTint } from '../lib/tints';
import {
  shortcutErrorKey,
  shortcutKeyName,
  shortcutStatusKey,
  validateShortcutChord,
  type ShortcutValidationError,
} from '../lib/shortcuts';
import {
  matchSettingsSearch,
  SETTINGS_SEARCH_SECTION_ORDER,
  type SettingsSearchSection,
} from '../lib/settingsSearch';

interface SettingsViewProps {
  settings: Settings;
  /** Latest registration outcome reported by the backend. */
  shortcutReport: ShortcutReport;
  /** The face `system` resolved to, so its button can say which one is up. */
  effectiveTheme: 'cyberwords' | 'gray' | 'light';
  onChange: (next: Settings) => void;
  onCheckUpdates: () => void;
  onShowOnboarding: () => void;
  onShowAbout: () => void;
  onClose: () => void;
}

const THEMES = ['cyberwords', 'gray', 'light', 'system'] as const;

const CLICK_BUTTONS = ['left', 'right'] as const;
// The hook supports exactly these three; the list drives what Settings offers.
const MODIFIERS = ['Ctrl', 'Alt', 'Shift'];

/** The click hook is Win32-only, so other platforms see why it is inert. */
const isWindows = navigator.userAgent.includes('Windows');

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/80">{title}</h3>
      {description && (
        <p className="px-1 text-[12px] leading-snug text-muted-foreground">{description}</p>
      )}
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  unit,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  unit?: string;
}) {
  return (
    <label
      className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 hover:bg-accent/40"
      data-settings-search-unit={unit}
    >
      <input
        type="checkbox"
        className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-[13px] leading-snug">{label}</span>
        {hint && (
          <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}

/**
 * A settings field that captures a key combination. It is a real text field,
 * so it also gets the shared context menu: users paste accelerators there.
 */
function ShortcutField({
  value,
  other,
  status,
  onChange,
  label,
  hint,
  unit,
}: {
  value: string;
  /** The other global shortcut, so duplicate bindings can be refused. */
  other: string;
  /** Backend registration outcome for this binding. */
  status: ShortcutState;
  onChange: (next: string) => void;
  label: string;
  hint?: string;
  unit?: string;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState<ShortcutValidationError | null>(null);
  const messageId = useId();
  const applyCandidate = useCallback(
    (next: string) => {
      const result = validateShortcutChord(next, other);
      if (!result.ok) {
        setLocalError(result.error);
        return;
      }
      setLocalError(null);
      onChange(next);
    },
    [onChange, other]
  );
  const { menuPos, options, closeMenu, onContextMenu, handleChange } = useTextFieldContextMenu(
    inputRef,
    value,
    applyCandidate
  );
  const messageKey = localError ? shortcutErrorKey(localError) : shortcutStatusKey(status);
  const message = messageKey ? t(messageKey) : null;

  return (
    <div className="space-y-1" data-settings-search-unit={unit}>
      <div className="text-[13px] leading-snug">{label}</div>
      <input
        ref={inputRef}
        type="text"
        readOnly
        data-shortcut-recorder
        value={value}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        onKeyDown={(event) => {
          event.preventDefault();
          const parts: string[] = [];
          if (event.ctrlKey) parts.push('Ctrl');
          if (event.altKey) parts.push('Alt');
          if (event.shiftKey) parts.push('Shift');
          if (event.metaKey) parts.push('Super');
          const key = shortcutKeyName(event.key);
          if (key) {
            parts.push(key);
            applyCandidate(parts.join('+'));
          }
        }}
        onContextMenu={onContextMenu}
        onChange={(event) => handleChange(event as React.ChangeEvent<HTMLInputElement>)}
        className="w-full cursor-pointer rounded-lg border border-border bg-input px-2 py-1 text-[13px] tabular-nums outline-none focus:border-primary/60"
      />
      {message && (
        <p id={messageId} role="alert" className="text-[11.5px] leading-snug text-destructive">
          {message}
        </p>
      )}
      {hint && <p className="text-[11.5px] leading-snug text-muted-foreground">{hint}</p>}
      <ContextMenu position={menuPos} options={options} onClose={closeMenu} />
    </div>
  );
}

export function SettingsView({
  settings,
  shortcutReport,
  effectiveTheme,
  onChange,
  onCheckUpdates,
  onShowOnboarding,
  onShowAbout,
  onClose,
}: SettingsViewProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScrollRef = useRef(0);
  const wasSearchingRef = useRef(false);
  const [profilePath, setProfilePath] = useState('');
  const [cacheCleared, setCacheCleared] = useState(false);
  const [pathCopied, setPathCopied] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  // The history limit is edited as text so the field can be emptied while the
  // user types a new value; the number is committed only once it is valid.
  const [historyLimitDraft, setHistoryLimitDraft] = useState(String(settings.history_limit));
  // Follow the stored value when it changes from outside (a profile reload, a
  // reset). Adjusting during render is the documented alternative to an effect
  // that calls setState, which would trigger a second render pass.
  const [syncedHistoryLimit, setSyncedHistoryLimit] = useState(settings.history_limit);
  if (syncedHistoryLimit !== settings.history_limit) {
    setSyncedHistoryLimit(settings.history_limit);
    setHistoryLimitDraft(String(settings.history_limit));
  }

  useEffect(() => {
    void invoke<string>('profiles_path')
      .then(setProfilePath)
      .catch(() => setProfilePath(''));
    void getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(''));
  }, []);

  const update = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  /**
   * Track the history limit as the user types.
   *
   * A committed value must not snap back mid-keystroke: the old handler wrote
   * `Number(value) || 500`, so emptying the field to type a new number jumped
   * to 500 and the caret lost its place. The draft stays free-form, and a
   * parseable value in range is saved immediately, which needs no Enter
   * handler (the suite keeps one chord per handler, and Enter belongs to the
   * search field).
   */
  const changeHistoryLimit = (raw: string) => {
    setHistoryLimitDraft(raw);
    const parsed = Number(raw);
    if (!raw.trim() || !Number.isFinite(parsed)) return;
    const clamped = Math.min(5000, Math.max(50, Math.round(parsed)));
    if (clamped !== settings.history_limit) update({ history_limit: clamped });
  };

  /** Settle the visible text on the value that was actually saved. */
  const settleHistoryLimit = () => {
    setHistoryLimitDraft(String(settings.history_limit));
  };

  const clearCache = async () => {
    try {
      await invoke('clear_cache');
      setCacheCleared(true);
      window.setTimeout(() => setCacheCleared(false), 1800);
    } catch {
      /* leave the indicator off when the write fails */
    }
  };

  const copyPath = async () => {
    try {
      await invoke('copy_to_clipboard', { text: profilePath });
      setPathCopied(true);
      window.setTimeout(() => setPathCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const searchResult = matchSettingsSearch(
    searchQuery,
    (key) => t(key),
    {
      shiftClickEnabled: settings.shift_click_enabled,
      clipboardSelectionEnabled: settings.clipboard_selection_enabled,
      useMyMemory: settings.use_mymemory,
      isWindows,
    },
    { uiLanguages: LANGUAGE_OPTIONS.map((language) => language.label) }
  );
  const searchActive = searchResult.tokens.length > 0;
  const resultCount = searchResult.matchedIds.size;
  const visible = (id: string) => !searchActive || searchResult.matchedIds.has(id);
  const sectionVisible = (section: SettingsSearchSection) =>
    !searchActive || searchResult.matchedSections.has(section);
  const shownSections = SETTINGS_SEARCH_SECTION_ORDER.filter((section) => sectionVisible(section));
  const dividerAfter = (section: SettingsSearchSection) => {
    const index = shownSections.indexOf(section);
    return index >= 0 && index < shownSections.length - 1;
  };

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setSearchFocusSignal((current) => current + 1);
  }, []);

  useEffect(() => {
    const active = searchQuery.trim().length > 0;
    if (active) {
      if (!wasSearchingRef.current) {
        savedScrollRef.current = scrollRef.current?.scrollTop ?? 0;
      }
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    } else if (wasSearchingRef.current) {
      const saved = savedScrollRef.current;
      window.requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = saved;
      });
    }
    wasSearchingRef.current = active;
  }, [searchQuery]);

  useEffect(() => {
    const onEscapeKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.context-menu, .confirm-backdrop, .help-menu')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-shortcut-recorder]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (searchQuery.trim()) clearSearch();
      else onClose();
    };
    window.addEventListener('keydown', onEscapeKeyDown, true);
    return () => window.removeEventListener('keydown', onEscapeKeyDown, true);
  }, [searchQuery, clearSearch, onClose]);

  useEffect(() => {
    const onSearchKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('.context-menu, .confirm-backdrop, .help-menu')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-shortcut-recorder]')) return;
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        setSearchFocusSignal((current) => current + 1);
      }
    };
    window.addEventListener('keydown', onSearchKeyDown, true);
    return () => window.removeEventListener('keydown', onSearchKeyDown, true);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border/60 px-3 py-2">
        <div className="search-box group px-2.5 py-1.5">
          <Search size={14} className="search-icon mr-2 shrink-0" aria-hidden="true" />
          <TextField
            type="search"
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={t('settings.searchPlaceholder')}
            ariaLabel={t('settings.searchPlaceholder')}
            aria-keyshortcuts="Control+F"
            className="search-input"
            autoFocus
            focusSignal={searchFocusSignal}
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              className="search-clear ml-1"
              aria-label={t('settings.clearSearch')}
              onMouseDown={(event) => event.preventDefault()}
              onClick={clearSearch}
            >
              <X size={12} />
            </button>
          )}
          <span className="search-underline" aria-hidden="true" />
        </div>
      </div>

      <div ref={scrollRef} className="scroll-area space-y-4">
        {searchActive && (
          <p
            className="settings-search-status px-1 text-[12.5px] leading-snug text-muted-foreground"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {resultCount > 0
              ? t('settings.searchResults', { count: resultCount })
              : t('settings.searchEmpty')}
          </p>
        )}

        {sectionVisible('general') && (
          <Section
            title={t('settings.sections.general')}
            description={searchActive ? undefined : t('settings.sectionDescriptions.general')}
          >
            {/* The interface language comes first: it is the setting a new user is
                most likely to reach for, and it changes every other label here. */}
            {visible('general.language') && (
              <div className="space-y-1" data-settings-search-unit="general.language">
                <div className="text-[13px]">{t('settings.uiLanguage')}</div>
                <select
                  value={settings.ui_language}
                  onChange={(event) => update({ ui_language: event.target.value })}
                  aria-label={t('settings.uiLanguage')}
                  className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
                >
                  {LANGUAGE_OPTIONS.map((language) => (
                    <option key={language.value} value={language.value}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(visible('general.theme') || visible('general.tint')) && (
              <div className="space-y-3 rounded-xl border border-border p-3">
                {visible('general.theme') && (
                  <div className="space-y-1" data-settings-search-unit="general.theme">
                    <div className="text-[13px]">{t('settings.theme')}</div>
                    <p className="text-[11.5px] text-muted-foreground">
                      {t('settings.themeDescription')}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {THEMES.map((theme) => {
                        const previewTheme = theme === 'system' ? effectiveTheme : theme;
                        const previewAccent = `hsl(${fillOf(getTint(settings.accent_tint), previewTheme)})`;
                        const label =
                          theme === 'system'
                            ? t('settings.systemResolved', {
                                face: t(`settings.themes.${effectiveTheme}`),
                              })
                            : t(`settings.themes.${theme}`);
                        return (
                          <button
                            key={theme}
                            type="button"
                            onClick={() => update({ theme })}
                            aria-pressed={settings.theme === theme}
                            className={`rounded-lg border p-1.5 transition-colors ${
                              settings.theme === theme
                                ? 'border-primary/60 bg-primary/10'
                                : 'border-border hover:bg-accent/60'
                            }`}
                          >
                            <span
                              className={`theme-preview ${previewTheme}`}
                              style={{ '--preview-accent': previewAccent } as CSSProperties}
                              aria-hidden="true"
                            >
                              <span className="theme-preview-rail">
                                <span className="theme-preview-pip is-accent" />
                                <span className="theme-preview-pip" />
                                <span className="theme-preview-pip is-short" />
                              </span>
                              <span className="theme-preview-body">
                                <span className="theme-preview-line" />
                                <span className="theme-preview-line is-dim" />
                                <span className="theme-preview-line is-short" />
                                <span className="theme-preview-chip" />
                              </span>
                            </span>
                            <span className="mt-1 block truncate text-center text-[12px]">
                              {label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {visible('general.tint') && (
                  <div data-settings-search-unit="general.tint">
                    <TintPicker
                      settings={settings}
                      effectiveTheme={effectiveTheme}
                      onChange={update}
                    />
                  </div>
                )}
              </div>
            )}

            <div className={`grid gap-2 ${searchActive ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {visible('general.sourceLanguage') && (
                <div className="space-y-1" data-settings-search-unit="general.sourceLanguage">
                  <div className="text-[13px]">{t('panel.sourceLanguage')}</div>
                  <select
                    value={settings.source_language}
                    onChange={(event) => update({ source_language: event.target.value })}
                    aria-label={t('panel.sourceLanguage')}
                    className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
                  >
                    <option value="auto">{t('panel.autoDetect')}</option>
                    {SOURCE_LANGUAGES.map((language) => (
                      <option key={language.value} value={language.value}>
                        {language.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {visible('general.targetLanguage') && (
                <div className="space-y-1" data-settings-search-unit="general.targetLanguage">
                  <div className="text-[13px]">{t('settings.targetLanguage')}</div>
                  <select
                    value={settings.target_language}
                    onChange={(event) => update({ target_language: event.target.value })}
                    aria-label={t('settings.targetLanguage')}
                    className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
                  >
                    {SOURCE_LANGUAGES.filter((language) => language.value !== 'auto').map(
                      (language) => (
                        <option key={language.value} value={language.value}>
                          {language.label}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}
            </div>

            {visible('general.showOnboarding') && (
              <div
                className="flex flex-wrap gap-1.5"
                data-settings-search-unit="general.showOnboarding"
              >
                <button
                  type="button"
                  onClick={onShowOnboarding}
                  className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
                >
                  <BookOpen size={11} />
                  {t('settings.showOnboarding')}
                </button>
              </div>
            )}
          </Section>
        )}

        {dividerAfter('general') && <div className="divider" />}

        {sectionVisible('shortcuts') && (
          <Section
            title={t('settings.sections.shortcuts')}
            description={searchActive ? undefined : t('settings.sectionDescriptions.shortcuts')}
          >
            {visible('shortcuts.lookup') && (
              <ShortcutField
                unit="shortcuts.lookup"
                label={t('settings.lookupShortcut')}
                value={settings.lookup_shortcut}
                other={settings.search_shortcut}
                status={shortcutReport.lookup}
                hint={t('settings.shortcutHint')}
                onChange={(next) => update({ lookup_shortcut: next })}
              />
            )}
            {visible('shortcuts.search') && (
              <ShortcutField
                unit="shortcuts.search"
                label={t('settings.searchShortcut')}
                value={settings.search_shortcut}
                other={settings.lookup_shortcut}
                status={shortcutReport.search}
                onChange={(next) => update({ search_shortcut: next })}
              />
            )}
          </Section>
        )}

        {dividerAfter('shortcuts') && <div className="divider" />}

        {sectionVisible('capture') && (
          <Section
            title={t('settings.sections.capture')}
            description={searchActive ? undefined : t('settings.sectionDescriptions.capture')}
          >
            {visible('capture.shiftClick') && (
              <div className="space-y-2" data-settings-search-unit="capture.shiftClick">
                <Toggle
                  checked={settings.shift_click_enabled}
                  onChange={(next) => update({ shift_click_enabled: next })}
                  label={t('settings.shiftClick')}
                  hint={t('settings.shiftClickHint')}
                />
                {settings.shift_click_enabled && (
                  <div className="flex items-center gap-2 pl-6">
                    <span className="text-[12.5px] text-muted-foreground">
                      {t('settings.modifier')}
                    </span>
                    <div className="flex gap-1">
                      {MODIFIERS.map((modifier) => (
                        <button
                          key={modifier}
                          type="button"
                          onClick={() => update({ shift_click_modifier: modifier })}
                          className={`rounded-md border px-1.5 py-0.5 text-[12px] transition-colors ${
                            settings.shift_click_modifier === modifier
                              ? 'border-primary/60 bg-primary/15 text-primary'
                              : 'border-border hover:bg-accent/60'
                          }`}
                        >
                          {modifier}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {settings.shift_click_enabled && (
                  <div className="flex items-center gap-2 pl-6">
                    <span className="text-[12.5px] text-muted-foreground">
                      {t('settings.clickButton')}
                    </span>
                    <div className="flex gap-1">
                      {CLICK_BUTTONS.map((button) => (
                        <button
                          key={button}
                          type="button"
                          onClick={() => update({ shift_click_button: button })}
                          className={`rounded-md border px-1.5 py-0.5 text-[12px] transition-colors ${
                            settings.shift_click_button === button
                              ? 'border-primary/60 bg-primary/15 text-primary'
                              : 'border-border hover:bg-accent/60'
                          }`}
                        >
                          {t(
                            button === 'left'
                              ? 'settings.clickButtonLeft'
                              : 'settings.clickButtonRight'
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {settings.shift_click_enabled && (
                  <p className="pl-6 text-[12px] leading-snug text-muted-foreground">
                    {t('settings.clickCost')}
                  </p>
                )}
                {settings.shift_click_enabled && !isWindows && (
                  <p className="pl-6 text-[12px] leading-snug text-destructive">
                    {t('settings.shiftClickUnavailable')}
                  </p>
                )}
              </div>
            )}
            {visible('capture.clipboardSelection') && (
              <div className="space-y-2" data-settings-search-unit="capture.clipboardSelection">
                <Toggle
                  checked={settings.clipboard_selection_enabled}
                  onChange={(next) => update({ clipboard_selection_enabled: next })}
                  label={t('settings.clipboardSelection')}
                  hint={t('settings.clipboardSelectionHint')}
                />
                {settings.clipboard_selection_enabled && (
                  <p className="pl-6 text-[12px] leading-snug text-muted-foreground">
                    {t('settings.clipboardSelectionCost')}
                  </p>
                )}
                {settings.clipboard_selection_enabled && !isWindows && (
                  <p className="pl-6 text-[12px] leading-snug text-destructive">
                    {t('settings.clipboardSelectionUnavailable')}
                  </p>
                )}
              </div>
            )}
            {visible('capture.pinByDefault') && (
              <Toggle
                unit="capture.pinByDefault"
                checked={settings.pin_by_default}
                onChange={(next) => update({ pin_by_default: next })}
                label={t('settings.pinByDefault')}
              />
            )}
            {visible('capture.copyOnClick') && (
              <Toggle
                unit="capture.copyOnClick"
                checked={settings.copy_on_click}
                onChange={(next) => update({ copy_on_click: next })}
                label={t('settings.copyOnClick')}
              />
            )}
            {/* On by default, like CyberPaste: the panel is a transient surface. */}
            {visible('capture.hideOnBlur') && (
              <Toggle
                unit="capture.hideOnBlur"
                checked={settings.hide_on_blur}
                onChange={(next) => update({ hide_on_blur: next })}
                label={t('settings.hideOnBlur')}
                hint={t('settings.hideOnBlurDesc')}
              />
            )}
          </Section>
        )}

        {dividerAfter('capture') && <div className="divider" />}

        {sectionVisible('providers') && (
          <Section title={t('settings.sections.providers')}>
            {!searchActive && (
              <p className="px-1 text-[12px] leading-snug text-muted-foreground">
                {t('settings.providersIntro')}
              </p>
            )}
            {visible('providers.google') && (
              <Toggle
                unit="providers.google"
                checked={settings.use_google_translate}
                onChange={(next) => update({ use_google_translate: next })}
                label={t('settings.google')}
                hint={t('settings.googleHint')}
              />
            )}
            {visible('providers.myMemory') && (
              <div className="space-y-2" data-settings-search-unit="providers.myMemory">
                <Toggle
                  checked={settings.use_mymemory}
                  onChange={(next) => update({ use_mymemory: next })}
                  label={t('settings.mymemory')}
                  hint={t('settings.mymemoryHint')}
                />
                {settings.use_mymemory && (
                  <div className="pl-6">
                    <TextField
                      value={settings.mymemory_email}
                      onChange={(next) => update({ mymemory_email: next })}
                      placeholder={t('settings.mymemoryEmail')}
                      className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
                    />
                  </div>
                )}
              </div>
            )}
            {visible('providers.datamuse') && (
              <Toggle
                unit="providers.datamuse"
                checked={settings.use_datamuse}
                onChange={(next) => update({ use_datamuse: next })}
                label={t('settings.datamuse')}
                hint={t('settings.datamuseHint')}
              />
            )}
            {visible('providers.wiktionary') && (
              <Toggle
                unit="providers.wiktionary"
                checked={settings.use_wiktionary}
                onChange={(next) => update({ use_wiktionary: next })}
                label={t('settings.wiktionary')}
                hint={t('settings.wiktionaryHint')}
              />
            )}
          </Section>
        )}

        {dividerAfter('providers') && <div className="divider" />}

        {sectionVisible('data') && (
          <Section
            title={t('settings.sections.data')}
            description={searchActive ? undefined : t('settings.sectionDescriptions.data')}
          >
            {visible('data.historyLimit') && (
              <div
                className="flex items-center gap-2"
                data-settings-search-unit="data.historyLimit"
              >
                <span className="text-[13px]">{t('settings.historyLimit')}</span>
                <TextField
                  type="number"
                  min={50}
                  max={5000}
                  step={50}
                  value={historyLimitDraft}
                  onChange={changeHistoryLimit}
                  onBlur={settleHistoryLimit}
                  ariaLabel={t('settings.historyLimit')}
                  className="w-20 rounded-lg border border-border bg-input px-2 py-0.5 text-[13px] outline-none focus:border-primary/60"
                />
              </div>
            )}
            {visible('data.clearCache') && (
              <button
                type="button"
                data-settings-search-unit="data.clearCache"
                onClick={() => void clearCache()}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
              >
                {cacheCleared ? <Check size={11} /> : <Trash2 size={11} />}
                {cacheCleared ? t('settings.cacheCleared') : t('settings.clearCache')}
              </button>
            )}
            {visible('data.profilePath') && (
              <div className="space-y-1" data-settings-search-unit="data.profilePath">
                <div className="text-[12px] tracking-wide text-muted-foreground">
                  {t('settings.profilePath')}
                </div>
                <div className="flex items-center gap-1">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-input px-1.5 py-1 text-[12px]">
                    {profilePath || '—'}
                  </code>
                  <Tooltip label={t('settings.copyPath')}>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void copyPath()}
                      aria-label={t('settings.copyPath')}
                    >
                      {pathCopied ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                  </Tooltip>
                </div>
              </div>
            )}
          </Section>
        )}

        {dividerAfter('data') && <div className="divider" />}

        {sectionVisible('about') && (
          <Section
            title={t('settings.sections.about')}
            description={searchActive ? undefined : t('settings.sectionDescriptions.about')}
          >
            {visible('about.info') && (
              <div className="space-y-1 px-1" data-settings-search-unit="about.info">
                <div className="flex items-center gap-1.5">
                  <BrandIcon className="h-4 w-4 shrink-0 select-none" />
                  <BrandWordmark className="text-[12.5px] leading-none" />
                  <span className="text-[12px] tabular-nums text-muted-foreground">
                    {t('settings.version', { version: appVersion || '—' })}
                  </span>
                </div>
                <p className="text-[12px] leading-snug text-muted-foreground">
                  {t('settings.license')} · {t('settings.madeBy')}
                </p>
              </div>
            )}
            {visible('about.autoUpdate') && (
              <Toggle
                unit="about.autoUpdate"
                checked={settings.auto_check_updates}
                onChange={(next) => update({ auto_check_updates: next })}
                label={t('settings.autoUpdate')}
                hint={t('settings.autoUpdateHint')}
              />
            )}
            {visible('about.showSuiteRecommendations') && (
              <Toggle
                unit="about.showSuiteRecommendations"
                checked={settings.show_suite_recommendations}
                onChange={(next) => update({ show_suite_recommendations: next })}
                label={t('settings.showSuiteRecommendations')}
                hint={t('settings.showSuiteRecommendationsHint')}
              />
            )}
            <div className="flex flex-wrap gap-1.5">
              {visible('about.checkUpdates') && (
                <button
                  type="button"
                  data-settings-search-unit="about.checkUpdates"
                  onClick={onCheckUpdates}
                  className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
                >
                  <RefreshCw size={11} />
                  {t('settings.checkNow')}
                </button>
              )}
              {visible('about.open') && (
                <button
                  type="button"
                  data-settings-search-unit="about.open"
                  onClick={onShowAbout}
                  className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
                >
                  <Info size={11} />
                  {t('about.open')}
                </button>
              )}
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}
