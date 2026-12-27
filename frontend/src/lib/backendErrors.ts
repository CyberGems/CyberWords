import type { TFunction } from 'i18next';
import type { ProviderNotice } from '../types';
import { noticeMessage } from './notices.ts';

/** Structured rejection payload emitted by Rust `AppError` and updater commands. */
export interface AppErrorPayload {
  code: string;
  status?: number;
  notices?: ProviderNotice[];
}

const ERROR_KEYS: Record<string, string> = {
  queryEmpty: 'errors.queryEmpty',
  queryTooLong: 'errors.queryTooLong',
  noProvider: 'errors.noProvider',
  timeout: 'errors.timeout',
  network: 'errors.network',
  http: 'errors.http',
  provider: 'errors.provider',
  storage: 'errors.storage',
  invalid: 'errors.invalid',
  unknown: 'errors.unknown',
  portableUpdatesUnavailable: 'update.errors.portable',
  updateTimeout: 'update.errors.timeout',
  noUpdatePending: 'update.errors.noPending',
  updateUnavailable: 'update.errors.notAvailable',
  cancelNotDownloading: 'update.errors.notDownloading',
  updateNotReady: 'update.errors.notReady',
  packageMissing: 'update.errors.packageMissing',
  downloadFailed: 'update.errors.downloadFailed',
  installFailed: 'update.errors.installFailed',
  releasePageFailed: 'update.errors.releasePageFailed',
  invalidReleaseVersion: 'update.errors.invalidVersion',
};

export function parseAppError(failure: unknown): AppErrorPayload {
  if (failure && typeof failure === 'object') {
    const candidate = failure as Partial<AppErrorPayload>;
    if (typeof candidate.code === 'string') {
      return {
        code: candidate.code,
        status: typeof candidate.status === 'number' ? candidate.status : undefined,
        notices: Array.isArray(candidate.notices) ? candidate.notices : undefined,
      };
    }
  }
  return { code: 'unknown' };
}

/** Turn a backend rejection into the sentence in the active interface language. */
export function localizeAppError(t: TFunction, failure: unknown): string {
  const payload = parseAppError(failure);
  if (payload.code === 'updateCheckFailed') {
    return t('update.checkFailed');
  }
  if (payload.code === 'http') {
    return t('errors.http', { status: payload.status ?? '' });
  }
  if (payload.code === 'noProvider' && payload.notices && payload.notices.length > 0) {
    const reasons = payload.notices.map((notice) => noticeMessage(t, notice)).join(' ');
    return `${t('errors.noProvider')} ${reasons}`;
  }
  const key = ERROR_KEYS[payload.code] ?? 'errors.unknown';
  return t(key);
}
