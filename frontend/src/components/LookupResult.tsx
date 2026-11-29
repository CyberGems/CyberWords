import { useTranslation } from 'react-i18next';
import { AlertCircle, BookOpen, Languages, Tag, Volume2 } from 'lucide-react';
import type { WordEntry } from '../types';

interface LookupResultProps {
  entry: WordEntry | null;
  loading: boolean;
  error: string | null;
  onTermClick: (term: string) => void;
  /** Speak a term in the given language. */
  onPronounce: (text: string, language: string) => void;
  /** True while a clip is playing, so the button can show it. */
  speaking?: boolean;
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
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center rounded-md p-0.5 transition-colors${
        active ? 'bg-primary/15 text-primary' : 'text-primary/70 hover:text-primary'
      }`}
      onClick={(event) => {
        event.stopPropagation();
        onPronounce(text, language);
      }}
      title={label}
      aria-label={label}
    >
      <Volume2 size={13} />
    </button>
  );
}

/** Language code to a readable short label; falls back to the upper-case code. */
const LANG_LABELS: Record<string, string> = {
  en: 'EN',
  es: 'ES',
  fr: 'FR',
  de: 'DE',
  it: 'IT',
  pt: 'PT',
  ja: 'JA',
  zh: 'ZH',
};

function langLabel(code: string): string {
  return LANG_LABELS[code] ?? code.toUpperCase();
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
  onPronounce,
  speaking,
}: LookupResultProps) {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="scroll-area flex items-center justify-center">
        <span className="text-[12px] text-muted-foreground">{t('common.loading')}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="scroll-area flex flex-col items-center justify-center gap-2 text-center">
        <AlertCircle size={18} className="text-destructive" />
        <p className="max-w-[260px] text-[12px] leading-snug text-muted-foreground">{error}</p>
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="scroll-area flex items-center justify-center">
        <p className="max-w-[260px] text-center text-[12px] leading-snug text-muted-foreground">
          {t('panel.noDefinitions')}
        </p>
      </div>
    );
  }

  const hasDefinitions = entry.senses.some((sense) => sense.definition.trim().length > 0);
  const hasTerms = entry.senses.some((sense) => sense.terms.length > 0);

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
            <button
              type="button"
              onClick={() => onTermClick(entry.translation)}
              className="min-w-0 text-left text-[15px] font-medium leading-snug transition-colors hover:text-primary"
              title={t('panel.clickToCopy')}
            >
              {entry.translation}
            </button>
            <SpeakButton
              text={entry.translation}
              language={entry.target_lang}
              active={speaking}
              onPronounce={onPronounce}
              label={t('panel.pronounce')}
            />
          </div>
          {entry.phonetic && (
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[11px] italic text-muted-foreground">{entry.phonetic}</span>
              <SpeakButton
                text={entry.query}
                language={entry.source_lang}
                active={speaking}
                onPronounce={onPronounce}
                label={t('panel.pronounce')}
              />
            </div>
          )}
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
                {sense.terms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="term-chip"
                    onClick={() => onTermClick(term)}
                    title={t('panel.clickToCopy')}
                  >
                    {term}
                  </button>
                ))}
              </div>
              {sense.reverse.length > 0 && (
                <p className="mt-1 truncate text-[10px] text-muted-foreground">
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
                <li key={`def-${index}`} className="text-[12px] leading-snug">
                  {sense.part_of_speech && (
                    <span className="mr-1 italic text-muted-foreground">
                      {sense.part_of_speech}.
                    </span>
                  )}
                  <span>{sense.definition}</span>
                  {sense.example && (
                    <p className="mt-0.5 border-l border-border pl-2 text-[11px] italic text-muted-foreground">
                      {sense.example}
                    </p>
                  )}
                </li>
              ))}
          </ol>
        </section>
      )}

      {!entry.translation && !hasDefinitions && !hasTerms && (
        <p className="py-4 text-center text-[12px] text-muted-foreground">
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
            {entry.synonyms.slice(0, 14).map((word) => (
              <button
                key={word}
                type="button"
                className="term-chip"
                onClick={() => onTermClick(word)}
                title={t('panel.clickToCopy')}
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
            {entry.antonyms.slice(0, 10).map((word) => (
              <button
                key={word}
                type="button"
                className="term-chip"
                onClick={() => onTermClick(word)}
                title={t('panel.clickToCopy')}
              >
                {word}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Attribution and provider problems ----------------------------- */}
      {entry.sources.length > 0 && (
        <p className="pt-1 text-[10px] leading-snug text-muted-foreground/80">
          {t('panel.attribution', { sources: entry.sources.join(', ') })}
        </p>
      )}

      {entry.notices.length > 0 && (
        <details className="text-[10px] text-muted-foreground/80">
          <summary className="cursor-pointer select-none">
            {t('panel.providerNotices')} ({entry.notices.length})
          </summary>
          <ul className="mt-1 space-y-0.5 pl-3">
            {entry.notices.map((notice, index) => (
              <li key={index} className="list-disc">
                {notice}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export { langLabel };
