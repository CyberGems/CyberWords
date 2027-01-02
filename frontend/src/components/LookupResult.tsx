import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { AlertCircle, AlignLeft, BookOpen, Languages, Tag, Volume2 } from 'lucide-react';
import type { WordEntry } from '../types';
import { groupNotices, noticeMessage, providerLabel } from '../lib/notices';
import { Tooltip } from './Tooltip';

interface LookupResultProps {
  entry: WordEntry | null;
  loading: boolean;
  error: string | null;
  onTermClick: (term: string) => void;
  /**
   * Copy `text` when the copy-on-click setting is on, and do nothing otherwise.
   * Used where looking the text up again makes no sense, such as the
   * translation of a phrase.
   */
  onCopyText: (text: string) => void;
  /** Speak a term in the given language. */
  onPronounce: (text: string, language: string) => void;
  /** Key of the clip currently playing, so only its button stays active. */
  speakingKey?: string | null;
}

/**
 * Small speaker button that sits inline with text, as in imTranslator. It is
 * separate from the header control: the header has no text next to it, so an
 * inline button is what makes the association obvious.
 */
function SpeakButton({
  text,
  language,
  active,
  onPronounce,
  label,
}: {
  text: string;
  language: string;
  active?: boolean;
  onPronounce: (text: string, language: string) => void;
  label: string;
}) {
  if (!text.trim()) return null;
  return (
    <Tooltip label={label}>
      <button
        type="button"
        className={`inline-flex shrink-0 items-center justify-center rounded-md p-0.5 transition-colors ${
          active ? 'bg-primary/15 text-primary' : 'text-primary/70 hover:text-primary'
        }`}
        onClick={(event) => {
          event.stopPropagation();
          onPronounce(text, language);
        }}
        aria-label={label}
      >
        <Volume2 size={13} />
      </button>
    </Tooltip>
  );
}

/**
 * Short label for a language code. The chip has no room for full names, and
 * the map that used to live here spelled every value as `code.toUpperCase()`,
 * so it was a second hard-coded language list with no effect.
 */
export function langLabel(code: string): string {
  return code.toUpperCase();
}

/** Identifies one clip so only the button that started it stays highlighted. */
export function speechKey(text: string, language: string): string {
  return `${language}\u0000${text}`;
}

/**
 * Whether a query is a phrase: more than one word, split on any whitespace.
 * It is the same line the backend draws to decide which providers to ask, so
 * the card and the lookup must agree on it.
 */
export function isPhrase(text: string): boolean {
  return text.trim().split(/\s+/).length > 1;
}

/**
 * The result body. It shows what each provider actually returned and stays
 * honest when a provider contributed nothing: a translation-only card is
 * labelled as such instead of pretending there are definitions.
 */
