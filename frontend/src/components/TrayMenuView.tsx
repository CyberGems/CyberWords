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
  ChevronLeft,
  ClipboardCopy,
  Download,
  Gem,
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

import type { TrayMenuState } from '../types';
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
  /** Reports the rendered stage size so the window wraps the card and any
    open flyout exactly. */
  onResize?: (size: { width: number; height: number }) => void;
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
 * What it borrows from the sibling tray menus is the look, not the architecture:
 * a glass card on a transparent stage, with Help and Suite opening as flyouts
 * beside it. The stage is what the resize report measures, so the window widens
 * to the left when a flyout opens and the card itself never moves.
 *
 * Every row is a real command: nothing here is decorative. The two rows that
 * show state (pin, update) report it in their description or their mark, so a
 * pinned panel never looks stuck.
 */
const DONATE_HEART = '#F43F5E';

/** Transparent frame around the card, counted twice: the window is this much
  bigger than the stage so the shadow and the rounded corners have room. */
const TRAY_FRAME = 24;
const TRAY_MIN_WIDTH = 276;
/* Wide enough that the longest localized Help label still grows the flyout
   instead of being clipped by the clamp: no Help row may be trimmed. */
const TRAY_MAX_WIDTH = 720;
const TRAY_MIN_HEIGHT = 260;
const TRAY_MAX_HEIGHT = 760;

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
  const windowRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lastSizeRef = useRef({ width: 0, height: 0 });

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

  // Escape and a click on the stage's own padding both dismiss the menu. The
  // click that lands outside the window is handled by the focus rule in Rust,
  // because a webview never sees a pointer event outside its own surface.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const root = windowRef.current;
      if (root && !root.contains(event.target as Node)) onClose();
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

  // The stage, not the card, is what gets measured: when a flyout opens the
  // union is wider, and the window has to grow with it.
  useEffect(() => {
    const node = stageRef.current;
    if (!node || !onResize) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const next = {
        width: clamp(Math.ceil(rect.width) + TRAY_FRAME, TRAY_MIN_WIDTH, TRAY_MAX_WIDTH),
        height: clamp(Math.ceil(rect.height) + TRAY_FRAME, TRAY_MIN_HEIGHT, TRAY_MAX_HEIGHT),
      };
      const prev = lastSizeRef.current;
      if (next.width !== prev.width || next.height !== prev.height) {
        lastSizeRef.current = next;
        onResize(next);
      }
    };
    const raf = window.requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [onResize, state, flyout]);

  const toggleFlyout = (id: FlyoutId) => setFlyout((current) => (current === id ? null : id));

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
      <div ref={stageRef} className="tray-stage">
        {flyout === 'help' && (
          <div className="tray-menu-submenu" role="menu" aria-label={t('help.title')}>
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
                  color={DONATE_HEART}
                  fill={DONATE_HEART}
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
        )}

        {flyout === 'suite' && state?.show_suite_recommendations !== false && (
          <div
            className="tray-menu-submenu tray-menu-submenu-suite"
            role="menu"
            aria-label={t('trayMenu.suite.title')}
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

        <div className="tray-card" role="menu" aria-label={t('trayMenu.title')}>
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
            <div className="tray-card-body">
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
                hasPopup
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
                <MenuRow
                  icon={
                    <img
                      src="/cybergems-logo.png"
                      alt=""
                      className="tray-brand-mark"
                      draggable={false}
                    />
                  }
                  label={t('trayMenu.suite.title')}
                  open={flyout === 'suite'}
                  hasPopup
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
  hasPopup,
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
  hasPopup?: boolean;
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
      aria-haspopup={hasPopup ? 'menu' : undefined}
      aria-expanded={hasPopup ? Boolean(open) : undefined}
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
      {hasPopup && (
        <span className="tray-menu-row-chevron">
          <ChevronLeft size={12} aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
