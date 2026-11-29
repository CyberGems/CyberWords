import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import {
  ArrowLeft,
  BookOpen,
  History,
  Pin,
  PinOff,
  Search,
  Settings2,
  Volume2,
  X,
} from 'lucide-react';

import { useTheme } from './hooks/useTheme';
import { TextField } from './components/TextField';
import { LookupResult, langLabel } from './components/LookupResult';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import type { Capture, PanelView, Settings, WordEntry } from './types';

/** Panel dimensions per view; the Rust side positions the window. */
const PANEL_SIZE: Record<PanelView, { width: number; height: number }> = {
  lookup: { width: 430, height: 460 },
  search: { width: 430, height: 460 },
  history: { width: 430, height: 520 },
  settings: { width: 430, height: 620 },
};

const DEFAULT_SETTINGS: Settings = {
  ui_language: 'en',
  target_language: 'es',
  theme: 'cyberwords',
  lookup_shortcut: 'Ctrl+Shift+D',
  search_shortcut: 'Ctrl+Shift+F',
  shift_click_enabled: false,
  shift_click_modifier: 'Shift',
  use_google_translate: true,
  use_mymemory: true,
  use_datamuse: true,
  use_wiktionary: true,
  mymemory_email: '',
  pin_by_default: false,
  copy_on_click: true,
  history_limit: 500,
};

