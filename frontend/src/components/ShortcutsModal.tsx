import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Search, X } from 'lucide-react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { GLOBAL_SHORTCUTS, SHORTCUTS_SHEET } from '../lib/shortcutsSheet';
import type { Settings } from '../types';
import { TextField } from './TextField';

interface ShortcutsModalProps {
  settings: Pick<Settings, 'lookup_shortcut' | 'search_shortcut'>;
  onClose: () => void;
}

interface SheetRow {
  id: string;
  label: string;
  chords: string[];
  empty: string;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function KeyChips({ chord }: { chord: string }) {
  const parts = chord
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  return (
    <span className="shortcuts-sheet-chord">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="inline-flex items-center gap-1">
          {index > 0 && (
            <span className="shortcuts-sheet-or" aria-hidden="true">
              +
            </span>
          )}
          <kbd className="shortcuts-key">{part}</kbd>
        </span>
      ))}
    </span>
  );
}

/**
 * Dedicated keyboard shortcuts sheet. Escape, the X button and a click on the
 * backdrop close it; focus is trapped in the card and restored to the opener.
 */
export function ShortcutsModal({ settings, onClose }: ShortcutsModalProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useDialogFocusTrap(dialogRef, { initialFocus: searchRef });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A text-field context menu closes first; a confirmation on top keeps
      // its own Escape.
      if (document.querySelector('.context-menu, .confirm-card')) return;
      event.preventDefault();
      event.stopPropagation();
      if (query.trim()) {
        setQuery('');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [query, onClose]);

  const needle = normalizeSearch(query);
  const matches = (label: string, chords: string[], empty = '') =>
    !needle ||
    normalizeSearch(label).includes(needle) ||
    normalizeSearch(chords.join(' ')).includes(needle) ||
    normalizeSearch(empty).includes(needle);

  const globalEntries: SheetRow[] = GLOBAL_SHORTCUTS.map((entry) => {
    const accelerator = settings[entry.setting].trim();
    return {
      id: entry.id,
      label: t(`shortcutsSheet.items.${entry.id}`),
      chords: accelerator ? [accelerator] : [],
      empty: t('shortcutsSheet.noShortcut'),
    };
  }).filter((entry) => matches(entry.label, entry.chords, entry.empty));

  const groups = [
    { id: 'global', entries: globalEntries },
    ...SHORTCUTS_SHEET.map((group) => ({
      id: group.id,
      entries: group.entries
        .map((entry) => ({
          id: entry.id,
          label: t(`shortcutsSheet.items.${entry.id}`),
          chords: entry.chords,
          empty: '',
        }))
        .filter((entry) => matches(entry.label, entry.chords)),
    })),
  ].filter((group) => group.entries.length > 0);

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="shortcuts-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        data-shortcuts-sheet="true"
      >
        <div className="shortcuts-sheet-header">
          <span className="shortcuts-sheet-title-icon" aria-hidden="true">
            <Keyboard size={15} />
          </span>
          <div className="shortcuts-sheet-heading">
            <h2 id={titleId}>{t('shortcutsSheet.title')}</h2>
            <p id={subtitleId}>{t('shortcutsSheet.subtitle')}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t('shortcutsSheet.close')}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="shortcuts-sheet-search" role="search">
          <div className="search-box group px-2.5 py-1.5">
            <Search size={14} className="search-icon mr-2 shrink-0" aria-hidden="true" />
            <TextField
              type="search"
              value={query}
              onChange={setQuery}
              placeholder={t('shortcutsSheet.searchPlaceholder')}
              ariaLabel={t('shortcutsSheet.searchLabel')}
              inputRef={searchRef}
              className="search-input"
            />
            {query.length > 0 && (
              <button
                type="button"
                className="search-clear ml-1"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                aria-label={t('shortcutsSheet.clearSearch')}
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
            <span className="search-underline" aria-hidden="true" />
          </div>
        </div>

        <div className="shortcuts-sheet-body">
          {groups.length === 0 ? (
            <p className="shortcuts-sheet-empty">{t('shortcutsSheet.noResults')}</p>
          ) : (
            groups.map((group) => (
              <section
                key={group.id}
                className="shortcuts-sheet-group"
                aria-label={t(`shortcutsSheet.groups.${group.id}`)}
              >
                <h3>{t(`shortcutsSheet.groups.${group.id}`)}</h3>
                <dl className="shortcuts-sheet-list">
                  {group.entries.map((entry) => (
                    <div key={entry.id} className="shortcuts-sheet-row">
                      <dt>{entry.label}</dt>
                      <dd>
                        {entry.chords.length === 0 ? (
                          <span className="shortcuts-sheet-none">{entry.empty}</span>
                        ) : (
                          <span className="shortcuts-sheet-chords">
                            {entry.chords.map((chord, index) => (
                              <span
                                key={`${chord}-${index}`}
                                className="shortcuts-sheet-chord-group"
                              >
                                {index > 0 && (
                                  <span className="shortcuts-sheet-or" aria-hidden="true">
                                    /
                                  </span>
                                )}
                                <KeyChips chord={chord} />
                              </span>
                            ))}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))
          )}
        </div>

        <div className="shortcuts-sheet-footer">
          <button
            type="button"
            className="update-secondary flex items-center gap-1.5"
            onClick={onClose}
          >
            {t('shortcutsSheet.close')}
            <kbd className="shortcuts-key" aria-hidden="true">
              Esc
            </kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
