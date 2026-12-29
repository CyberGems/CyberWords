import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import clsx from 'clsx';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import {
  ArrowDown,
  BookOpen,
  Bug,
  Check,
  ChevronRight,
  ClipboardCopy,
  Download,
  Gem,
  LayoutGrid,
  Heart,
  HelpCircle,
  History,
  Info,
  Keyboard,
  Pin,
  PinOff,
  Power,
  RefreshCw,
  ScrollText,
  Search,
  Settings2,
  ArrowRight,
  Diamond,
  Star,
  X,
} from 'lucide-react';

import type { TrayMenuPlacement, TrayMenuState } from '../types';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import { SUITE_APPS } from '../data/suiteApps';
import { TITLEBAR_HOTKEYS } from '../lib/hotkeys';
import { openHelpLink, type HelpLinkTarget } from '../lib/helpLinks';

interface TrayMenuViewProps {
  /** Leaves the menu and shows where the action sent the user. */
  onNavigate: (view: 'search' | 'history' | 'settings' | 'update') => void;
  /** The pin lives in the panel header; the menu mirrors it as a row. */
  pinned: boolean;
  onTogglePin: () => void;
  /** Opens the keyboard shortcuts sheet in the full panel surface. */
  onOpenShortcuts: () => void;
  /** Reopens the welcome guide from the Help submenu. */
  onShowOnboarding: () => void;
  /** Opens the tray pin hint as a standalone window. */
  onShowTrayPin: () => void;
  /** Opens the About view from the Help submenu. */
  onShowAbout: () => void;
  /** Copies the shared diagnostic report and hides the menu. */
  onCopyDiagnostics: () => Promise<void>;
  onClose: () => void;
  /** Reports the rendered canvas and card so the window wraps the reserved
    flyout slot around the card exactly, and answers with the side and vertical
    seat its flyouts must use. */
  /**
   * Reports what the menu measures, and receives where the flyouts sit.
   *
   * The canvas always includes the fixed flyout slot beside the card; the card
   * is sent apart from it because the placement puts the card on screen first
   * and builds the window around it, so growing the window for a taller flyout
   * or a new language cannot move the card. Opening a flyout never calls this.
   * The promise resolves with the side and vertical alignment for the stage.
   */
  onResize?: (size: {
    width: number;
    height: number;
    cardWidth: number;
    cardHeight: number;
  }) => Promise<TrayMenuPlacement> | void;
}

/**
 * The tray menu, as a view of the panel.
 *
 * It is a view rather than a second window on purpose: CyberPaste needs a whole
 * extra window because its main window is a clipboard list that must keep its
 * state. CyberWords' panel already swaps views, so the menu reuses the same
 * surface, theme tokens, positioning helper and command set. That leaves one
 * window to hide and one set of strings to translate.
 *
 * What it borrows from the sibling tray menus is the look and their geometry:
 * a glass card on a transparent stage with Help and Suite sitting in a fixed
 * flyout slot beside it. The slot is part of the canvas from the first frame,
 * so hovering a submenu trigger only toggles CSS inside a window that already
 * has room for the flyout; the window is never resized or moved on hover.
 * Resizing on hover is what made the card jump under the pointer and the
 * flyout open and close in a loop.
 *
 * Every row is a real command: nothing here is decorative. The two rows that
 * show state (pin, update) report it in their description or their mark, so a
 * pinned panel never looks stuck.
 */
/** Transparent frame around the card, counted twice: the window is this much
  bigger than the content so the shadow and the rounded corners have room. It
  matches PAD in src-tauri/src/lib.rs. */
const TRAY_FRAME = 24;
/** Gap between the card and the reserved flyout slot; matches TRAY_MENU_GAP in
  src-tauri/src/lib.rs. */
const TRAY_FLYOUT_GAP = 4;
/** Minimum reserved slot width: the flyout min-width, used before the page has
  measured the widest localized flyout. */
const TRAY_FLYOUT_MIN_WIDTH = 252;
/** Hover dwell before a flyout opens or folds, as in the sibling trays. Moving
  straight across the rows must not churn the window open and shut, and the
  shorter reopen delay is what lets a pointer travel from a row to its own
  flyout without the menu collapsing underneath it. */
const FLYOUT_OPEN_DELAY_MS = 120;
const FLYOUT_SWAP_DELAY_MS = 60;
const FLYOUT_CLOSE_DELAY_MS = 220;
const TRAY_MIN_HEIGHT = 260;
const TRAY_MAX_HEIGHT = 760;