export default function App() {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<PanelView>('search');
  const [query, setQuery] = useState('');
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [captureInfo, setCaptureInfo] = useState<Capture | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const focusSearch = () => setFocusSignal((current) => current + 1);
  // The event subscription below must always call the latest lookup closure;
  // capturing it directly would keep the first render's target language.
  const lookupRef = useRef<(word: string) => Promise<void>>(async () => {});

  useTheme(settings.theme);

  // -- settings ----------------------------------------------------------
  useEffect(() => {
    void invoke<Settings>('get_settings')
      .then((loaded) => {
        setSettings(loaded);
        setPinned(loaded.pin_by_default);
      })
      .catch(() => setSettings(DEFAULT_SETTINGS));
  }, []);

  useEffect(() => {
    if (settings.ui_language && i18n.language !== settings.ui_language) {
      void i18n.changeLanguage(settings.ui_language);
    }
  }, [settings.ui_language, i18n]);

  const persistSettings = useCallback(async (next: Settings) => {
    setSettings(next);
    try {
      await invoke('save_settings', { settings: next });
    } catch {
      /* the UI keeps the new value; the next save retries */
    }
  }, []);

  // -- lookup ------------------------------------------------------------
  const runLookup = useCallback(
    async (word: string) => {
      const clean = word.trim();
      if (!clean) return;
      setQuery(clean);
      setLoading(true);
      setError(null);
      setEntry(null);
      setView('lookup');
      try {
        const result = await invoke<WordEntry>('lookup_word', {
          word: clean,
          target: settings.target_language,
        });
        setEntry(result);
      } catch (failure) {
        setError(String(failure));
      } finally {
        setLoading(false);
      }
    },
    [settings.target_language]
  );

  useEffect(() => {
    lookupRef.current = runLookup;
  }, [runLookup]);

  // -- panel sizing ------------------------------------------------------
  useEffect(() => {
    const size = PANEL_SIZE[view];
    void invoke('place_panel', { width: size.width, height: size.height }).catch(() => {});
  }, [view]);

  // -- events from the backend -------------------------------------------
  const acceptCapture = useCallback((captured: Capture) => {
    setCaptureInfo(captured);
    setView('lookup');
    // The field must show what was captured, not the previous query.
    setQuery(captured.word);
    void lookupRef.current(captured.word);
  }, []);

  // A hotkey can fire before this webview attaches its listeners. The backend
  // holds the capture for exactly that case, so ask once on mount and whenever
  // the panel is reopened in lookup mode.
  const drainPendingCapture = useCallback(async () => {
    try {
      const pending = await invoke<Capture | null>('take_pending_capture');
      if (pending && pending.word) acceptCapture(pending);
    } catch {
      /* no pending capture, or the command is unavailable */
    }
  }, [acceptCapture]);

  useEffect(() => {
    void drainPendingCapture();
  }, [drainPendingCapture]);

  useEffect(() => {
    const unlistenWord = listen<Capture>('capture-word', (event) => {
      acceptCapture(event.payload);
    });
    const unlistenFail = listen('capture-failed', () => {
      setView('search');
      setError(t('panel.noWordUnderCursor'));
    });
    const unlistenMode = listen<string>('panel-mode', (event) => {
      setView(event.payload as PanelView);
      if (event.payload === 'search') {
        window.setTimeout(() => setFocusSignal((current) => current + 1), 60);
      }
      if (event.payload === 'lookup') {
        void drainPendingCapture();
      }
    });
    return () => {
      void unlistenWord.then((off) => off());
      void unlistenFail.then((off) => off());
      void unlistenMode.then((off) => off());
    };
  }, [t, acceptCapture, drainPendingCapture]);

  // -- keyboard ----------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (view === 'lookup' || view === 'history' || view === 'settings') {
          setView('search');
          return;
        }
        void invoke('hide_panel');
      }
      // A bare printable key in search mode lands in the field.
      if (view !== 'search' && !event.ctrlKey && !event.altKey && event.key.length === 1) {
        setView('search');
        window.setTimeout(() => setFocusSignal((current) => current + 1), 30);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [view]);

  // -- actions -----------------------------------------------------------
  const copyTerm = useCallback(
    async (term: string) => {
      if (!settings.copy_on_click) {
        void runLookup(term);
        return;
      }
      try {
        await invoke('copy_to_clipboard', { text: term });
      } catch {
        /* nothing else to do */
      }
    },
    [settings.copy_on_click, runLookup]
  );

  const togglePin = useCallback(async () => {
    setPinned((current) => !current);
  }, []);

  // Pronunciation uses the entry's own source language when the providers
  // detected one, so the accent matches the word.
  const pronounceWord = useCallback(async () => {
    const word = entry?.query ?? query;
    if (!word.trim()) return;
    const language = entry?.source_lang || settings.target_language;
    setSpeaking(true);
    try {
      await invoke('pronounce', { text: word, language });
    } catch {
      /* the backend already fell back; nothing else to show */
    } finally {
      window.setTimeout(() => setSpeaking(false), 600);
    }
  }, [entry, query, settings.target_language]);

  const headerTitle = useMemo(() => {
    if (view === 'settings') return t('settings.title');
    if (view === 'history') return t('history.title');
    if (view === 'lookup' && entry) return entry.query;
    return t('panel.searchTitle');
  }, [view, entry, t]);

  const showBack = view !== 'search';

  return (
    <div className="panel-surface select-none">
      {/* Header ------------------------------------------------------- */}
      <header className="panel-header" data-tauri-drag-region>
        {showBack && (
          <button
            type="button"
            className="icon-button"
            onClick={() => setView('search')}
            title={t('common.back')}
            aria-label={t('common.back')}
          >
            <ArrowLeft size={13} />
          </button>
        )}

        {view === 'lookup' && entry ? (
          <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <h1 className="word-heading">{entry.query}</h1>
            {entry.phonetic && (
              <span className="truncate text-[10px] text-muted-foreground">{entry.phonetic}</span>
            )}
            <span className="lang-chip ml-auto shrink-0">
              {langLabel(entry.source_lang)} → {langLabel(entry.target_lang)}
            </span>
          </div>
        ) : view === 'lookup' ? (
          <h1 className="word-heading flex-1">{query}</h1>
        ) : (
          <h1 className="flex-1 truncate text-[12px] font-medium text-muted-foreground">
            {headerTitle}
          </h1>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {view === 'lookup' && (
            <button
              type="button"
              className={`icon-button${speaking ? 'is-active' : ''}`}
              onClick={() => void pronounceWord()}
              title={t('panel.pronounce')}
              aria-label={t('panel.pronounce')}
            >
              <Volume2 size={12} />
            </button>
          )}
          {view === 'lookup' && (
            <button
              type="button"
              className={`icon-button${pinned ? 'is-active' : ''}`}
              onClick={() => void togglePin()}
              title={pinned ? t('panel.unpin') : t('panel.pin')}
              aria-label={pinned ? t('panel.unpin') : t('panel.pin')}
              aria-pressed={pinned}
            >
              {pinned ? <Pin size={12} /> : <PinOff size={12} />}
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            onClick={() => setView('history')}
            title={t('history.title')}
            aria-label={t('history.title')}
          >
            <History size={12} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => setView('settings')}
            title={t('settings.title')}
            aria-label={t('settings.title')}
          >
            <Settings2 size={12} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => void invoke('hide_panel')}
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            <X size={12} />
          </button>
        </div>
      </header>

      {/* Search bar --------------------------------------------------- */}
      {(view === 'search' || view === 'lookup') && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
          <Search size={13} className="shrink-0 text-muted-foreground" />
          <TextField
            value={query}
            onChange={setQuery}
            placeholder={t('panel.lookupPlaceholder')}
            className="search-input"
            autoFocus={view === 'search'}
            focusSignal={focusSignal}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runLookup(query);
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-button"
              onClick={() => {
                setQuery('');
                setEntry(null);
                setError(null);
                focusSearch();
              }}
              title={t('common.clear')}
              aria-label={t('common.clear')}
            >
              <X size={11} />
            </button>
          )}
        </div>
      )}

      {/* Body --------------------------------------------------------- */}
      {view === 'lookup' && (
        <LookupResult
          entry={entry}
          loading={loading}
          error={error}
          onTermClick={(term) => void copyTerm(term)}
        />
      )}

      {view === 'search' && (
        <div className="scroll-area flex flex-col items-center justify-center gap-3 text-center">
          <BookOpen size={22} className="text-muted-foreground/50" />
          <p className="max-w-[280px] text-[11px] leading-relaxed text-muted-foreground">
            {t('panel.noWordHint', { shortcut: settings.lookup_shortcut })}
          </p>
          {captureInfo && (
            <p className="text-[10px] text-muted-foreground/60">
              {t('panel.listenSource', {
                method: captureInfo.source.toUpperCase(),
                ms: captureInfo.elapsed_ms,
              })}
            </p>
          )}
        </div>
      )}

      {view === 'history' && <HistoryView onSelect={(word) => void runLookup(word)} />}

      {view === 'settings' && (
        <SettingsView settings={settings} onChange={(next) => void persistSettings(next)} />
      )}
    </div>
  );
}
