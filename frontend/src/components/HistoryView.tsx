import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, BookmarkCheck, Search, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { invoke } from '@tauri-apps/api/core';
import type { HistoryRow } from '../types';
import { intlLocale } from '../i18n/languages';
import { createLookupTickets } from '../lib/lookupTickets';
import { ConfirmDialog } from './ConfirmDialog';
import { TextField } from './TextField';
import { Tooltip } from './Tooltip';

interface HistoryViewProps {
  onSelect: (word: string) => void;
}

function relativeTime(seconds: number, language: string): string {
  const now = Date.now() / 1000;
  const delta = Math.max(0, now - seconds);
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (delta < 60) return formatter.format(-Math.round(delta), 'second');
  if (delta < 3600) return formatter.format(-Math.round(delta / 60), 'minute');
  if (delta < 86400) return formatter.format(-Math.round(delta / 3600), 'hour');
  return formatter.format(-Math.round(delta / 86400), 'day');
}

/** Characters of an entry the delete confirmation shows at most. */
const CONFIRM_LABEL_CHARS = 60;

/**
 * Shortens an entry for the delete confirmation. A sentence of a few hundred
 * characters would fill the dialog on its own; its first words identify it.
 * Cut by code points so a surrogate pair is never split in half.
 */
function entryLabel(word: string): string {
  const chars = Array.from(word.trim());
  if (chars.length <= CONFIRM_LABEL_CHARS) return chars.join('');
  return `${chars
    .slice(0, CONFIRM_LABEL_CHARS - 1)
    .join('')
    .trimEnd()}…`;
}

/**
 * Compact history list, mirroring the density of CyberPaste's Compact mode:
 * one line per lookup with the word prominent and the translation muted.
 */
