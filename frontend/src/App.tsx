import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Globe,
  History,
  Pin,
  PinOff,
  Search,
  Settings2,
  X,
} from 'lucide-react';

import { useTheme } from './hooks/useTheme';
import { TITLEBAR_HOTKEYS, chordFromEvent, isSpaceKey } from './lib/hotkeys';
import { createLookupTickets } from './lib/lookupTickets';
import { mergeBackendOwnedSettings, toSettingsUpdate } from './lib/settingsOwnership';
import { localizeAppError } from './lib/backendErrors';
import { copyDiagnosticInfo } from './lib/diagnostics';
import { SOURCE_LANGUAGES, TARGET_LANGUAGES } from './data/languages';
import { AboutView } from './components/AboutView';
import { BrandIcon, BrandWordmark } from './components/BrandIcon';
import { TextField } from './components/TextField';
import { Tooltip } from './components/Tooltip';
import { LookupResult, isPhrase, langLabel, speechKey } from './components/LookupResult';
import { HelpMenu } from './components/HelpMenu';
import { HistoryView } from './components/HistoryView';
import { OnboardingView } from './components/OnboardingView';
import { SettingsView } from './components/SettingsView';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TrayMenuView } from './components/TrayMenuView';
import { UpdateView } from './components/UpdateView';
import type {
  Capture,
  PanelView,
  SaveSettingsResult,
  Settings,
  ShortcutReport,
  TrayMenuPlacement,
  WordEntry,
} from './types';

/** Panel dimensions per view; the Rust side positions the window. */
const PANEL_SIZE: Record<PanelView, { width: number; height: number }> = {
  lookup: { width: 430, height: 460 },
  search: { width: 430, height: 460 },
  history: { width: 430, height: 520 },
  settings: { width: 430, height: 620 },
  update: { width: 430, height: 480 },
  'tray-menu': { width: 640, height: 640 },
  onboarding: { width: 460, height: 540 },
  about: { width: 430, height: 560 },
};

type AboutReturnView = 'search' | 'lookup' | 'history' | 'settings' | 'update';

const DEFAULT_SETTINGS: Settings = {
  ui_language: 'en',
  source_language: 'auto',
  target_language: 'es',
  theme: 'cyberwords',
  accent_tint: 'cyan',
  lookup_shortcut: 'Alt+Shift+D',
  search_shortcut: 'Alt+Shift+F',
  shift_click_enabled: false,
  shift_click_modifier: 'Alt',
  shift_click_button: 'left',
  clipboard_selection_enabled: false,
  use_google_translate: true,
  use_mymemory: true,
  use_datamuse: true,
  use_wiktionary: true,
  mymemory_email: '',
  pin_by_default: false,
  copy_on_click: true,
  history_limit: 500,
  auto_check_updates: true,
  skipped_update_version: '',
  has_seen_tray_pin_tip: false,
  onboarding_done: true,
  hide_on_blur: true,
  show_suite_recommendations: true,
  pinned: null,
};

const DEFAULT_SHORTCUT_REPORT: ShortcutReport = {
  lookup: 'ok',
  search: 'ok',
};