const DEFAULT_PLACEMENT: TrayMenuPlacement = {
  opensRight: false,
  verticalAlign: 'bottom',
  narrow: false,
  cardLeft: 0,
  flyoutLeft: 0,
  flyoutMaxWidth: 360,
  contentMaxHeight: 736,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type FlyoutId = 'help' | 'suite';

export function TrayMenuView({
  onNavigate,
  pinned,
  onTogglePin,
  onOpenShortcuts,
  onShowOnboarding,
  onShowTrayPin,
  onShowAbout,
  onCopyDiagnostics,
  onClose,
  onResize,
}: TrayMenuViewProps) {
  const { t } = useTranslation();
  // One open flyout at a time, so Help and Suite cannot stack.
  const [flyout, setFlyout] = useState<FlyoutId | null>(null);
  const [state, setState] = useState<TrayMenuState | null>(null);
  /* Where the placement put the reserved slot around the card. It only drives
     which way the stage reads and which edge it aligns to; the chevron always
     points right, the way every Windows menu marks a row that has a submenu. */
  const [placement, setPlacement] = useState<TrayMenuPlacement>(DEFAULT_PLACEMENT);
  const [slotWidth, setSlotWidth] = useState(360);
  const windowRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const helpFlyoutRef = useRef<HTMLDivElement>(null);
  const suiteFlyoutRef = useRef<HTMLDivElement>(null);
  const lastSizeRef = useRef({ width: 0, height: 0, cardWidth: 0, cardHeight: 0 });
  const measureRef = useRef<(force?: boolean) => void>(() => {});
  const reportSeqRef = useRef(0);
  /* The hover timers, kept in a ref so a row that is entered and left inside
     one frame cancels its own pending open instead of racing it. */
  const flyoutRef = useRef<FlyoutId | null>(null);
  const timersRef = useRef<{ open: number | null; close: number | null }>({
    open: null,
    close: null,
  });

  // Mirrors the state for the timers, which outlive the render that scheduled
  // them. Written in an effect, not during the render: a ref assigned in the
  // body is invisible to a render that never commits.
  useEffect(() => {
    flyoutRef.current = flyout;
  }, [flyout]);

  const cancelFlyoutTimers = useCallback(() => {
    if (timersRef.current.open !== null) window.clearTimeout(timersRef.current.open);
    if (timersRef.current.close !== null) window.clearTimeout(timersRef.current.close);
    timersRef.current = { open: null, close: null };
  }, []);

  const scheduleFlyoutOpen = useCallback(
    (target: FlyoutId) => {
      cancelFlyoutTimers();
      if (flyoutRef.current === target) return;
      const delay = flyoutRef.current === null ? FLYOUT_OPEN_DELAY_MS : FLYOUT_SWAP_DELAY_MS;
      timersRef.current.open = window.setTimeout(() => {
        timersRef.current.open = null;
        setFlyout(target);
      }, delay);
    },
    [cancelFlyoutTimers]
  );

  const scheduleFlyoutClose = useCallback(() => {
    cancelFlyoutTimers();
    if (flyoutRef.current === null) return;
    timersRef.current.close = window.setTimeout(() => {
      timersRef.current.close = null;
      setFlyout(null);
    }, FLYOUT_CLOSE_DELAY_MS);
  }, [cancelFlyoutTimers]);

  useEffect(() => cancelFlyoutTimers, [cancelFlyoutTimers]);

  const loadState = useCallback(() => {
    invoke<TrayMenuState>('tray_menu_state')
      .then(setState)
      .catch(async () => {
        // The command is unavailable (a stale binary); the version row then
        // simply shows the app version the frontend can read on its own.
        try {
          const version = await getVersion();
          setState({
            version,
            update_version: null,
            pinned,
            show_suite_recommendations: true,
          });
        } catch {
          setState(null);
        }
      });
  }, [pinned]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // A language change or a finished update check reaches this view while it is
  // open, so the rows cannot keep advertising a stale version.
  useEffect(() => {
    const unlisten = listen('tray-menu-changed', () => void loadState());
    return () => {
      void unlisten.then((off) => off());
    };
  }, [loadState]);

  // Escape and a click on the transparent canvas around the card both dismiss
  // the menu, the same rule the sibling trays use: the reserved slot is part of
  // the window now, so a click on its empty area has to close the menu instead
  // of being swallowed by the stage. The click that lands outside the window is
  // handled by the focus rule in Rust, because a webview never sees a pointer
  // event outside its own surface.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.tray-card, .tray-menu-submenu[data-open="true"]')) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Layered, the way a Windows menu unwinds: Escape folds the open flyout
      // first and only then dismisses the menu. The panel listens for the same
      // key on the same target with the same capture flag, and stopping
      // propagation on the node would not silence a sibling listener there, so
      // this takes the immediate form.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (flyout) setFlyout(null);
      else onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, flyout]);

  // The window wraps a fixed canvas: the card plus a reserved flyout slot that
  // is always present, so opening a flyout only swaps CSS visibility inside a
  // window that never changes size or position. The card's own height and both
  // flyouts' heights are measured while they are rendered (hidden ones still
  // take layout), and the canvas takes the tallest so a taller flyout grows the
  // transparent canvas once, never on hover. The card is reported apart from
  // the canvas so the placement can seat it first and build the window around
  // it, whatever the language or update row does to its height.
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !onResize) return;
    let cancelled = false;

    const measure = (force = false) => {
      const cardRect = card.getBoundingClientRect();
      if (cardRect.width <= 0 || cardRect.height <= 0) return;
      /* Natural heights read content, not the visible box: the placement caps
         the boxes to the work area so a short screen scrolls them. Measuring
         the capped rect would feed the new window height back into the next
         report and shrink the canvas until it stuck. */
      const borderVertical = (element: HTMLElement) => element.offsetHeight - element.clientHeight;
      const heightOf = (element: HTMLElement | null) => {
        if (!element) return 0;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return 0;
        return Math.ceil(Math.max(rect.height, element.scrollHeight + borderVertical(element)));
      };
      const cardHeader = card.querySelector<HTMLElement>('.tray-card-header');
      const cardScroll = card.querySelector<HTMLElement>('.tray-card-scroll');
      const cardHeight =
        cardHeader && cardScroll
          ? Math.ceil(
              cardHeader.getBoundingClientRect().height +
                cardScroll.scrollHeight +
                borderVertical(card)
            )
          : Math.ceil(cardRect.height);
      const cardWidth = Math.round(cardRect.width);
      const helpRect = helpFlyoutRef.current?.getBoundingClientRect();
      const suiteRect = suiteFlyoutRef.current?.getBoundingClientRect();
      /* The reserved slot is exactly the widest localized flyout, so a
         language that needs more room grows the window once and every hover
         stays inside it without resizing. */
      const flyoutWidth = Math.ceil(
        Math.max(
          TRAY_FLYOUT_MIN_WIDTH,
          helpRect && helpRect.width > 0 ? helpRect.width : 0,
          suiteRect && suiteRect.width > 0 ? suiteRect.width : 0
        )
      );
      setSlotWidth(flyoutWidth);
      const contentHeight = Math.max(
        cardHeight,
        heightOf(helpFlyoutRef.current),
        heightOf(suiteFlyoutRef.current)
      );
      const next = {
        width: cardWidth + flyoutWidth + TRAY_FLYOUT_GAP + TRAY_FRAME,
        height: clamp(contentHeight + TRAY_FRAME, TRAY_MIN_HEIGHT, TRAY_MAX_HEIGHT),
        cardWidth,
        cardHeight: clamp(cardHeight, TRAY_MIN_HEIGHT, TRAY_MAX_HEIGHT),
      };
      const prev = lastSizeRef.current;
      if (
        !force &&
        next.width === prev.width &&
        next.height === prev.height &&
        next.cardWidth === prev.cardWidth &&
        next.cardHeight === prev.cardHeight
      ) {
        return;
      }
      lastSizeRef.current = {
        width: next.width,
        height: next.height,
        cardWidth: next.cardWidth,
        cardHeight: next.cardHeight,
      };
      const seq = ++reportSeqRef.current;
      void Promise.resolve(onResize(next)).then((result) => {
        if (!cancelled && seq === reportSeqRef.current && result) setPlacement(result);
      });
    };

    measureRef.current = measure;
    const raf = window.requestAnimationFrame(() => measure());
    const observer = new ResizeObserver(() => measure());
    observer.observe(card);
    if (helpFlyoutRef.current) observer.observe(helpFlyoutRef.current);
    if (suiteFlyoutRef.current) observer.observe(suiteFlyoutRef.current);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [onResize, state]);

  // The tray menu can be dismissed by losing focus while this view stays
  // mounted, and the next open asks for a fresh report even if the measured
  // size did not change: the placement defers showing the window until that
  // report arrives, so opening again never flashes the previous geometry.
  // A fresh report also resets the flyout: nothing can be open before the
  // menu is shown.
  useEffect(() => {
    const unlisten = listen('tray-menu-open', () => {
      setFlyout(null);
      window.requestAnimationFrame(() => measureRef.current(true));
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  const toggleFlyout = (id: FlyoutId) => {
    cancelFlyoutTimers();
    setFlyout((current) => (current === id ? null : id));
  };

  const openHelpDestination = (target: HelpLinkTarget) => {
    setFlyout(null);
    void openHelpLink(target)
      .catch(() => {})
      .finally(onClose);
  };

  const copyDiagnostics = () => {
    setFlyout(null);
    void onCopyDiagnostics()
      .catch(() => {})
      .finally(onClose);
  };

  const starOnGitHub = () => {
    setFlyout(null);
    void invoke('star_repository')
      .catch(() => {})
      .finally(onClose);
  };

  const openSuiteLink = (target: string) => {
    setFlyout(null);
    void invoke('open_about_link', { target })
      .catch(() => {})
      .finally(onClose);
  };

  return (
    <div ref={windowRef} className="tray-stage-window select-none">
      <div
        ref={stageRef}
        className={clsx(
          'tray-stage',
          placement.opensRight ? 'is-right' : 'is-left',
          placement.verticalAlign === 'top' && 'is-top',
          placement.narrow && 'is-narrow'
        )}
        style={
          {
            '--tray-slot-width': `${slotWidth}px`,
            '--tray-card-left': `${placement.cardLeft}px`,
            '--tray-flyout-left': `${placement.flyoutLeft}px`,
            '--tray-flyout-max-width': `${placement.flyoutMaxWidth}px`,
            '--tray-content-max-height': `${placement.contentMaxHeight}px`,
          } as React.CSSProperties
        }
        /* The flyout is not inside the card body, so the pointer crosses bare
           stage to reach it. Holding the close timer while over either keeps it
           open for the trip, the way the sibling trays do. */
        onMouseEnter={cancelFlyoutTimers}
        onMouseLeave={scheduleFlyoutClose}
      >
        {/* The reserved slot is always mounted and always part of the window
            canvas; only data-open toggles which flyout is visible. Keeping both
            flyouts in layout also lets the measurement reserve room for the
            tallest one before the menu is ever shown. */}
        <div className="tray-flyout-slot">
          <div
            ref={helpFlyoutRef}
            className="tray-menu-submenu"
            role="menu"
            aria-label={t('help.title')}
            aria-hidden={flyout !== 'help'}
            data-open={flyout === 'help' ? 'true' : 'false'}
            onMouseEnter={cancelFlyoutTimers}
          >
            <div className="tray-flyout-header">
              <HelpCircle size={13} className="tray-flyout-header-icon" aria-hidden="true" />
              <span className="tray-sub-title">{t('help.title')}</span>
            </div>
            <MenuRow
              noTruncate
              icon={<BookOpen size={14} />}
              label={t('settings.showOnboarding')}
              onClick={() => {
                setFlyout(null);
                onShowOnboarding();
              }}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Keyboard size={14} />}
              label={t('shortcutsSheet.title')}
              hotkey={TITLEBAR_HOTKEYS.shortcuts}
              onClick={() => {
                setFlyout(null);
                // Return to the full panel surface first so the sheet opens at
                // its normal size and the tray menu view closes.
                onNavigate('search');
                onOpenShortcuts();
              }}
            />
            <MenuRow
              noTruncate
              icon={<BookOpen size={14} />}
              label={t('help.docs')}
              onClick={() => openHelpDestination('wiki')}
            />
            <MenuRow
              noTruncate
              icon={<HelpCircle size={14} />}
              label={t('help.faq')}
              onClick={() => openHelpDestination('faq')}
            />
            <MenuRow
              noTruncate
              icon={<ScrollText size={14} />}
              label={t('help.changelog')}
              onClick={() => openHelpDestination('changelog')}
            />
            <MenuRow
              noTruncate
              icon={<Bug size={14} />}
              label={t('help.reportIssue')}
              onClick={() => openHelpDestination('issues')}
            />
            <MenuRow
              noTruncate
              icon={<ClipboardCopy size={14} />}
              label={t('about.copyDiagnostics')}
              onClick={copyDiagnostics}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Star size={14} />}
              label={t('githubStar.idle')}
              onClick={starOnGitHub}
            />
            <MenuRow
              noTruncate
              icon={<Gem size={14} />}
              label={t('help.website')}
              onClick={() => openHelpDestination('website')}
            />
            <MenuRow
              noTruncate
              icon={
                <Heart
                  size={14}
                  className="donate-heart"
                  fill="currentColor"
                  stroke="none"
                  aria-hidden="true"
                />
              }
              label={t('help.donate')}
              onClick={() => openHelpDestination('donate')}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Pin size={14} />}
              label={t('trayPin.pinAction')}
              onClick={() => {
                setFlyout(null);
                onShowTrayPin();
              }}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<RefreshCw size={14} />}
              label={t('help.checkUpdates')}
              onClick={() => {
                setFlyout(null);
                onNavigate('update');
              }}
            />
            <MenuRow
              noTruncate
              icon={<Info size={14} />}
              label={t('help.about')}
              onClick={() => {
                setFlyout(null);
                onShowAbout();
              }}
            />
          </div>

          {state?.show_suite_recommendations !== false && (
            <div
              ref={suiteFlyoutRef}
              className="tray-menu-submenu tray-menu-submenu-suite"
              role="menu"
              aria-label={t('trayMenu.suite.title')}
              aria-hidden={flyout !== 'suite'}
              data-open={flyout === 'suite' ? 'true' : 'false'}
              onMouseEnter={cancelFlyoutTimers}
            >
              <button
                type="button"
                onClick={() => {
                  setFlyout(null);
                  void invoke('open_about_link', { target: 'website' }).catch(() => {});
                }}
                aria-label={t('trayMenu.suite.title')}
                className="tray-menu-row tray-menu-row-brand"
              >
                <span className="tray-menu-row-icon">
                  <img
                    src="/cybergems-logo.png"
                    alt=""
                    className="tray-brand-mark"
                    draggable={false}
                  />
                </span>
                <span className="tray-sub-title">CyberGems</span>
              </button>
              <div className="divider" />
              {SUITE_APPS.map((app) => (
                <MenuRow
                  key={app.slug}
                  className="tray-suite-item"
                  icon={<SuiteAppIcon src={app.icon} />}
                  label={app.name}
                  description={t(`suiteAppShort.${app.slug}`)}
                  onClick={() => openSuiteLink(`app:${app.slug}`)}
                />
              ))}
              <div className="divider" />
              <MenuRow
                className="tray-suite-all"
                icon={<ArrowRight size={13} />}
                label={t('trayMenu.suite.viewAll')}
                onClick={() => {
                  setFlyout(null);
                  void invoke('open_about_link', { target: 'apps' }).catch(() => {});
                }}
              />
            </div>
          )}
        </div>

        <div ref={cardRef} className="tray-card" role="menu" aria-label={t('trayMenu.title')}>
          {/* Header: identity and version; opens About, like the suite trays.
            The hint is a native title rather than the glass Tooltip because
            that wrapper is `display: contents`, which would drop the header
            out of the card's flex column; the accessible name stays on the
            button, as a tooltip never replaces it. */}
          <button
            type="button"
            onClick={onShowAbout}
            aria-label={t('about.title')}
            title={t('about.title')}
            className="tray-card-header"
          >
            <BrandIcon className="tray-card-header-icon" />
            <span className="tray-card-header-name">
              <BrandWordmark className="text-[12px]" />
              <span className="tray-card-header-version">v{state?.version ?? '…'}</span>
              {import.meta.env.DEV && <span className="tray-card-header-dev">Dev</span>}
            </span>
          </button>
          {state?.update_version && (
            <button
              type="button"
              onClick={() => onNavigate('update')}
              aria-label={t('trayMenu.updateAvailable', { version: state.update_version })}
              title={t('trayMenu.updateAvailable', { version: state.update_version })}
              className="tray-card-update"
            >
              <ArrowDown size={14} strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}

          <div className="tray-card-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            {/* Submenus open on hover, debounced: sweeping the pointer down the
              rows must not churn the window open and shut, and a row without a
              submenu only folds what is open once the dwell expires. Delegated
              because the flyout lives outside this container. */}
            <div
              className="tray-card-body"
              onMouseOver={(event) => {
                const row =
                  event.target instanceof Element ? event.target.closest('.tray-menu-row') : null;
                const id = row?.getAttribute('data-flyout');
                if (id === 'help' || id === 'suite') scheduleFlyoutOpen(id);
                else scheduleFlyoutClose();
              }}
              onMouseLeave={scheduleFlyoutClose}
            >
              <MenuRow
                icon={<Search size={14} />}
                label={t('trayMenu.search')}
                onClick={() => onNavigate('search')}
              />
              <MenuRow
                icon={<History size={14} />}
                label={t('trayMenu.history')}
                hotkey={TITLEBAR_HOTKEYS.history}
                onClick={() => onNavigate('history')}
              />
              <MenuRow
                icon={<Settings2 size={14} />}
                label={t('trayMenu.settings')}
                hotkey={TITLEBAR_HOTKEYS.settings}
                onClick={() => onNavigate('settings')}
              />
              <MenuRow
                icon={<HelpCircle size={14} />}
                label={t('help.title')}
                open={flyout === 'help'}
                flyoutId="help"
                onClick={() => toggleFlyout('help')}
              />

              <div className="divider" />

              {/* The two stateful rows. Their trailing mark or description is
                the point of the row: it answers "why is this panel still here"
                without opening Settings. */}
              <MenuRow
                icon={pinned ? <Pin size={14} /> : <PinOff size={14} />}
                label={pinned ? t('trayMenu.unpinAction') : t('trayMenu.pinAction')}
                description={pinned ? t('trayMenu.pinnedOn') : t('trayMenu.pinnedOff')}
                active={pinned}
                mark={pinned}
                hotkey={TITLEBAR_HOTKEYS.pin}
                onClick={onTogglePin}
              />
              {state?.update_version ? (
                <MenuRow
                  icon={<Download size={14} />}
                  label={t('trayMenu.updateAvailable', { version: state.update_version })}
                  active
                  onClick={() => onNavigate('update')}
                />
              ) : (
                <MenuRow
                  icon={<RefreshCw size={14} />}
                  label={t('trayMenu.checkUpdates')}
                  onClick={() => onNavigate('update')}
                />
              )}

              {state?.show_suite_recommendations !== false && (
                /* The CyberGems mark belongs to the flyout header, where it
                  brands the list of sibling apps. In the card it was a second
                  copy of the same artwork two rows apart from its own. */
                <MenuRow
                  icon={<LayoutGrid size={14} />}
                  label={t('trayMenu.suite.title')}
                  open={flyout === 'suite'}
                  flyoutId="suite"
                  onClick={() => toggleFlyout('suite')}
                />
              )}

              <div className="divider" />

              <MenuRow
                icon={<X size={14} />}
                label={t('trayMenu.close')}
                hotkey={TITLEBAR_HOTKEYS.close}
                onClick={onClose}
              />
              <MenuRow
                icon={<Power size={14} />}
                label={t('trayMenu.quit')}
                danger
                onClick={() => void invoke('quit_app').catch(() => {})}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A suite app icon; a missing PNG falls back to a diamond, like the reference flyout. */
function SuiteAppIcon({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Diamond size={14} aria-hidden="true" />;
  return (
    <span className="tray-suite-icon">
      <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />
    </span>
  );
}

/** One menu row: icon, label, optional description, keycap, state mark and a
  trailing submenu indicator. */
function MenuRow({
  icon,
  label,
  description,
  active,
  danger,
  open,
  flyoutId,
  noTruncate,
  mark,
  hotkey,
  className,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  description?: string;
  active?: boolean;
  danger?: boolean;
  open?: boolean;
  /** Marks the row as owning a flyout, for the hover rule on the card body. */
  flyoutId?: FlyoutId;
  noTruncate?: boolean;
  mark?: boolean;
  hotkey?: string;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-flyout={flyoutId}
      aria-haspopup={flyoutId ? 'menu' : undefined}
      aria-expanded={flyoutId ? Boolean(open) : undefined}
      onClick={onClick}
      className={clsx(
        'tray-menu-row',
        className,
        active && 'is-active',
        danger && 'is-danger',
        open && 'is-open'
      )}
    >
      <span className="tray-menu-row-icon">{icon}</span>
      <span className="tray-menu-row-copy">
        <span className={clsx('tray-menu-row-text', noTruncate && 'is-full')}>{label}</span>
        {description && <span className="tray-menu-row-desc">{description}</span>}
      </span>
      {hotkey && <span className="tray-row-key">{hotkey}</span>}
      {mark && (
        <span className="tray-row-mark">
          <Check size={13} strokeWidth={2.6} aria-hidden="true" />
        </span>
      )}
      {/* Always rightward, as every Windows menu does it: the mark says "this
        row has a submenu", not which way it will go. The flyout still flips to
        the side with room, and the chevron does not follow it. */}
      {flyoutId && (
        <span className="tray-menu-row-chevron">
          <ChevronRight size={12} aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
