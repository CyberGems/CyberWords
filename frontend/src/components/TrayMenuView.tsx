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
  ChevronRight,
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
import { openHelpLink, type HelpLinkTarget } from '../lib/helpLinks';
import { Tooltip } from './Tooltip';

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
  /** Reports the rendered height so the window wraps the menu exactly. */
  onResize?: (height: number) => void;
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
 * Every row is a real command: nothing here is decorative. The two rows that
 * show state (pin, update) report it in their description, so a pinned panel
 * never looks stuck.
 */
const DONATE_HEART = '#F43F5E';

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
  const [helpOpen, setHelpOpen] = useState(false);
  const [suiteOpen, setSuiteOpen] = useState(false);
  const [state, setState] = useState<TrayMenuState | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastHeightRef = useRef(0);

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

  // Escape and a click on the panel's own padding both dismiss the menu. The
  // click that lands outside the window is handled by the focus rule in Rust,
  // because a webview never sees a pointer event outside its own surface.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const root = outerRef.current;
      if (root && !root.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  useEffect(() => {
    const node = contentRef.current;
    if (!node || !onResize) return;
    const measure = () => {
      const next = Math.min(560, Math.max(260, Math.ceil(node.getBoundingClientRect().height) + 2));
      if (next !== lastHeightRef.current) {
        lastHeightRef.current = next;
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
  }, [onResize, state]);

  const run = (callback: () => void) => () => callback();

  const openHelpDestination = (target: HelpLinkTarget) => {
    setHelpOpen(false);
    void openHelpLink(target)
      .catch(() => {})
      .finally(onClose);
  };

  const copyDiagnostics = () => {
    setHelpOpen(false);
    void onCopyDiagnostics()
      .catch(() => {})
      .finally(onClose);
  };

  const starOnGitHub = () => {
    setHelpOpen(false);
    void invoke('star_repository')
      .catch(() => {})
      .finally(onClose);
  };

  return (
    <div ref={outerRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div
        ref={contentRef}
        className="flex flex-col gap-1 px-1.5 py-1.5 fade-in"
        role="menu"
        aria-label={t('trayMenu.title')}
      >
        {/* Header: identity and version; opens About, like the reference header. */}
        <div className="flex items-center px-3.5 pb-2 pt-3">
          <Tooltip label={t('about.title')} placement="bottom">
            <button
              type="button"
              onClick={run(onShowAbout)}
              aria-label={t('about.title')}
              className="group flex flex-1 select-none items-center justify-center gap-[7px] rounded-xl px-1 py-1 text-[12px] font-medium tracking-wide transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary dark:hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-baseline gap-[5px] opacity-60 transition-opacity duration-200 group-hover:opacity-100">
                <BrandIcon className="pointer-events-none h-4 w-4 shrink-0 select-none self-center opacity-85 transition duration-200 group-hover:scale-110 group-hover:opacity-100" />
                <BrandWordmark className="text-[12px]" />
                <span className="pointer-events-none text-[11px] font-medium text-muted-foreground">
                  v{state?.version ?? '…'}
                </span>
              </span>
            </button>
          </Tooltip>
          {state?.update_version && (
            // The suite notice control, not a dot: the same arrow as the titlebars,
            // one action, and the version in the tooltip and the accessible name.
            <Tooltip label={t('trayMenu.updateAvailable', { version: state.update_version })}>
              <button
                type="button"
                onClick={run(() => onNavigate('update'))}
                aria-label={t('trayMenu.updateAvailable', { version: state.update_version })}
                className="group ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors hover:bg-primary/25 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              >
                <ArrowDown
                  size={14}
                  strokeWidth={2.4}
                  aria-hidden="true"
                  className="transition-transform duration-200 motion-safe:group-hover:scale-110 motion-safe:group-focus-visible:scale-110"
                />
              </button>
            </Tooltip>
          )}
        </div>

        <div className="divider" />

        <MenuRow
          icon={<Search size={14} />}
          label={t('trayMenu.search')}
          onClick={run(() => onNavigate('search'))}
        />
        <MenuRow
          icon={<History size={14} />}
          label={t('trayMenu.history')}
          onClick={run(() => onNavigate('history'))}
        />
        <MenuRow
          icon={<Settings2 size={14} />}
          label={t('trayMenu.settings')}
          onClick={run(() => onNavigate('settings'))}
        />
        <MenuRow
          icon={<HelpCircle size={14} />}
          label={t('help.title')}
          active={helpOpen}
          expanded={helpOpen}
          hasPopup
          onClick={() => setHelpOpen((open) => !open)}
        />
        {helpOpen && (
          <div role="menu" aria-label={t('help.title')} className="tray-menu-submenu">
            <MenuRow
              noTruncate
              icon={<BookOpen size={14} />}
              label={t('settings.showOnboarding')}
              onClick={run(() => {
                setHelpOpen(false);
                onShowOnboarding();
              })}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Keyboard size={14} />}
              label={t('shortcutsSheet.title')}
              onClick={run(() => {
                setHelpOpen(false);
                // Return to the full panel surface first so the sheet opens at its
                // normal size and the tray menu view closes.
                onNavigate('search');
                onOpenShortcuts();
              })}
            />
            <MenuRow
              noTruncate
              icon={<BookOpen size={14} />}
              label={t('help.docs')}
              onClick={run(() => openHelpDestination('wiki'))}
            />
            <MenuRow
              noTruncate
              icon={<HelpCircle size={14} />}
              label={t('help.faq')}
              onClick={run(() => openHelpDestination('faq'))}
            />
            <MenuRow
              noTruncate
              icon={<ScrollText size={14} />}
              label={t('help.changelog')}
              onClick={run(() => openHelpDestination('changelog'))}
            />
            <MenuRow
              noTruncate
              icon={<Bug size={14} />}
              label={t('help.reportIssue')}
              onClick={run(() => openHelpDestination('issues'))}
            />
            <MenuRow
              noTruncate
              icon={<ClipboardCopy size={14} />}
              label={t('about.copyDiagnostics')}
              onClick={run(copyDiagnostics)}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Star size={14} />}
              label={t('githubStar.idle')}
              onClick={run(starOnGitHub)}
            />
            <MenuRow
              noTruncate
              icon={<Gem size={14} />}
              label={t('help.website')}
              onClick={run(() => openHelpDestination('website'))}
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
              onClick={run(() => openHelpDestination('donate'))}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<Pin size={14} />}
              label={t('trayPin.pinAction')}
              onClick={run(() => {
                setHelpOpen(false);
                onShowTrayPin();
              })}
            />
            <div className="divider" />
            <MenuRow
              noTruncate
              icon={<RefreshCw size={14} />}
              label={t('help.checkUpdates')}
              onClick={run(() => {
                setHelpOpen(false);
                onNavigate('update');
              })}
            />
            <MenuRow
              noTruncate
              icon={<Info size={14} />}
              label={t('help.about')}
              onClick={run(() => {
                setHelpOpen(false);
                onShowAbout();
              })}
            />
          </div>
        )}

        <div className="divider" />

        {/* The two stateful rows. Their description is the point of the row: it
          answers "why is this panel still here" without opening Settings. */}
        <MenuRow
          icon={pinned ? <Pin size={14} /> : <PinOff size={14} />}
          label={pinned ? t('trayMenu.unpinAction') : t('trayMenu.pinAction')}
          description={pinned ? t('trayMenu.pinnedOn') : t('trayMenu.pinnedOff')}
          active={pinned}
          onClick={run(onTogglePin)}
        />
        {state?.update_version ? (
          <MenuRow
            icon={<Download size={14} />}
            label={t('trayMenu.updateAvailable', { version: state.update_version })}
            active
            onClick={run(() => onNavigate('update'))}
          />
        ) : (
          <MenuRow
            icon={<RefreshCw size={14} />}
            label={t('trayMenu.checkUpdates')}
            onClick={run(() => onNavigate('update'))}
          />
        )}

        <div className="divider" />

        {state?.show_suite_recommendations !== false && (
          <>
            <MenuRow
              icon={
                <img
                  src="/cybergems-logo.png"
                  alt=""
                  className="h-[14px] w-[14px]"
                  draggable={false}
                />
              }
              label={t('trayMenu.suite.title')}
              active={suiteOpen}
              expanded={suiteOpen}
              hasPopup
              onClick={() => setSuiteOpen((open) => !open)}
            />
            {suiteOpen && (
              <div role="menu" aria-label={t('trayMenu.suite.title')} className="tray-menu-submenu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={run(() => {
                    setSuiteOpen(false);
                    void invoke('open_about_link', { target: 'website' }).catch(() => {});
                  })}
                  aria-label={t('trayMenu.suite.title')}
                  className="tray-menu-row tray-menu-row-brand"
                >
                  <span className="tray-menu-row-icon">
                    <img
                      src="/cybergems-logo.png"
                      alt=""
                      className="h-[15px] w-[15px] shrink-0"
                      draggable={false}
                    />
                  </span>
                  <span className="flex min-w-0 items-baseline justify-end">
                    <span className="truncate text-[13px] font-medium text-muted-foreground">
                      CyberGems
                    </span>
                  </span>
                </button>
                {SUITE_APPS.map((app) => (
                  <MenuRow
                    key={app.slug}
                    icon={<SuiteAppIcon src={app.icon} />}
                    label={app.name}
                    description={t(`suiteAppShort.${app.slug}`)}
                    onClick={run(() => {
                      setSuiteOpen(false);
                      void invoke('open_about_link', { target: `app:${app.slug}` }).catch(() => {});
                    })}
                  />
                ))}
                <div className="divider" />
                <MenuRow
                  icon={<ArrowRight size={14} />}
                  label={t('trayMenu.suite.viewAll')}
                  onClick={run(() => {
                    setSuiteOpen(false);
                    void invoke('open_about_link', { target: 'apps' }).catch(() => {});
                  })}
                />
              </div>
            )}
          </>
        )}

        <div className="divider" />

        <MenuRow icon={<X size={14} />} label={t('trayMenu.close')} onClick={run(onClose)} />
        <MenuRow
          icon={<Power size={14} />}
          label={t('trayMenu.quit')}
          danger
          onClick={run(() => void invoke('quit_app').catch(() => {}))}
        />
      </div>
    </div>
  );
}

