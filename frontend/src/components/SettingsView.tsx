import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Check, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import type { Settings } from '../types';
import { TextField } from './TextField';
import { Tooltip } from './Tooltip';
import { SOURCE_LANGUAGES } from '../data/languages';
import { LANGUAGE_OPTIONS } from '../i18n/languages';
import { ContextMenu, useTextFieldContextMenu } from './ContextMenu';
import { TintPicker } from './TintPicker';

interface SettingsViewProps {
  settings: Settings;
  /** The face `system` resolved to, so its button can say which one is up. */
  effectiveTheme: 'cyberwords' | 'gray' | 'light';
  onChange: (next: Settings) => void;
  onCheckUpdates: () => void;
  onShowOnboarding: () => void;
}

const THEMES = ['cyberwords', 'gray', 'light', 'system'] as const;

const CLICK_BUTTONS = ['left', 'right'] as const;
// The hook supports exactly these three; the list drives what Settings offers.
const MODIFIERS = ['Ctrl', 'Alt', 'Shift'];

/** The click hook is Win32-only, so other platforms see why it is inert. */
const isWindows = navigator.userAgent.includes('Windows');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {title}
      </h3>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 hover:bg-accent/40">
      <input
        type="checkbox"
        className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-[13px] leading-snug">{label}</span>
        {hint && (
          <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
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
  onChange,
  label,
  hint,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { menuPos, options, closeMenu, onContextMenu, handleChange } = useTextFieldContextMenu(
    inputRef,
    value,
    onChange
  );

  return (
    <div className="space-y-1">
      <div className="text-[13px] leading-snug">{label}</div>
      <input
        ref={inputRef}
        type="text"
        readOnly
        value={value}
        onKeyDown={(event) => {
          event.preventDefault();
          const parts: string[] = [];
          if (event.ctrlKey) parts.push('Ctrl');
          if (event.altKey) parts.push('Alt');
          if (event.shiftKey) parts.push('Shift');
          if (event.metaKey) parts.push('Super');
          const key = event.key;
          if (!['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
            parts.push(key.length === 1 ? key.toUpperCase() : key);
            if (parts.length >= 2) onChange(parts.join('+'));
          }
        }}
        onContextMenu={onContextMenu}
        onChange={(event) => handleChange(event as React.ChangeEvent<HTMLInputElement>)}
        className="w-full cursor-pointer rounded-lg border border-border bg-input px-2 py-1 text-[13px] tabular-nums outline-none focus:border-primary/60"
      />
      {hint && <p className="text-[12px] leading-snug text-muted-foreground">{hint}</p>}
      <ContextMenu position={menuPos} options={options} onClose={closeMenu} />
    </div>
  );
}

export function SettingsView({
  settings,
  effectiveTheme,
  onChange,
  onCheckUpdates,
  onShowOnboarding,
}: SettingsViewProps) {
  const { t } = useTranslation();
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

  return (
    <div className="scroll-area space-y-4">
      <Section title={t('settings.sections.general')}>
        {/* The interface language comes first: it is the setting a new user is
            most likely to reach for, and it changes every other label here. */}
        <div className="space-y-1">
          <div className="text-[13px]">{t('settings.uiLanguage')}</div>
          <select
            value={settings.ui_language}
            onChange={(event) => update({ ui_language: event.target.value })}
            className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
          >
            {LANGUAGE_OPTIONS.map((language) => (
              <option key={language.value} value={language.value}>
                {language.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <div className="text-[13px]">{t('settings.theme')}</div>
          <div className="flex gap-1">
            {THEMES.map((theme) => (
              <button
                key={theme}
                type="button"
                onClick={() => update({ theme })}
                className={`flex-1 rounded-lg border px-1.5 py-1 text-[12.5px] transition-colors ${
                  settings.theme === theme
                    ? 'border-primary/60 bg-primary/15 text-primary'
                    : 'border-border hover:bg-accent/60'
                }`}
              >
                {theme === 'system'
                  ? t('settings.systemResolved', { face: t(`settings.themes.${effectiveTheme}`) })
                  : t(`settings.themes.${theme}`)}
              </button>
            ))}
          </div>

          <div className="pt-1">
            <TintPicker settings={settings} effectiveTheme={effectiveTheme} onChange={update} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <div className="text-[13px]">{t('panel.sourceLanguage')}</div>
            <select
              value={settings.source_language}
              onChange={(event) => update({ source_language: event.target.value })}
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
          <div className="space-y-1">
            <div className="text-[13px]">{t('settings.targetLanguage')}</div>
            <select
              value={settings.target_language}
              onChange={(event) => update({ target_language: event.target.value })}
              className="w-full rounded-lg border border-border bg-input px-2 py-1 text-[13px] outline-none focus:border-primary/60"
            >
              {SOURCE_LANGUAGES.filter((language) => language.value !== 'auto').map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Section>

      <div className="divider" />

      <Section title={t('settings.sections.shortcuts')}>
        <ShortcutField
          label={t('settings.lookupShortcut')}
          value={settings.lookup_shortcut}
          hint={t('settings.shortcutHint')}
          onChange={(next) => update({ lookup_shortcut: next })}
        />
        <ShortcutField
          label={t('settings.searchShortcut')}
          value={settings.search_shortcut}
          onChange={(next) => update({ search_shortcut: next })}
        />
      </Section>

      <div className="divider" />

      <Section title={t('settings.sections.capture')}>
        <Toggle
          checked={settings.shift_click_enabled}
          onChange={(next) => update({ shift_click_enabled: next })}
          label={t('settings.shiftClick')}
          hint={t('settings.shiftClickHint')}
        />
        {settings.shift_click_enabled && (
          <div className="flex items-center gap-2 pl-6">
            <span className="text-[12.5px] text-muted-foreground">{t('settings.modifier')}</span>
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
            <span className="text-[12.5px] text-muted-foreground">{t('settings.clickButton')}</span>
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
                  {t(button === 'left' ? 'settings.clickButtonLeft' : 'settings.clickButtonRight')}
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
        <Toggle
          checked={settings.pin_by_default}
          onChange={(next) => update({ pin_by_default: next })}
          label={t('settings.pinByDefault')}
        />
        <Toggle
          checked={settings.copy_on_click}
          onChange={(next) => update({ copy_on_click: next })}
          label={t('settings.copyOnClick')}
        />
        {/* On by default, like CyberPaste: the panel is a transient surface. */}
        <Toggle
          checked={settings.hide_on_blur}
          onChange={(next) => update({ hide_on_blur: next })}
          label={t('settings.hideOnBlur')}
          hint={t('settings.hideOnBlurDesc')}
        />
      </Section>

      <div className="divider" />

      <Section title={t('settings.sections.providers')}>
        <p className="px-1 text-[12px] leading-snug text-muted-foreground">
          {t('settings.providersIntro')}
        </p>
        <Toggle
          checked={settings.use_google_translate}
          onChange={(next) => update({ use_google_translate: next })}
          label={t('settings.google')}
          hint={t('settings.googleHint')}
        />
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
        <Toggle
          checked={settings.use_datamuse}
          onChange={(next) => update({ use_datamuse: next })}
          label={t('settings.datamuse')}
          hint={t('settings.datamuseHint')}
        />
        <Toggle
          checked={settings.use_wiktionary}
          onChange={(next) => update({ use_wiktionary: next })}
          label={t('settings.wiktionary')}
          hint={t('settings.wiktionaryHint')}
        />
      </Section>

      <div className="divider" />

      <Section title={t('settings.sections.data')}>
        <div className="flex items-center gap-2">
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
        <button
          type="button"
          onClick={() => void clearCache()}
          className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
        >
          {cacheCleared ? <Check size={11} /> : <Trash2 size={11} />}
          {cacheCleared ? t('settings.cacheCleared') : t('settings.clearCache')}
        </button>
        <div className="space-y-1">
          <div className="text-[12px] uppercase tracking-wide text-muted-foreground">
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
      </Section>

      <div className="divider" />

      <Section title={t('settings.sections.about')}>
        <div className="space-y-1 px-1">
          <p className="text-[12px] leading-snug text-muted-foreground">
            CyberWords · {t('settings.license')} · {t('settings.madeBy')}
          </p>
          <p className="text-[12px] tabular-nums text-muted-foreground">
            {t('settings.version', { version: appVersion || '—' })}
          </p>
        </div>
        <Toggle
          checked={settings.auto_check_updates}
          onChange={(next) => update({ auto_check_updates: next })}
          label={t('settings.autoUpdate')}
          hint={t('settings.autoUpdateHint')}
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onCheckUpdates}
            className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
          >
            <RefreshCw size={11} />
            {t('settings.checkNow')}
          </button>
          <button
            type="button"
            onClick={onShowOnboarding}
            className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
          >
            <BookOpen size={11} />
            {t('settings.showOnboarding')}
          </button>
        </div>
      </Section>
    </div>
  );
}
