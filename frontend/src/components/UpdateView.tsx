import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getVersion } from '@tauri-apps/api/app';
import { ArrowRight, Download, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { localizeAppError } from '../lib/backendErrors';

type Phase = 'available' | 'downloading' | 'downloaded' | 'installing';

interface UpdateStatus {
  state: Phase;
  version: string;
  releaseNotes?: string;
  transferred: number;
  total?: number;
  cancelling: boolean;
  failed: boolean;
  manual: boolean;
  dismissed: boolean;
}

interface CheckResult {
  available: boolean;
}

interface UpdateViewProps {
  onClose: () => void;
}

/**
 * Pulls every user-facing bullet out of the release body. The body is the whole
 * release page, so it is cut before the Spanish mirror and before the
 * install/downloads sections, which are page chrome rather than changelog text.
 */
function highlights(body: string | undefined): string[] {
  if (!body) return [];
  const english = body
    .split('<details>')[0]
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .split(
      /^#{2,6}[^\S\r\n]+[^\r\n]*(?:before you install|antes de instalar|downloads|descargas|virustotal|checksums|sumas de verificaci)/im
    )[0];
  const out: string[] = [];
  for (const raw of english.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('- ') && !line.startsWith('* ')) continue;
    const text = line
      .slice(2)
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim();
    if (!text) continue;
    out.push(text);
  }
  return out;
}

export function UpdateView({ onClose }: UpdateViewProps) {
  const { t } = useTranslation();
  const [installed, setInstalled] = useState('');
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const errorMessage = error ? localizeAppError(t, error) : null;

  useEffect(() => {
    void getVersion()
      .then(setInstalled)
      .catch(() => setInstalled(''));
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await invoke<CheckResult>('check_for_updates', { background: false });
      if (!result.available) setStatus(null);
    } catch (failure) {
      setError(failure);
    } finally {
      setChecking(false);
      setChecked(true);
    }
  }, []);

  // The panel can open on a check that already finished (tray, startup), so the
  // current state comes first and the network call is only a fallback.
  useEffect(() => {
    void invoke<UpdateStatus | null>('get_update_status')
      .then((current) => {
        if (current) {
          setStatus(current);
          setChecked(true);
        } else {
          void check();
        }
      })
      .catch(() => void check());
  }, [check]);

  useEffect(() => {
    const unlisten = listen<UpdateStatus | null>('update:status', (event) => {
      setStatus(event.payload);
      if (event.payload) setChecked(true);
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  const notes = useMemo(() => highlights(status?.releaseNotes), [status?.releaseNotes]);

  const run = useCallback(async (command: string, args?: Record<string, unknown>) => {
    setError(null);
    try {
      await invoke(command, args);
    } catch (failure) {
      setError(failure);
    }
  }, []);

  const version = status?.version ?? '';
  const phase = status?.state;
  const percent =
    status && status.total
      ? Math.min(100, Math.round((status.transferred / status.total) * 100))
      : null;

  return (
    <div className="scroll-area space-y-3">
      {/* Version badges: what is installed, what is being offered. */}
      <div className="flex items-center gap-1.5">
        <span className="update-badge is-current" aria-label={t('update.installedAria')}>
          v{installed || '—'}
        </span>
        {version && (
          <>
            <ArrowRight size={11} className="shrink-0 text-muted-foreground/60" aria-hidden />
            <span className="update-badge is-latest" aria-label={t('update.availableAria')}>
              v{version}
            </span>
          </>
        )}
      </div>

      {!version && checked && !checking && (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          {errorMessage ? (
            <>
              {/* A failed check must never read as "up to date": the portable
                  build and a network error both land here. */}
              <p className="text-[12px] leading-snug text-destructive">{errorMessage}</p>
              <button
                type="button"
                onClick={() => void check()}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
              >
                <RefreshCw size={11} />
                {t('common.retry')}
              </button>
            </>
          ) : (
            <>
              <ShieldCheck size={20} className="text-muted-foreground/50" />
              <p className="text-[12.5px] text-muted-foreground">{t('update.upToDate')}</p>
              <button
                type="button"
                onClick={() => void check()}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[12.5px] transition-colors hover:bg-accent/60"
              >
                <RefreshCw size={11} />
                {t('update.checkAgain')}
              </button>
            </>
          )}
        </div>
      )}

      {!version && !checked && (
        <p className="text-[12.5px] text-muted-foreground">{t('update.checking')}</p>
      )}

      {version && (
        <>
          <p className="text-[13px] leading-snug">{t('update.available')}</p>

          {notes.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                {t('update.notes')}
              </div>
              <ul className="space-y-1">
                {notes.map((note) => (
                  <li key={note} className="flex gap-1.5 text-[12.5px] leading-snug">
                    <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-primary/70" />
                    <span className="min-w-0 flex-1 break-words">{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {phase === 'downloading' && (
            <div className="space-y-1">
              <div
                className="update-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent ?? 0}
              >
                <div className="update-progress-bar" style={{ width: `${percent ?? 8}%` }} />
              </div>
              <div className="flex justify-between text-[12px] text-muted-foreground">
                <span>{status?.cancelling ? t('update.cancelling') : t('update.downloading')}</span>
                {percent !== null && <span className="tabular-nums">{percent}%</span>}
              </div>
            </div>
          )}

          {phase === 'installing' && (
            <p className="text-[12.5px] text-muted-foreground">{t('update.installing')}</p>
          )}

          {errorMessage && (
            <p className="text-[12px] leading-snug text-destructive">{errorMessage}</p>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {phase === 'available' && !status?.failed && (
              <button
                type="button"
                onClick={() => void run('download_update', { version })}
                className="update-primary"
              >
                <Download size={11} />
                {t('update.download')}
              </button>
            )}

            {phase === 'downloading' && (
              <button
                type="button"
                onClick={() => void run('cancel_update_download', { version })}
                disabled={status?.cancelling}
                className="update-secondary"
              >
                {t('update.cancel')}
              </button>
            )}

            {phase === 'downloaded' && (
              <button
                type="button"
                onClick={() => void run('install_update', { version })}
                className="update-primary"
              >
                {t('update.install')}
              </button>
            )}

            {status?.failed && phase !== 'installing' && (
              <button
                type="button"
                onClick={() =>
                  void run(phase === 'downloaded' ? 'install_update' : 'download_update', {
                    version,
                  })
                }
                className="update-primary"
              >
                <RefreshCw size={11} />
                {t('common.retry')}
              </button>
            )}

            <button type="button" onClick={onClose} className="update-secondary">
              {t('update.later')}
            </button>

            <button
              type="button"
              onClick={() => void run('open_release_page', { version })}
              className="update-link"
            >
              <ExternalLink size={10} />
              {t('update.releasePage')}
            </button>

            {phase === 'available' && (
              <button
                type="button"
                onClick={() => {
                  void run('skip_update', { version });
                  onClose();
                }}
                className="update-link"
              >
                {t('update.skip')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
