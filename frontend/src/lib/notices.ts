import type { TFunction } from 'i18next';
import type { ProviderNotice } from '../types';

/**
 * Collapse structured provider notices for the card.
 *
 * The backend reports a provider id and a closed failure kind, never an English
 * sentence. One line per provider is what the user needs: a provider that
 * reported two problems must not push every other provider off the list, and
 * every localized message stays available as a tooltip.
 */
export interface NoticeGroup {
  /** Stable provider id: google, mymemory, dictionary, wiktionary, datamuse. */
  provider: string;
  /** Every notice in this group, in the order the backend reported them. */
  all: ProviderNotice[];
}

export function groupNotices(notices: readonly ProviderNotice[]): NoticeGroup[] {
  const groups = new Map<string, ProviderNotice[]>();
  for (const notice of notices) {
    const key = notice.provider || 'unknown';
    const existing = groups.get(key);
    if (existing) existing.push(notice);
    else groups.set(key, [notice]);
  }
  return [...groups.entries()].map(([provider, all]) => ({ provider, all }));
}

const PROVIDER_LABEL_KEYS: Record<string, string> = {
  google: 'notices.providers.google',
  mymemory: 'notices.providers.mymemory',
  dictionary: 'notices.providers.dictionary',
  wiktionary: 'notices.providers.wiktionary',
  datamuse: 'notices.providers.datamuse',
};

/** Localized provider name with a generic fallback for unknown ids. */
export function providerLabel(t: TFunction, provider: string): string {
  const key = PROVIDER_LABEL_KEYS[provider];
  return key ? t(key) : t('notices.providers.unknown');
}

/** Localized sentence for one structured provider failure. */
export function noticeMessage(t: TFunction, notice: ProviderNotice): string {
  const provider = providerLabel(t, notice.provider);
  switch (notice.kind) {
    case 'timeout':
      return t('notices.timeout', { provider });
    case 'network':
      return t('notices.network', { provider });
    case 'http':
      return t('notices.http', { provider, status: notice.status ?? '' });
    default:
      return t('notices.failed', { provider });
  }
}