export function LookupResult({
  entry,
  loading,
  error,
  onTermClick,
  onCopyText,
  onPronounce,
  speakingKey,
}: LookupResultProps) {
  const { t } = useTranslation();

  // One line per provider. A provider can report several problems (a timeout
  // and a fallback failure, for example); listing them all as separate bullets
  // buries the useful ones.
  const groupedNotices = useMemo(() => groupNotices(entry?.notices ?? []), [entry?.notices]);

  if (loading) {
    return (
      <div className="scroll-area flex items-center justify-center">
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="text-[13px] text-muted-foreground"
        >
          {t('common.loading')}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="scroll-area flex flex-col items-center justify-center gap-2 text-center">
        <AlertCircle size={18} className="text-destructive" />
        <p role="alert" className="max-w-[260px] text-[13px] leading-snug text-muted-foreground">
          {error}
        </p>
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="scroll-area flex items-center justify-center">
        <p className="max-w-[260px] text-center text-[13px] leading-snug text-muted-foreground">
          {t('panel.noDefinitions')}
        </p>
      </div>
    );
  }

  const hasDefinitions = entry.senses.some((sense) => sense.definition.trim().length > 0);
  const hasTerms = entry.senses.some((sense) => sense.terms.length > 0);
  const phrase = isPhrase(entry.query);

  return (
    <div className="scroll-area space-y-3 fade-in">
      {/* Headline translation ------------------------------------------- */}
      {entry.translation && (
        <section>
          <div className="section-label flex items-center gap-1">
            <Languages size={10} />
            {t('panel.translation')}
          </div>
          <div className="flex items-start gap-1.5 px-2 py-1">
            <Tooltip label={t('panel.clickToCopy')}>
              <button
                type="button"
                onClick={() =>
                  phrase ? onCopyText(entry.translation) : onTermClick(entry.translation)
                }
                className={clsx(
                  'min-w-0 text-left text-[15px] font-medium transition-colors hover:text-primary',
                  // A sentence wraps inside the card instead of running off it.
                  phrase ? 'flex-1 leading-relaxed' : 'leading-snug'
                )}
              >
                {entry.translation}
              </button>
            </Tooltip>
            <SpeakButton
              text={entry.translation}
              language={entry.target_lang}
              active={speakingKey === speechKey(entry.translation, entry.target_lang)}
              onPronounce={onPronounce}
              label={t('panel.pronounce')}
            />
          </div>
          {entry.phonetic && !phrase && (
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[12.5px] italic text-muted-foreground">{entry.phonetic}</span>
              <SpeakButton
                text={entry.query}
                language={entry.source_lang}
                active={speakingKey === speechKey(entry.query, entry.source_lang)}
                onPronounce={onPronounce}
                label={t('panel.pronounce')}
              />
            </div>
          )}
        </section>
      )}

      {/* The card has content but no headline: say why. */}
      {entry.translation_missing && !entry.translation && (
        <p className="flex items-start gap-1.5 rounded-lg border border-destructive/25 bg-destructive/10 px-2 py-1.5 text-[12.5px] leading-snug text-muted-foreground">
          <AlertCircle size={13} className="mt-0.5 shrink-0 text-destructive" />
          {t('panel.translationMissing')}
        </p>
      )}

      {/* A phrase shows the text it came from: the header only names it, and
          the user must be able to check what was translated. */}
      {phrase && (
        <section>
          <div className="section-label flex items-center gap-1">
            <AlignLeft size={10} />
            {t('panel.original')}
          </div>
          <div className="flex items-start gap-1.5 px-2 py-1">
            <p className="min-w-0 flex-1 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
              {entry.query}
            </p>
            <SpeakButton
              text={entry.query}
              language={entry.source_lang}
              active={speakingKey === speechKey(entry.query, entry.source_lang)}
              onPronounce={onPronounce}
              label={t('panel.pronounce')}
            />
          </div>
        </section>
      )}

      {/* Dictionary card, grouped by part of speech --------------------- */}
      {hasTerms &&
        entry.senses
          .filter((sense) => sense.terms.length > 0)
          .map((sense, index) => (
            <section key={`terms-${index}`}>
              {sense.part_of_speech && <div className="pos-label">{sense.part_of_speech}</div>}
              <div className="flex flex-wrap gap-1.5">
                {sense.terms.map((term, termIndex) => (
                  <button
                    key={`${term}-${termIndex}`}
                    type="button"
                    className="term-chip"
                    onClick={() => onTermClick(term)}
                  >
                    {term}
                  </button>
                ))}
              </div>
              {sense.reverse.length > 0 && (
                <p className="mt-1 truncate text-[12px] text-muted-foreground">
                  {sense.reverse.slice(0, 6).join(' · ')}
                </p>
              )}
            </section>
          ))}

      {/* Definitions ---------------------------------------------------- */}
      {hasDefinitions && (
        <section>
          <div className="section-label flex items-center gap-1">
            <BookOpen size={10} />
            {t('panel.definition')}
          </div>
          <ol className="space-y-2">
            {entry.senses
              .filter((sense) => sense.definition.trim().length > 0)
              .slice(0, 6)
              .map((sense, index) => (
                <li key={`def-${index}`} className="text-[13px] leading-snug">
                  {sense.part_of_speech && (
                    <span className="mr-1 italic text-muted-foreground">
                      {sense.part_of_speech}.
                    </span>
                  )}
                  <span>{sense.definition}</span>
                  {sense.example && (
                    <p className="mt-0.5 border-l border-border pl-2 text-[12.5px] italic text-muted-foreground">
                      {sense.example}
                    </p>
                  )}
                </li>
              ))}
          </ol>
        </section>
      )}

      {!entry.translation && !hasDefinitions && !hasTerms && (
        <p className="py-4 text-center text-[13px] text-muted-foreground">
          {t('panel.noDefinitions')}
        </p>
      )}

      {/* Synonyms / antonyms ------------------------------------------- */}
      {entry.synonyms.length > 0 && (
        <section>
          <div className="section-label flex items-center gap-1">
            <Tag size={10} />
            {t('panel.synonyms')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {entry.synonyms.slice(0, 14).map((word, index) => (
              <button
                key={`${word}-${index}`}
                type="button"
                className="term-chip"
                onClick={() => onTermClick(word)}
              >
                {word}
              </button>
            ))}
          </div>
        </section>
      )}

      {entry.antonyms.length > 0 && (
        <section>
          <div className="section-label">{t('panel.antonyms')}</div>
          <div className="flex flex-wrap gap-1.5">
            {entry.antonyms.slice(0, 10).map((word, index) => (
              <button
                key={`${word}-${index}`}
                type="button"
                className="term-chip"
                onClick={() => onTermClick(word)}
              >
                {word}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Attribution and provider problems ----------------------------- */}
      {entry.sources.length > 0 && (
        <p className="pt-1 text-[12px] leading-snug text-muted-foreground">
          {t('panel.attribution', { sources: entry.sources.join(', ') })}
        </p>
      )}

      {entry.notices.length > 0 && (
        <details className="text-[12px] text-muted-foreground">
          <summary className="cursor-pointer select-none">
            {t('panel.providerNotices')} ({groupedNotices.length})
          </summary>
          <ul className="mt-1 space-y-0.5 pl-3">
            {groupedNotices.map((group) => {
              const label = providerLabel(t, group.provider);
              const messages = group.all.map((notice) => noticeMessage(t, notice));
              return (
                <li
                  key={group.provider}
                  className="list-disc"
                  // The provider may have reported more than one problem; the
                  // first line is enough to read, and the full text stays a hover
                  // away instead of turning the list into a wall of errors.
                  title={messages.length > 1 ? messages.join('\n') : undefined}
                >
                  {messages.length > 1
                    ? t('panel.noticeRepeat', { label, total: messages.length })
                    : messages[0]}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
