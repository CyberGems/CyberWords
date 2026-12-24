import { invoke } from '@tauri-apps/api/core';
import { getTauriVersion, getVersion } from '@tauri-apps/api/app';
import type { TFunction } from 'i18next';
import type { Settings } from '../types';

/** Splits the user agent into the two facts the suite diagnostics report. */
export function webViewFacts(): { os: string; chrome: string } {
  const ua = navigator.userAgent;
  const windows = /Windows NT ([\d.]+)/.exec(ua)?.[1];
  const chrome = /Chrome\/([\d.]+)/.exec(ua)?.[1];
  return {
    os: windows ? `Windows NT ${windows}` : navigator.platform || 'Windows',
    chrome: chrome || '—',
  };
}

/** Builds the localized diagnostic report shared by About and the Help menus. */
export async function buildDiagnosticInfo(
  settings: Settings,
  t: TFunction,
  locale: string
): Promise<string> {
  const [version, tauriVersion, portable] = await Promise.all([
    getVersion().catch(() => '—'),
    getTauriVersion().catch(() => '—'),
    invoke<boolean>('is_portable_build').catch(() => false),
  ]);
  const { os, chrome } = webViewFacts();
  return [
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
      value: portable ? t('about.diagnostics.yes') : t('about.diagnostics.no'),
    }),
  ].join('\n');
}

/** Copies the shared diagnostic report through the Rust clipboard command. */
export async function copyDiagnosticInfo(
  settings: Settings,
  t: TFunction,
  locale: string
): Promise<void> {
  const text = await buildDiagnosticInfo(settings, t, locale);
  await invoke('copy_to_clipboard', { text });
}