/** A suite app icon; a missing PNG falls back to a diamond, like the reference flyout. */
function SuiteAppIcon({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Diamond size={14} aria-hidden="true" />;
  return (
    <img
      src={src}
      alt=""
      className="h-[15px] w-[15px] shrink-0"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

/** One menu row: icon, label, optional description and a trailing chevron. */
function MenuRow({
  icon,
  label,
  description,
  active,
  danger,
  expanded,
  hasPopup,
  noTruncate,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  description?: string;
  active?: boolean;
  danger?: boolean;
  expanded?: boolean;
  hasPopup?: boolean;
  noTruncate?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup={hasPopup ? 'menu' : undefined}
      aria-expanded={hasPopup ? Boolean(expanded) : undefined}
      onClick={onClick}
      className={['tray-menu-row', active ? 'is-active' : '', danger ? 'is-danger' : ''].join(' ')}
    >
      <span className="tray-menu-row-icon">{icon}</span>
      <span className={clsx('flex flex-1 flex-col items-start', !noTruncate && 'min-w-0')}>
        <span className={clsx('text-[13px]', noTruncate ? 'whitespace-nowrap' : 'truncate')}>
          {label}
        </span>
        {description && (
          <span className="truncate text-[12px] text-muted-foreground">{description}</span>
        )}
      </span>
      {hasPopup && (
        <ChevronRight
          size={12}
          className={
            expanded ? 'shrink-0 rotate-90 text-muted-foreground' : 'shrink-0 text-muted-foreground'
          }
        />
      )}
    </button>
  );
}