export default function App() {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [view, setView] = useState<PanelView>('search');
  const [query, setQuery] = useState('');
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [shortcutReport, setShortcutReport] = useState<ShortcutReport>(DEFAULT_SHORTCUT_REPORT);
  const [pinned, setPinned] = useState(false);
  const [onboardingReplay, setOnboardingReplay] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutReturnView, setAboutReturnView] = useState<AboutReturnView>('search');
  const [captureInfo, setCaptureInfo] = useState<Capture | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  // Saves are serialized so the backend applies them in request order, and
  // the ticket makes only the newest response publish its state.
  const saveTickets = useRef(createLookupTickets());
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const confirmedSettingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const confirmedShortcutReportRef = useRef<ShortcutReport>(DEFAULT_SHORTCUT_REPORT);
  const focusSearch = () => setFocusSignal((current) => current + 1);
  // Hiding the panel must not leave focus parked on a header button: the
  // WebView restores it when the window reopens, which would light up the
  // close button and can bring its tooltip back. The search view re-focuses
  // its field from panel-mode when it is the one being shown.
  const blurActiveElement = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }, []);
  const hidePanel = useCallback(() => {
    blurActiveElement();
    void invoke('hide_panel');
  }, [blurActiveElement]);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const replayOnboarding = useCallback(() => {
    setOnboardingReplay(true);
    setView('onboarding');
  }, []);
  const openAbout = useCallback((returnTo: AboutReturnView = 'search') => {
    setAboutReturnView(returnTo);
    setView('about');
  }, []);
  const leaveAbout = useCallback(() => {
    setView(aboutReturnView);
  }, [aboutReturnView]);
  const copyDiagnostics = useCallback(async () => {
    const locale = i18n.resolvedLanguage || i18n.language || settings.ui_language;
    await copyDiagnosticInfo(settings, t, locale);
  }, [i18n.language, i18n.resolvedLanguage, settings, t]);
  // The event subscription below must always call the latest lookup closure;
  // capturing it directly would keep the first render's target language.
  const lookupRef = useRef<(word: string) => Promise<void>>(async () => {});

  const effectiveTheme = useTheme(settings.theme, settings.accent_tint);

  // -- settings ----------------------------------------------------------
  useEffect(() => {
    void invoke<Settings>('get_settings')
      .then((loaded) => {
        setSettings(loaded);
        confirmedSettingsRef.current = loaded;
        // A saved pin, including a saved "off", wins over the preference; only
        // a profile that never chose one follows `pin_by_default`.
        setPinned(loaded.pinned ?? loaded.pin_by_default);
        if (!loaded.onboarding_done) {
          setOnboardingReplay(false);
          setView('onboarding');
        }
      })
      .catch(() => {
        setSettings(DEFAULT_SETTINGS);
        confirmedSettingsRef.current = DEFAULT_SETTINGS;
      })
      .finally(() => setSettingsLoaded(true));
  }, []);

  useEffect(() => {
    void invoke<ShortcutReport>('get_shortcut_report')
      .then((report) => {
        setShortcutReport(report);
        confirmedShortcutReportRef.current = report;
      })
      .catch(() => {
        /* older backend without the report command: keep the optimistic default */
      });
  }, []);

  useEffect(() => {
    if (settings.ui_language && i18n.language !== settings.ui_language) {
      void i18n.changeLanguage(settings.ui_language);
    }
  }, [settings.ui_language, i18n]);

  const persistSettings = useCallback((next: Settings) => {
    setSettings(next);
    const ticket = saveTickets.current.take();
    const run = async () => {
      try {
        const saved = await invoke<SaveSettingsResult>('save_settings', {
          settings: toSettingsUpdate(next),
        });
        confirmedSettingsRef.current = saved.settings;
        confirmedShortcutReportRef.current = saved.shortcuts;
        if (!saveTickets.current.isCurrent(ticket)) return;
        // The backend owns a few fields (pin, skipped update, tray-pin tip)
        // and returns the canonical copy after merging incoming changes.
        setSettings((current) => mergeBackendOwnedSettings(current, saved.settings));
        setShortcutReport(saved.shortcuts);
      } catch {
        if (!saveTickets.current.isCurrent(ticket)) return;
        // The save was rejected: show the last state the backend confirmed
        // instead of leaving a setting that never persisted.
        setSettings(confirmedSettingsRef.current);
        setShortcutReport(confirmedShortcutReportRef.current);
      }
    };
    const chained = saveChainRef.current.then(run, run);
    saveChainRef.current = chained;
    return chained;
  }, []);

  // Backend commands such as skipping an update or acknowledging the tray-pin
  // tip change settings without going through the renderer's save path.
  useEffect(() => {
    const unlisten = listen<Settings>('settings-changed', (event) => {
      if (!event.payload) return;
      const merge = (current: Settings) => mergeBackendOwnedSettings(current, event.payload);
      setSettings(merge);
      confirmedSettingsRef.current = merge(confirmedSettingsRef.current);
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  // -- lookup ------------------------------------------------------------
  // Every lookup takes a ticket. Only the newest ticket may publish its result,
  // so a slow answer cannot overwrite the word the user asked for after it.
  // Pressing Enter twice, or clicking a term while the first request is still
  // in flight, used to let the older response land last.
  const lookupTickets = useRef(createLookupTickets());

  const runLookup = useCallback(
    async (word: string) => {
      const clean = word.trim();
      if (!clean) return;
      const ticket = lookupTickets.current.take();
      const isCurrent = () => lookupTickets.current.isCurrent(ticket);
      setQuery(clean);
      setLoading(true);
      setError(null);
      setEntry(null);
      setView('lookup');
      try {
        const result = await invoke<WordEntry>('lookup_word', {
          word: clean,
          source: settings.source_language,
          target: settings.target_language,
        });
        if (isCurrent()) setEntry(result);
      } catch (failure) {
        if (isCurrent()) setError(failure);
      } finally {
        // A stale request must not clear the spinner of the one still running.
        if (isCurrent()) setLoading(false);
      }
    },
    [settings.target_language, settings.source_language]
  );

  useEffect(() => {
    lookupRef.current = runLookup;
  }, [runLookup]);

  // -- panel sizing ------------------------------------------------------
  useEffect(() => {
    // The tray menu measures its own rendered height via ResizeObserver;
    // sending the static preset here would overwrite that measured height.
    if (view === 'tray-menu') return;
    const size = PANEL_SIZE[view];
    const cmd = view === 'onboarding' ? 'place_panel_center' : 'place_panel';
    void invoke(cmd, { width: size.width, height: size.height }).catch(() => {});
  }, [view]);

  // -- events from the backend -------------------------------------------
  const acceptCapture = useCallback((captured: Capture) => {
    setCaptureInfo(captured);
    setView('lookup');
    // The field must show what was captured, not the previous query.
    setQuery(captured.word);
    // Keep the word highlighted in the application it came from, so the user
    // sees exactly what was picked up. Only a word capture reports a point; a
    // selection is already highlighted where the user made it, and apps
    // without a selectable range simply refuse, which is normal.
    if (captured.point) {
      const [x, y] = captured.point;
      void invoke('select_source_word', { x, y }).catch(() => {
        /* the source application may not support selection */
      });
    }
    void lookupRef.current(captured.word);
  }, []);

  // A hotkey can fire before this webview attaches its listeners. The backend
  // holds the capture for exactly that case, so ask once on mount and whenever
  // the panel is reopened in lookup mode.
  // The state updates land in the promise callbacks, not synchronously in
  // the effect that drains these queues.
  const drainPendingCapture = useCallback(() => {
    invoke<Capture | null>('take_pending_capture')
      .then((pending) => {
        if (pending && pending.word) acceptCapture(pending);
      })
      .catch(() => {
        /* no pending capture, or the command is unavailable */
      });
  }, [acceptCapture]);

  const drainPendingOnboarding = useCallback(() => {
    invoke<boolean>('take_pending_onboarding')
      .then((pending) => {
        if (pending) {
          setOnboardingReplay(false);
          setView('onboarding');
        }
      })
      .catch(() => {
        /* no pending onboarding */
      });
  }, []);

  useEffect(() => {
    // Wait for the stored settings before acting on startup queues: an
    // onboarding shown from the defaults would persist the wrong values on the
    // first interaction, and a pending capture would use the default target.
    if (!settingsLoaded) return;
    void drainPendingCapture();
    void drainPendingOnboarding();
  }, [settingsLoaded, drainPendingCapture, drainPendingOnboarding]);

  useEffect(() => {
    const unlistenFail = listen('capture-failed', () => {
      setView('search');
      setError(t('panel.noWordUnderCursor'));
    });
    const unlistenMode = listen<string>('panel-mode', (event) => {
      blurActiveElement();
      if (event.payload === 'onboarding') {
        setOnboardingReplay(false);
        setView('onboarding');
        void invoke('take_pending_onboarding').catch(() => {});
        return;
      }
      if (event.payload === 'tray-menu') {
        setView('tray-menu');
        return;
      }
      setView(event.payload as PanelView);
      if (event.payload === 'search') {
        window.setTimeout(() => setFocusSignal((current) => current + 1), 60);
      }
      if (event.payload === 'lookup') {
        void drainPendingCapture();
      }
    });
    // The tray menu is dismissed by losing focus, which happens in Rust
    // without a click reaching this page. Falling back to the search view while
    // the window is hidden makes the next opening mount a fresh menu, the way
    // the sibling trays reset their tray page on hide.
    const unlistenTrayHide = listen('tray-menu-hide', () => {
      setView('search');
    });
    return () => {
      void unlistenFail.then((off) => off());
      void unlistenMode.then((off) => off());
      void unlistenTrayHide.then((off) => off());
    };
  }, [t, drainPendingCapture, blurActiveElement]);

  // The tray menu measures itself too: a language with longer labels wraps to
  // more lines and the window has to grow with it. The report carries the
  // reserved canvas and the card apart, so the placement can put the card where
  // the tray is and wrap the fixed canvas around it; opening a flyout only
  // toggles CSS inside that canvas and never resizes or moves the window.
  /* Resizing is also how the view learns which way its flyouts must open: the
     placement reads the stored anchor for the monitor, measures the room on each
     flank of the card, and answers with the side that has it. A failed call
     reports the default side rather than throwing. */
  const handleTrayMenuResize = useCallback(
    (size: {
      width: number;
      height: number;
      cardWidth: number;
      cardHeight: number;
    }): Promise<TrayMenuPlacement> =>
      invoke<TrayMenuPlacement>('place_panel_tray_corner', size).catch(() => ({
        opensRight: false,
        verticalAlign: 'bottom' as const,
        narrow: false,
        cardLeft: 0,
        flyoutLeft: 0,
        flyoutMaxWidth: 360,
        contentMaxHeight: 736,
      })),
    []
  );

  const closeTrayMenu = useCallback(() => {
    setView('search');
    void invoke('close_tray_menu', { hide: true }).catch(() => {});
  }, []);

  // The tray pin hint lives in its own window; the backend closes the panel
  // or tray menu and reveals it without the dismissal checkbox.
  const showTrayPinTip = useCallback(() => {
    void invoke('show_tray_pin_tip').catch(() => {});
  }, []);

  const finishOnboarding = useCallback(async () => {
    if (!settings.onboarding_done) {
      await persistSettings({ ...settings, onboarding_done: true });
    }
    if (onboardingReplay) {
      setOnboardingReplay(false);
      setView('settings');
      return;
    }
    blurActiveElement();
    await invoke('hide_panel').catch(() => {});
    setView('search');
  }, [settings, onboardingReplay, persistSettings, blurActiveElement]);

  // The same trick for the pin: the keyboard effect must not re-subscribe
  // every time the pin flips, but it still has to call the latest handler.
  const togglePinRef = useRef<() => Promise<void>>(async () => {});

  // -- keyboard ----------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The shortcuts sheet owns the keyboard while open, and an open Help
      // menu owns it until it closes, so panel shortcuts do not fire behind
      // either surface.
      if (shortcutsOpen || document.querySelector('.help-menu')) return;
      const target = event.target instanceof Element ? event.target : null;
      // A shortcut recorder owns every key while focused, including Alt
      // chords and Escape; the settings search field owns typing inside it.
      if (target?.closest('[data-shortcut-recorder]')) return;
      const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
      // The titlebar chords. Alt is the modifier so a plain key still opens the
      // search field, and every combination here is one modifier plus a key,
      // which is the suite rule for local shortcuts.
      const chord = chordFromEvent(event);
      if (chord) {
        // Onboarding owns the whole gestures for its walkthrough, so every
        // panel action is gated on it, the same as the toolbar buttons.
        if (chord === TITLEBAR_HOTKEYS.pin) {
          event.preventDefault();
          if (view !== 'onboarding') void togglePinRef.current();
          return;
        }
        if (chord === TITLEBAR_HOTKEYS.history) {
          event.preventDefault();
          if (view !== 'onboarding') setView('history');
          return;
        }
        if (chord === TITLEBAR_HOTKEYS.settings) {
          event.preventDefault();
          if (view !== 'onboarding') setView('settings');
          return;
        }
        if (chord === TITLEBAR_HOTKEYS.back) {
          event.preventDefault();
          if (view === 'about') leaveAbout();
          else if (view !== 'tray-menu' && view !== 'onboarding') setView('search');
          return;
        }
        if (chord === TITLEBAR_HOTKEYS.close) {
          event.preventDefault();
          if (view === 'onboarding') {
            void finishOnboarding();
          } else {
            hidePanel();
          }
          return;
        }
        if (chord === TITLEBAR_HOTKEYS.shortcuts) {
          event.preventDefault();
          if (view !== 'onboarding' && view !== 'tray-menu') {
            setShortcutsOpen(true);
          }
          return;
        }
      }
      if (event.key === 'Escape') {
        // A dialog owns Escape while it is open: it closes itself in its own
        // capture handler. Both listeners sit on `window`, so the one that was
        // registered first runs first, and the panel was mounted long before
        // any dialog or context menu; without this check the panel closed the
        // whole view and the dialog or menu never got the key.
        if (document.querySelector('.confirm-backdrop, .context-menu')) return;
        // SettingsView owns layered Escape for its search field and closes
        // back to search itself when the query is empty.
        if (view === 'settings') return;
        event.preventDefault();
        if (view === 'about') {
          leaveAbout();
          return;
        }
        if (view === 'onboarding') {
          void finishOnboarding();
          return;
        }
        if (view === 'lookup' || view === 'history' || view === 'update') {
          setView('search');
          return;
        }
        if (view === 'tray-menu') {
          // Escape dismisses the whole panel, not just the menu: the menu only
          // exists because the tray was clicked, so leaving it would land the
          // user on a search field they never asked for.
          void invoke('close_tray_menu', { hide: true }).catch(() => {});
          setView('search');
          return;
        }
        hidePanel();
      }
      // A bare printable key in search mode lands in the field, but only when
      // no interactive control owns the keyboard and never for Space, which
      // activates a focused button.
      const activeElement =
        document.activeElement instanceof Element ? document.activeElement : null;
      const activeIsInteractive = Boolean(
        activeElement?.closest(
          'button, a, input, textarea, select, option, summary, label, [role="button"], [role="menuitem"], [role="radio"], [role="checkbox"], [role="switch"], [contenteditable="true"]'
        )
      );
      if (
        view !== 'search' &&
        view !== 'tray-menu' &&
        view !== 'onboarding' &&
        !typing &&
        !activeIsInteractive &&
        !isSpaceKey(event.key) &&
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        setView('search');
        window.setTimeout(() => setFocusSignal((current) => current + 1), 30);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [view, finishOnboarding, shortcutsOpen, leaveAbout, hidePanel]);

  // -- actions -----------------------------------------------------------
  // Copies when the setting allows it and does nothing otherwise. The phrase
  // card uses it for its translation: looking a sentence up again as if it
  // were a candidate word would only translate it back.
  const copyText = useCallback(
    async (text: string) => {
      if (!settings.copy_on_click) return;
      try {
        await invoke('copy_to_clipboard', { text });
      } catch {
        /* nothing else to do */
      }
    },
    [settings.copy_on_click]
  );

  const copyTerm = useCallback(
    async (term: string) => {
      if (!settings.copy_on_click) {
        void runLookup(term);
        return;
      }
      await copyText(term);
    },
    [settings.copy_on_click, copyText, runLookup]
  );

  const togglePin = useCallback(async () => {
    const next = !pinned;
    setPinned(next);
    setSettings((current) => ({ ...current, pinned: next }));
    try {
      await invoke('set_panel_pinned', { pinned: next });
    } catch {
      // The window refused the change; keep the button honest about it.
      setPinned(!next);
      setSettings((current) => ({ ...current, pinned: !next }));
    }
  }, [pinned]);

  useEffect(() => {
    togglePinRef.current = togglePin;
  }, [togglePin]);

  // Speak anything: the headword in its own language, or the translation in
  // the target language. The inline buttons pass what they need. The key keeps
  // only the clicked button active, and online playback reports its own end.
  const pronounceText = useCallback(async (text: string, language: string) => {
    if (!text.trim()) return;
    const key = speechKey(text, language);
    setSpeakingKey(key);
    try {
      const result = await invoke<{ source: 'online' | 'system' }>('pronounce', {
        text,
        language,
      });
      // The system voice returns once the utterance is queued, not when it
      // finishes, so clear it here; online clips clear on pronounce-finished.
      if (result.source !== 'online') {
        setSpeakingKey((current) => (current === key ? null : current));
      }
    } catch {
      setSpeakingKey((current) => (current === key ? null : current));
    }
  }, []);

  useEffect(() => {
    const unlisten = listen<{ text: string; language: string }>('pronounce-finished', (event) => {
      if (!event.payload) return;
      const key = speechKey(event.payload.text, event.payload.language);
      setSpeakingKey((current) => (current === key ? null : current));
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  const headerTitle = useMemo(() => {
    if (view === 'settings') return t('settings.title');
    if (view === 'history') return t('history.title');
    if (view === 'update') return t('update.title');
    if (view === 'about') return t('about.title');
    if (view === 'onboarding') return t('common.appName');
    if (view === 'lookup' && entry) return entry.query;
    return t('panel.searchTitle');
  }, [view, entry, t]);

  const isTraySurface = view === 'tray-menu';
  const showBack = view !== 'search' && !isTraySurface && view !== 'onboarding';

  return (
    <div className={isTraySurface ? 'tray-surface select-none' : 'panel-surface select-none'}>
      {/* Header ------------------------------------------------------- */}
      {!isTraySurface && (
        <header className="panel-header" data-tauri-drag-region="deep">
          {showBack && (
            <Tooltip label={t('common.back')} shortcut={TITLEBAR_HOTKEYS.back}>
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  if (view === 'about') leaveAbout();
                  else setView('search');
                }}
                aria-label={t('common.back')}
              >
                <ArrowLeft size={13} />
              </button>
            </Tooltip>
          )}

          {view === 'lookup' && entry ? (
            <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
              {/* A phrase is read in full inside the card; the header only
                  names it, so a sentence never crowds out the language chip. */}
              <h1 className="word-heading">
                {isPhrase(entry.query) ? t('panel.phraseHeading') : entry.query}
              </h1>
              {entry.phonetic && !isPhrase(entry.query) && (
                <span className="truncate text-[12px] text-muted-foreground">{entry.phonetic}</span>
              )}
              <span className="lang-chip ml-auto shrink-0">
                {langLabel(entry.source_lang)} → {langLabel(entry.target_lang)}
              </span>
            </div>
          ) : view === 'lookup' ? (
            <h1 className="word-heading flex-1">
              {isPhrase(query) ? t('panel.phraseHeading') : query}
            </h1>
          ) : view === 'onboarding' ? (
            <h1 className="flex min-w-0 flex-1 items-center gap-2" aria-label={headerTitle}>
              <BrandIcon className="h-[18px] w-[18px] shrink-0 select-none" />
              <BrandWordmark />
            </h1>
          ) : view === 'search' ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <BrandIcon className="h-[18px] w-[18px] shrink-0 select-none" />
              <h1 className="truncate text-[13px] font-medium text-muted-foreground">
                {headerTitle}
              </h1>
            </div>
          ) : (
            <h1 className="flex-1 truncate text-[13px] font-medium text-muted-foreground">
              {headerTitle}
            </h1>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {/* The pin belongs to the window, not to one view, so it is in the
                header everywhere except the onboarding walkthrough. */}
            {view !== 'onboarding' && (
              <Tooltip
                label={pinned ? t('panel.unpin') : t('panel.pin')}
                shortcut={TITLEBAR_HOTKEYS.pin}
              >
                <button
                  type="button"
                  className={pinned ? 'icon-button is-active' : 'icon-button'}
                  onClick={() => void togglePin()}
                  aria-label={pinned ? t('panel.unpin') : t('panel.pin')}
                  aria-pressed={pinned}
                >
                  {pinned ? <Pin size={12} /> : <PinOff size={12} />}
                </button>
              </Tooltip>
            )}
            {view !== 'onboarding' && (
              <>
                <Tooltip label={t('history.title')} shortcut={TITLEBAR_HOTKEYS.history}>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setView('history')}
                    aria-label={t('history.title')}
                  >
                    <History size={12} />
                  </button>
                </Tooltip>
                <Tooltip label={t('settings.title')} shortcut={TITLEBAR_HOTKEYS.settings}>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setView('settings')}
                    aria-label={t('settings.title')}
                  >
                    <Settings2 size={12} />
                  </button>
                </Tooltip>
                <HelpMenu
                  onOpenShortcuts={openShortcuts}
                  onShowOnboarding={replayOnboarding}
                  onShowTrayPin={showTrayPinTip}
                  onOpenUpdate={() => setView('update')}
                  onCopyDiagnostics={copyDiagnostics}
                  onShowAbout={() => {
                    if (view === 'about') return;
                    openAbout(
                      view === 'lookup' ||
                        view === 'history' ||
                        view === 'settings' ||
                        view === 'update'
                        ? view
                        : 'search'
                    );
                  }}
                />
              </>
            )}
            <Tooltip label={t('common.close')} shortcut={TITLEBAR_HOTKEYS.close}>
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  if (view === 'onboarding') {
                    void finishOnboarding();
                    return;
                  }
                  hidePanel();
                }}
                aria-label={t('common.close')}
              >
                <X size={12} />
              </button>
            </Tooltip>
          </div>
        </header>
      )}

      {/* Search bar --------------------------------------------------- */}
      {(view === 'search' || view === 'lookup') && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-2 py-2">
          <div className="search-box group px-2.5 py-1.5">
            <Search size={14} className="search-icon mr-2 shrink-0" />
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
                className="search-clear ml-1"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('');
                  setEntry(null);
                  setError(null);
                  focusSearch();
                }}
                aria-label={t('common.clear')}
              >
                <X size={11} />
              </button>
            )}
            <span className="search-underline" aria-hidden="true" />
          </div>
        </div>
      )}

      {/* Language pair ------------------------------------------------- */}
      {(view === 'search' || view === 'lookup') && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
          <Globe size={10} className="shrink-0 text-muted-foreground/70" />
          <Tooltip label={t('panel.sourceLanguage')}>
            <select
              value={settings.source_language}
              onChange={(event) =>
                void persistSettings({ ...settings, source_language: event.target.value })
              }
              aria-label={t('panel.sourceLanguage')}
              className="lang-select"
            >
              {SOURCE_LANGUAGES.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.value === 'auto' ? t('panel.autoDetect') : language.label}
                </option>
              ))}
            </select>
          </Tooltip>
          <ArrowRight size={9} className="shrink-0 text-muted-foreground/50" />
          <Tooltip label={t('panel.targetLanguage')}>
            <select
              value={settings.target_language}
              onChange={(event) =>
                void persistSettings({ ...settings, target_language: event.target.value })
              }
              aria-label={t('panel.targetLanguage')}
              className="lang-select"
            >
              {TARGET_LANGUAGES.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </select>
          </Tooltip>
        </div>
      )}

      {/* Body --------------------------------------------------------- */}
      {view === 'lookup' && (
        <LookupResult
          entry={entry}
          loading={loading}
          error={
            error === null ? null : typeof error === 'string' ? error : localizeAppError(t, error)
          }
          onTermClick={(term) => void copyTerm(term)}
          onCopyText={(text) => void copyText(text)}
          onPronounce={(text, language) => void pronounceText(text, language)}
          speakingKey={speakingKey}
        />
      )}

      {view === 'search' && (
        <div className="scroll-area flex flex-col items-center justify-center gap-3 text-center">
          <BookOpen size={22} className="text-muted-foreground/50" />
          <p className="max-w-[280px] text-[12.5px] leading-relaxed text-muted-foreground">
            {t('panel.noWordHint', { shortcut: settings.lookup_shortcut })}
          </p>
          {captureInfo && (
            <p className="text-[12px] text-muted-foreground/60">
              {t('panel.listenSource', {
                method: captureInfo.source.toUpperCase(),
                ms: captureInfo.elapsed_ms,
              })}
            </p>
          )}
        </div>
      )}

      {view === 'history' && <HistoryView onSelect={(word) => void runLookup(word)} />}

      {view === 'update' && <UpdateView onClose={() => setView('search')} />}

      {view === 'about' && (
        <AboutView
          settings={settings}
          onShowOnboarding={replayOnboarding}
          onOpenUpdate={() => setView('update')}
        />
      )}

      {view === 'tray-menu' && (
        <TrayMenuView
          pinned={pinned}
          onTogglePin={() => void togglePin()}
          onOpenShortcuts={openShortcuts}
          onShowTrayPin={showTrayPinTip}
          onShowAbout={() => {
            openAbout('search');
            void invoke('close_tray_menu', { hide: false }).catch(() => {});
          }}
          onCopyDiagnostics={copyDiagnostics}
          onShowOnboarding={() => {
            replayOnboarding();
            void invoke('close_tray_menu', { hide: false }).catch(() => {});
          }}
          onNavigate={(next) => {
            setView(next);
            // Choosing a destination closes the menu but keeps the panel up
            // showing it, so the flag clears without hiding the window.
            void invoke('close_tray_menu', { hide: false }).catch(() => {});
          }}
          onClose={closeTrayMenu}
          onResize={handleTrayMenuResize}
        />
      )}

      {view === 'onboarding' && settingsLoaded && (
        <OnboardingView
          settings={settings}
          effectiveTheme={effectiveTheme}
          onChange={(next) => void persistSettings(next)}
          onFinish={() => void finishOnboarding()}
        />
      )}

      {view === 'settings' && (
        <SettingsView
          settings={settings}
          shortcutReport={shortcutReport}
          effectiveTheme={effectiveTheme}
          onChange={(next) => void persistSettings(next)}
          onCheckUpdates={() => setView('update')}
          onShowOnboarding={replayOnboarding}
          onShowAbout={() => openAbout('settings')}
          onClose={() => setView('search')}
        />
      )}

      {shortcutsOpen && <ShortcutsModal settings={settings} onClose={closeShortcuts} />}
    </div>
  );
}
