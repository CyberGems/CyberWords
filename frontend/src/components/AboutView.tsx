import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { getTauriVersion, getVersion } from '@tauri-apps/api/app';
import {
  BookOpen,
  Bug,
  Check,
  ClipboardCopy,
  ExternalLink,
  Gem,
  Github,
  Heart,
  RefreshCw,
  Star,
  Tag,
} from 'lucide-react';

import { SUITE_APPS } from '../data/suiteApps';
import type { Settings } from '../types';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import { Tooltip } from './Tooltip';

/** The five featured apps in the suite strip, kept in a stable order. */
const SUITE_STRIP = SUITE_APPS.slice(0, 5);

interface AboutViewProps {
  settings: Settings;
  onShowOnboarding: () => void;
  onOpenUpdate: () => void;
}

type CheckState = 'idle' | 'checking' | 'latest' | 'available' | 'error';
type StarState = 'idle' | 'busy' | 'starred' | 'opened' | 'error';

interface UpdateStatusPayload {
  state: string;
  version: string;
}

const DONATE_HEART = '#F43F5E';

/** Splits the user agent into the two facts the suite diagnostics report. */
function webViewFacts(): { os: string; chrome: string } {
  const ua = navigator.userAgent;
  const windows = /Windows NT ([\d.]+)/.exec(ua)?.[1];
  const chrome = /Chrome\/([\d.]+)/.exec(ua)?.[1];
  return {
    os: windows ? `Windows NT ${windows}` : navigator.platform || 'Windows',
    chrome: chrome || '—',
  };
}

/**
 * The dedicated About view. It follows the suite pattern: adaptive brand,
 * version and description, updates, the other CyberGems apps, and a footer of
 * allowlisted links. Every external destination goes through the Rust
 * `open_about_link` command; the renderer never receives a URL to open.
 */