export function HistoryView({ onSelect }: HistoryViewProps) {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [filter, setFilter] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  // Clearing history is destructive, so it asks first. The dialog is the
  // panel's own: `window.confirm` renders the WebView's native one, which
  // ignores the theme and uses the browser language instead of the interface
  // language.
  const [confirmingClear, setConfirmingClear] = useState(false);
  // The row waiting for a delete confirmation. Deleting one entry has no undo,
  // and a saved word is one click away from being lost for good.
  const [confirmingDelete, setConfirmingDelete] = useState<HistoryRow | null>(null);
  // Only the newest load may publish its rows: a slow filter answer must not
  // overwrite newer results or resurrect a row that was just deleted.
  const loadTickets = useRef(createLookupTickets());

  const load = useCallback(async (query: string) => {
    const ticket = loadTickets.current.take();
    const isCurrent = () => loadTickets.current.isCurrent(ticket);
    setLoading(true);
    try {
      const result = await invoke<HistoryRow[]>('get_history', {
        query,
        limit: 300,
      });
      if (isCurrent()) setRows(result);
    } catch {
      if (isCurrent()) setRows([]);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  const firstLoadRef = useRef(true);
  useEffect(() => {
    // The first load runs immediately; filter edits are debounced.
    const delay = firstLoadRef.current ? 0 : 120;
    firstLoadRef.current = false;
    const timeout = window.setTimeout(() => void load(filter), delay);
    return () => window.clearTimeout(timeout);
  }, [filter, load]);

  const visible = useMemo(
    () => (savedOnly ? rows.filter((row) => row.saved) : rows),
    [rows, savedOnly]
  );

  const toggleSaved = async (row: HistoryRow) => {
    const next = !row.saved;
    setRows((current) =>
      current.map((item) => (item.id === row.id ? { ...item, saved: next } : item))
    );
    try {
      await invoke('set_history_saved', { id: row.id, saved: next });
    } catch {
      // Revert when the write fails so the row never lies about its state.
      setRows((current) =>
        current.map((item) => (item.id === row.id ? { ...item, saved: row.saved } : item))
      );
    }
  };

  const deleteRow = async (row: HistoryRow) => {
    setRows((current) => current.filter((item) => item.id !== row.id));
    try {
      await invoke('delete_history_row', { id: row.id });
    } catch {
      void load(filter);
    }
  };

  const clearAll = async () => {
    try {
      await invoke('clear_history');
      void load(filter);
    } catch {
      /* keep the list as it was */
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
        <div className="search-box group px-2.5 py-1.5">
          <Search size={14} className="search-icon mr-2 shrink-0" aria-hidden="true" />
          <TextField
            value={filter}
            onChange={setFilter}
            placeholder={t('history.searchPlaceholder')}
            className="search-input"
            autoFocus
          />
          {filter.length > 0 && (
            <button
              type="button"
              className="search-clear ml-1"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setFilter('')}
              aria-label={t('common.clear')}
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
          <span className="search-underline" aria-hidden="true" />
        </div>
        <Tooltip label={t('history.savedOnly')}>
          <button
            type="button"
            className={savedOnly ? 'icon-button is-active' : 'icon-button'}
            onClick={() => setSavedOnly((current) => !current)}
            aria-label={t('history.savedOnly')}
            aria-pressed={savedOnly}
          >
            <BookmarkCheck size={13} />
          </button>
        </Tooltip>
        <Tooltip label={t('history.clearAll')}>
          <button
            type="button"
            className="icon-button"
            onClick={() => setConfirmingClear(true)}
            aria-label={t('history.clearAll')}
          >
            <Trash2 size={13} />
          </button>
        </Tooltip>
      </div>

      <div className="scroll-area space-y-0.5">
        {loading && (
          <p className="py-6 text-center text-[12.5px] text-muted-foreground">
            {t('history.loading')}
          </p>
        )}
        {!loading && visible.length === 0 && (
          <p className="py-6 text-center text-[12.5px] text-muted-foreground">
            {t('history.empty')}
          </p>
        )}
        {visible.map((row) => (
          <div key={row.id} className="row-item group">
            <button
              type="button"
              className="min-w-0 flex-1 text-left"
              onClick={() => onSelect(row.word)}
            >
              <div className="flex items-baseline gap-1.5">
                <span className="truncate text-[14px] font-medium">{row.word}</span>
                <span className="shrink-0 text-[12px] uppercase text-muted-foreground">
                  {row.source_lang}→{row.target_lang}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="truncate text-[12.5px] text-muted-foreground">
                  {row.translation || '—'}
                </span>
                <span className="ml-auto shrink-0 text-[12px] text-muted-foreground">
                  {relativeTime(row.looked_up_at, intlLocale(i18n.language))}
                </span>
              </div>
            </button>
            <Tooltip label={row.saved ? t('history.unsaveWord') : t('history.saveWord')}>
              <button
                type="button"
                className={clsx('icon-button shrink-0', row.saved && 'is-active')}
                onClick={() => void toggleSaved(row)}
                aria-label={row.saved ? t('history.unsaveWord') : t('history.saveWord')}
                aria-pressed={row.saved}
              >
                {row.saved ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}
              </button>
            </Tooltip>
            <Tooltip label={t('history.deleteRow')}>
              <button
                type="button"
                className="icon-button shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                onClick={() => setConfirmingDelete(row)}
                aria-label={t('history.deleteRow')}
              >
                <Trash2 size={12} />
              </button>
            </Tooltip>
          </div>
        ))}
      </div>

      {confirmingClear && (
        <ConfirmDialog
          message={t('history.clearConfirm')}
          confirmLabel={t('history.clearConfirmAction')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setConfirmingClear(false)}
          onConfirm={() => {
            setConfirmingClear(false);
            void clearAll();
          }}
        />
      )}

      {confirmingDelete && (
        <ConfirmDialog
          message={t('history.deleteConfirm', { word: entryLabel(confirmingDelete.word) })}
          confirmLabel={t('history.deleteRow')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setConfirmingDelete(null)}
          onConfirm={() => {
            const row = confirmingDelete;
            setConfirmingDelete(null);
            void deleteRow(row);
          }}
        />
      )}
    </div>
  );
}