export function AboutView({ settings, onShowOnboarding, onOpenUpdate }: AboutViewProps) {
  const { t, i18n } = useTranslation();
  const [appVersion, setAppVersion] = useState('');
  const [isPortable, setIsPortable] = useState(false);
  const [checkState, setCheckState] = useState<CheckState>('idle');
  const [availableVersion, setAvailableVersion] = useState('');
  const [copied, setCopied] = useState(false);
  const [starState, setStarState] = useState<StarState>('idle');
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<number | null>(null);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    void getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(''));
    void invoke<boolean>('is_portable_build')
      .then(setIsPortable)
      .catch(() => setIsPortable(false));
    void invoke<UpdateStatusPayload | null>('get_update_status')
      .then((current) => {
        if (current?.version) {
          setAvailableVersion(current.version);
          setCheckState('available');
        }
      })
      .catch(() => {
        /* no status yet */
      });
    return () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  const showNotice = useCallback((message: string, timeout = 2400) => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = window.setTimeout(() => {
      setNotice('');
      noticeTimer.current = null;
    }, timeout);
  }, []);

  const openLink = useCallback(
    async (target: string) => {
      try {
        await invoke('open_about_link', { target });
      } catch {
        showNotice(t('about.linkFailed'));
      }
    },
    [showNotice, t]
  );

  const checkForUpdates = useCallback(async () => {
    if (isPortable || checkState === 'checking') return;
    setCheckState('checking');
    try {
      const result = await invoke<{ available: boolean }>('check_for_updates', {
        background: false,
      });
      if (!result.available) {
        setAvailableVersion('');
        setCheckState('latest');
        return;
      }
      const status = await invoke<UpdateStatusPayload | null>('get_update_status').catch(
        () => null
      );
      setAvailableVersion(status?.version ?? '');
      setCheckState('available');
    } catch {
      setCheckState('error');
    }
  }, [checkState, isPortable]);

  const giveStar = useCallback(async () => {
    if (starState === 'busy' || starState === 'starred') return;
    setStarState('busy');
    try {
      const result = await invoke<string>('star_repository');
      setStarState(result === 'starred' ? 'starred' : 'opened');
    } catch {
      setStarState('error');
    }
  }, [starState]);

  const copyDiagnostics = useCallback(async () => {
    try {
      const [version, tauriVersion] = await Promise.all([
        getVersion().catch(() => appVersion || '—'),
        getTauriVersion().catch(() => '—'),
      ]);
      const { os, chrome } = webViewFacts();
      const locale = i18n.resolvedLanguage || i18n.language || settings.ui_language;
      const lines = [
        t('about.diagnostics.app', { version: version || '—' }),
        t('about.diagnostics.tauri', { version: tauriVersion || '—' }),
        t('about.diagnostics.webview', { version: chrome }),
        t('about.diagnostics.os', { os }),
        t('about.diagnostics.locale', { locale }),
        t('about.diagnostics.theme', {
          theme: t(`settings.themes.${settings.theme}`),
          tint: t(`settings.tints.${settings.accent_tint}`),
        }),
        t('about.diagnostics.portable', {
          value: isPortable ? t('about.diagnostics.yes') : t('about.diagnostics.no'),
        }),
      ];
      await invoke('copy_to_clipboard', { text: lines.join('\n') });
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimer.current = null;
      }, 1800);
      showNotice(t('about.diagnosticsCopied'));
    } catch {
      showNotice(t('about.copyFailed'));
    }
  }, [appVersion, i18n.language, i18n.resolvedLanguage, isPortable, settings, showNotice, t]);

  const statusText = (() => {
    switch (checkState) {
      case 'checking':
        return t('about.checking');
      case 'latest':
        return t('about.upToDate', { version: appVersion || '…' });
      case 'available':
        return t('about.available', { version: availableVersion || '…' });
      case 'error':
        return t('about.checkFailed');
      default:
        return t('about.updateHint');
    }
  })();

  const starLabel = t(`githubStar.${starState}`);
  const diagnosticsLabel = copied ? t('about.diagnosticsCopied') : t('about.copyDiagnostics');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scroll-area space-y-4">
        <section className="about-hero">
          <BrandIcon className="about-hero-icon" />
          <BrandWordmark className="about-wordmark" />
          <div className="about-version-row">
            <span className="about-version">
              {t('about.version', { version: appVersion || '—' })}
            </span>
            {isPortable && <span className="about-portable-badge">{t('about.portableBadge')}</span>}
          </div>
          <p className="about-license">{t('settings.license')}</p>
          <p className="about-description">{t('about.description')}</p>
        </section>

        <section aria-labelledby="about-updates-heading">
          <h2 id="about-updates-heading" className="about-section-heading">
            <span aria-hidden="true" className="about-section-line" />
            {t('about.updates')}
            <span aria-hidden="true" className="about-section-line" />
          </h2>
          <div className="about-card">
            {isPortable ? (
              <p className="text-[12px] leading-snug text-muted-foreground">
                {t('about.portableNote')}
              </p>
            ) : (
              <div className="flex items-center gap-2">
                <p
                  role="status"
                  aria-live="polite"
                  className="min-w-0 flex-1 text-[12.5px] leading-snug"
                >
                  {statusText}
                </p>
                <button
                  type="button"
                  className="update-secondary flex shrink-0 items-center gap-1.5"
                  onClick={() => void checkForUpdates()}
                  disabled={checkState === 'checking'}
                >
                  <RefreshCw
                    size={11}
                    aria-hidden="true"
                    className={checkState === 'checking' ? 'animate-spin' : ''}
                  />
                  {t('about.checkUpdates')}
                </button>
              </div>
            )}
            {!isPortable && checkState === 'available' && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className="update-primary" onClick={onOpenUpdate}>
                  {t('about.reviewUpdate')}
                </button>
                <button
                  type="button"
                  className="update-link"
                  onClick={() => void openLink('releases')}
                >
                  <ExternalLink size={10} aria-hidden="true" />
                  {t('about.openReleases')}
                </button>
              </div>
            )}
            {isPortable && (
              <button
                type="button"
                className="update-link mt-2"
                onClick={() => void openLink('releases')}
              >
                <ExternalLink size={10} aria-hidden="true" />
                {t('about.openReleases')}
              </button>
            )}
          </div>
        </section>

        <section aria-labelledby="about-suite-heading">
          <h2 id="about-suite-heading" className="about-section-heading">
            <span aria-hidden="true" className="about-section-line" />
            {t('about.suiteTitle')}
            <span aria-hidden="true" className="about-section-line" />
          </h2>
          <div className="about-suite-grid">
            {SUITE_STRIP.map((app) => {
              const label = `${app.name}: ${t(`suiteAppShort.${app.slug}`)}`;
              return (
                <Tooltip key={app.slug} label={label} placement="top">
                  <button
                    type="button"
                    className="about-suite-app"
                    aria-label={label}
                    onClick={() => void openLink(`app:${app.slug}`)}
                  >
                    <img src={app.icon} alt="" draggable={false} />
                  </button>
                </Tooltip>
              );
            })}
          </div>
          <div className="mt-1 flex justify-center">
            <button type="button" className="update-link" onClick={() => void openLink('apps')}>
              {t('about.suiteMore')}
            </button>
          </div>
        </section>

        <div className="flex justify-center">
          <button
            type="button"
            className="update-secondary flex items-center gap-1.5"
            onClick={onShowOnboarding}
          >
            <BookOpen size={11} aria-hidden="true" />
            {t('settings.showOnboarding')}
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" aria-live="polite" className="about-feedback">
          {notice}
        </p>
      )}

      <footer className="about-footer">
        <button
          type="button"
          className="about-footer-brand"
          onClick={() => void openLink('website')}
        >
          {t('about.copyright', { year: new Date().getFullYear() })}
        </button>
        <div className="about-footer-links">
          <Tooltip label={t('about.websiteTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.websiteTooltip')}
              onClick={() => void openLink('website')}
            >
              <Gem size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('about.docsTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.docsTooltip')}
              onClick={() => void openLink('wiki')}
            >
              <BookOpen size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('about.githubTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.githubTooltip')}
              onClick={() => void openLink('repo')}
            >
              <Github size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('about.issuesTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.issuesTooltip')}
              onClick={() => void openLink('issues')}
            >
              <Bug size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={diagnosticsLabel} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={diagnosticsLabel}
              onClick={() => void copyDiagnostics()}
            >
              {copied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <ClipboardCopy size={14} aria-hidden="true" />
              )}
            </button>
          </Tooltip>
          <Tooltip label={t('about.releasesTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.releasesTooltip')}
              onClick={() => void openLink('releases')}
            >
              <Tag size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={starLabel} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={starLabel}
              aria-busy={starState === 'busy'}
              disabled={starState === 'busy' || starState === 'starred'}
              onClick={() => void giveStar()}
            >
              <Star
                size={14}
                aria-hidden="true"
                fill={starState === 'starred' ? 'currentColor' : 'none'}
              />
            </button>
          </Tooltip>
          <Tooltip label={t('about.donateTooltip')} placement="top">
            <button
              type="button"
              className="about-footer-button"
              aria-label={t('about.donateTooltip')}
              onClick={() => void openLink('donate')}
            >
              <Heart
                size={14}
                aria-hidden="true"
                color={DONATE_HEART}
                fill={DONATE_HEART}
                stroke="none"
              />
            </button>
          </Tooltip>
        </div>
      </footer>
    </div>
  );
}
