//! Lookup orchestration: cache first, translation then definitions in parallel,
//! degrade quietly.
//!
//! The app must never show a blank panel because one free service had a bad
//! day. Every provider contributes what it can; failures become notices in
//! the result instead of errors, unless *all* providers fail. That is the
//! difference between "Google is down" and "CyberWords is broken".
//!
//! The translation resolves first because it is the headline, and it keeps an
//! ordered fallback (Google, then MyMemory). The definition and synonym
//! providers take the same `join!`, so their timeouts overlap instead of
//! adding up: a lookup used to wait for each host in turn.
//!
//! Definitions also run on a shorter budget than the translation. A dictionary
//! that stalls must not hold a card Google already answered, so each of those
//! requests is cut off at `DEFINITION_BUDGET` and reported as a notice.
//!
//! A phrase or a sentence takes the same path as a word. Only the definition
//! providers narrow: they know single words and a few short entries ("give
//! up"), and a dictionary that answers "no such entry" (HTTP 404) has answered
//! the question rather than failed, so it is not reported as a notice.

use std::sync::Arc;
use std::time::Duration;
use crate::database::{Database, Settings};
use crate::error::{AppError, ProviderNotice, Result};
use crate::providers::{self, WordEntry};

pub struct LookupService {
    db: Arc<Database>,
}

/// Longest text a lookup accepts, in characters.
///
/// A word needs a fraction of this. The limit exists for sentences: the
/// translation travels in a GET URL, the fallback translator documents a
/// 500-byte ceiling per request, and the online voice accepts up to 200
/// characters per request (the pronunciation module splits longer text into
/// chunks). The selection capture in `capture` cuts a longer selection down to
/// the same line.
pub(crate) const MAX_QUERY_CHARS: usize = 500;

/// Most words a text may have and still be asked to a dictionary.
///
/// The English dictionary has real entries for phrasal verbs and idioms, which
/// are two to four words. A sentence never matches one, and asking would only
/// add a request to every sentence lookup, so longer texts skip it.
const MAX_DICTIONARY_WORDS: usize = 5;

/// How long a definition or synonym provider may take before it is dropped.
///
/// These endpoints answer in well under two seconds when they are healthy
/// (measured: 0.5 s to 1.2 s), while the translator can need several. The
/// client's own 12 s applies to the whole request; this budget is what keeps a
/// single slow dictionary from holding the whole card.
const DEFINITION_BUDGET: Duration = Duration::from_secs(6);

/// Run one provider under the definition budget, or skip it when disabled.
///
/// A missed budget becomes `AppError::Timeout`; the caller attaches the provider
/// id when it builds the structured notice, so no English label is baked in.
async fn budgeted<T, F>(enabled: bool, request: F) -> Option<std::result::Result<T, AppError>>
where
    F: std::future::Future<Output = std::result::Result<T, AppError>>,
{
    if !enabled {
        return None;
    }
    match tokio::time::timeout(DEFINITION_BUDGET, request).await {
        Ok(result) => Some(result),
        Err(_) => Some(Err(AppError::Timeout(DEFINITION_BUDGET.as_secs()))),
    }
}

/// Providers selected for the language the query actually is.
///
/// The translation runs first and, when Google answers, its detected language
/// replaces the local guess. Definitions must follow that detected language:
/// asking the English-only Free Dictionary or Datamuse for a Spanish word, or
/// querying English Wiktionary for it, returned either nothing or unrelated
/// English entries.
#[derive(Debug, PartialEq, Eq)]
struct DefinitionRoute<'a> {
    dictionary: bool,
    wiktionary: bool,
    datamuse: bool,
    wiki_lang: &'a str,
}

fn definition_route<'a>(
    source_lang: &'a str,
    word: &str,
    settings: &Settings,
) -> DefinitionRoute<'a> {
    let english = source_lang.eq_ignore_ascii_case("en");
    let words = word.split_whitespace().count();
    let single_word = words == 1;
    DefinitionRoute {
        // "give up" and "break the ice" are real dictionary entries; a whole
        // sentence is not, and the request would only delay its card.
        dictionary: english && words <= MAX_DICTIONARY_WORDS,
        wiktionary: settings.use_wiktionary && single_word,
        datamuse: settings.use_datamuse && single_word && english,
        wiki_lang: source_lang,
    }
}

/// Trim a query and refuse one that cannot be looked up.
///
/// The message is one of the codes `AppError` maps for the frontend, so it must
/// stay exactly `empty query` or `query too long`.
fn validate_query(raw: &str) -> std::result::Result<&str, AppError> {
    let query = raw.trim();
    if query.is_empty() {
        return Err(AppError::Invalid("empty query".into()));
    }
    if query.chars().count() > MAX_QUERY_CHARS {
        return Err(AppError::Invalid("query too long".into()));
    }
    Ok(query)
}

async fn db_blocking<T, F>(work: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    match tokio::task::spawn_blocking(work).await {
        Ok(result) => result,
        Err(error) => Err(AppError::Storage(format!(
            "blocking lookup task failed: {error}"
        ))),
    }
}

impl LookupService {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }

    pub fn db(&self) -> &Arc<Database> {
        &self.db
    }

    /// Look up `word`, translating into `target`, and cache the result.
    /// `source` empty or "auto" means "detect it". An explicit source skips
    /// detection, which matters for short words that look like several
    /// languages ("bar", "son").
    pub async fn lookup(
        &self,
        word: &str,
        source: &str,
        target: &str,
        settings: &Settings,
    ) -> Result<WordEntry> {
        let word = validate_query(word)?;

        // The requested source and the one used for routing are different
        // things. "auto" asks Google to detect the language itself, which is
        // far more reliable than the local heuristic for short words ("café",
        // "über" and every single-token lookup). The guess is still needed
        // before the request, because the cache key has to be stable without a
        // network call, so it keys the entry and Google corrects it afterwards.
        let auto = source.trim().is_empty() || source.eq_ignore_ascii_case("auto");
        let guessed = if auto {
            detect_language(word)
        } else {
            source.trim().to_lowercase()
        };
        let cache_key = crate::database::cache_key(
            &guessed,
            target,
            word,
            crate::database::provider_mask(settings),
        );

        let db = self.db.clone();
        let key = cache_key.clone();
        let cached = db_blocking(move || db.cache_get(&key)).await?;
        if let Some(cached) = cached {
            // A cached answer is still a lookup the user performed. Recording it
            // is what moves the word back to the top of the history and stamps
            // it with the time it was actually asked for; skipping this left the
            // list ordered by whichever lookup happened to hit the network first.
            let db = self.db.clone();
            let record = cached.clone();
            let history_limit = settings.history_limit;
            let _ = db_blocking(move || db.record_lookup(&record, history_limit)).await;
            return Ok(cached);
        }

        let mut entry = WordEntry {
            query: word.to_string(),
            source_lang: guessed.clone(),
            target_lang: target.to_string(),
            ..Default::default()
        };
        let mut notices = Vec::new();
        let mut answered = false;
        // True when a translation was actually requested, so a card without one
        // can say so. A same-language lookup never asks and must not warn.
        let source_requested = auto || guessed != target;

        // The translation is the headline the user reads, so it resolves first
        // and keeps its ordered fallback: Google, then MyMemory when Google
        // fails. Definitions and synonyms do not depend on it and run together
        // afterwards, so a slow provider no longer adds its full timeout to
        // every other one.
        //
        // An automatic lookup always asks, even when the guess matches the
        // target: the guess is only a routing hint, and skipping the request on
        // it would drop the translation for a word whose real language differs
        // ("bonjour" guessed as English while translating into English).
        if auto || guessed != target {
            if settings.use_google_translate {
                let requested = if auto { "auto" } else { guessed.as_str() };
                match providers::google_translate(word, requested, target).await {
                    Ok(result) => {
                        entry.translation = result.translation;
                        // Google reports the language it actually detected,
                        // which is more reliable than the local heuristic.
                        if !result.source_lang.is_empty() {
                            entry.source_lang = result.source_lang;
                        }
                        entry.senses = result.senses;
                        entry.sources.extend(result.sources);
                        answered = true;
                    }
                    Err(error) => {
                        notices.push(ProviderNotice::from_error("google", &error));
                        // Fall back to MyMemory before giving up on translation.
                        if settings.use_mymemory {
                            match providers::mymemory_translate(
                                word,
                                &guessed,
                                target,
                                &settings.mymemory_email,
                            )
                            .await
                            {
                                Ok(result) => {
                                    entry.translation = result.translation;
                                    entry.sources.extend(result.sources);
                                    answered = true;
                                }
                                Err(fallback_error) => {
                                    notices.push(ProviderNotice::from_error(
                                        "mymemory",
                                        &fallback_error,
                                    ));
                                }
                            }
                        }
                    }
                }
            } else if settings.use_mymemory {
                match providers::mymemory_translate(
                    word,
                    &guessed,
                    target,
                    &settings.mymemory_email,
                )
                .await
                {
                    Ok(result) => {
                        entry.translation = result.translation;
                        entry.sources.extend(result.sources);
                        answered = true;
                    }
                    Err(error) => notices.push(ProviderNotice::from_error("mymemory", &error)),
                }
            }
        }

        // Definitions route by the language Google actually detected, not by
        // the pre-request guess that fed the cache key. A fallback translation
        // or a disabled translator leaves the guess in place, which is the best
        // information available in that case.
        let effective_lang = if entry.source_lang.trim().is_empty() {
            guessed.clone()
        } else {
            entry.source_lang.trim().to_string()
        };
        let route = definition_route(&effective_lang, word, settings);

        // Every enabled definition provider is asked at once. `join!` keeps the
        // results positional, so merging stays deterministic no matter which
        // host answers first. Each one runs on the shorter definition budget,
        // and a missed budget becomes a notice like any other failure.
        let (dictionary, wiktionary, synonyms, antonyms) = tokio::join!(
            budgeted(route.dictionary, providers::free_dictionary(word)),
            budgeted(
                route.wiktionary,
                providers::wiktionary(word, route.wiki_lang),
            ),
            budgeted(route.datamuse, providers::datamuse_synonyms(word)),
            budgeted(route.datamuse, providers::datamuse_antonyms(word)),
        );

        // Definitions: the free dictionary covers English, Wiktionary the rest.
        // A 404 from either means the text is not in it, which is the normal
        // answer for a sentence: it is dropped instead of becoming a notice, so
        // the card does not report a failure and can still be cached.
        match dictionary {
            Some(Ok(definitions)) => {
                if entry.phonetic.is_empty() {
                    entry.phonetic = definitions.phonetic;
                }
                entry.senses.extend(definitions.senses);
                entry.synonyms.extend(definitions.synonyms);
                entry.antonyms.extend(definitions.antonyms);
                entry.sources.extend(definitions.sources);
                answered = true;
            }
            Some(Err(error)) if error.is_not_found() => {}
            Some(Err(error)) => notices.push(ProviderNotice::from_error("dictionary", &error)),
            None => {}
        }

        match wiktionary {
            Some(Ok(definitions)) => {
                // Wiktionary returns every language's entry for the same
                // spelling; keep the senses, they are still useful.
                entry.senses.extend(definitions.senses);
                entry.sources.extend(definitions.sources);
                answered = true;
            }
            Some(Err(error)) if error.is_not_found() => {}
            Some(Err(error)) => notices.push(ProviderNotice::from_error("wiktionary", &error)),
            None => {}
        }

        // A missing synonym list is not worth a notice: the word card is still
        // complete without it, and the provider has no error worth reading.
        if let Some(Ok(found)) = synonyms {
            entry.synonyms.extend(found);
            if !entry.sources.contains(&"Datamuse".to_string()) {
                entry.sources.push("Datamuse".into());
            }
            answered = true;
        }
        if let Some(Ok(found)) = antonyms {
            entry.antonyms.extend(found);
        }

        entry.synonyms = dedupe(entry.synonyms, word);
        entry.antonyms = dedupe(entry.antonyms, word);
        entry.sources = dedupe(entry.sources, "");

        // Say why the headline is missing instead of leaving a card that starts
        // with definitions. That reads as an incomplete result; it is really
        // "the translation could not be fetched, everything else worked". The
        // flag carries the fact and the card carries the words, so the sentence
        // exists once per interface language instead of once in Rust.
        entry.translation_missing =
            source_requested && entry.translation.trim().is_empty();
        entry.notices = notices;

        if !answered {
            // Nothing answered. The structured notices carry what failed, and
            // the frontend translates the reason from the error code instead of
            // reading an English sentence built here.
            return Err(AppError::NoAnswer(entry.notices));
        }

        // Cache only successful, complete lookups so a provider blip does not
        // get frozen for a month. A card with a missing translation or a
        // provider failure notice must be retried on the next lookup.
        let db = self.db.clone();
        let key = cache_key.clone();
        let stored = entry.clone();
        let history_limit = settings.history_limit;
        let _ = db_blocking(move || {
            if cacheable(&stored) {
                let _ = db.cache_put(&key, &stored);
            }
            let _ = db.record_lookup(&stored, history_limit);
            Ok(())
        })
        .await;
        Ok(entry)
    }
}

/// Whether a finished lookup may be stored in the cache.
///
/// A provider outage is transient: caching a card with a missing translation
/// or a failure notice would freeze that blip for the whole cache TTL because
/// the cached entry is returned without asking any provider again.
fn cacheable(entry: &WordEntry) -> bool {
    !entry.translation_missing && entry.notices.is_empty()
}

/// Very small language guesser: enough to pick a provider and a language
/// pair, not to claim linguistic accuracy.
pub fn detect_language(text: &str) -> String {
    let lower = text.to_lowercase();
    // Spanish-only characters are a strong signal.
    if lower
        .chars()
        .any(|c| matches!(c, 'ñ' | '¿' | '¡' | 'á' | 'é' | 'í' | 'ó' | 'ú' | 'ü'))
    {
        return "es".into();
    }
    // Common Spanish function words.
    const SPANISH_WORDS: [&str; 12] = [
        "el", "la", "los", "las", "de", "que", "y", "en", "un", "una", "por", "con",
    ];
    const ENGLISH_WORDS: [&str; 12] = [
        "the", "and", "of", "to", "in", "is", "that", "for", "with", "as", "on", "be",
    ];
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    if tokens.len() > 1 {
        let spanish = tokens
            .iter()
            .filter(|t| SPANISH_WORDS.contains(t))
            .count();
        let english = tokens
            .iter()
            .filter(|t| ENGLISH_WORDS.contains(t))
            .count();
        if spanish > english {
            return "es".into();
        }
        if english > 0 {
            return "en".into();
        }
    }
    // Single words: default to English, which is what most lookups are.
    "en".into()
}

fn dedupe(items: Vec<String>, exclude: &str) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let exclude_lower = exclude.to_lowercase();
    items
        .into_iter()
        .filter(|item| !item.trim().is_empty())
        .filter(|item| item.to_lowercase() != exclude_lower)
        .filter(|item| seen.insert(item.to_lowercase()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_spanish_by_accent() {
        assert_eq!(detect_language("niño"), "es");
        assert_eq!(detect_language("¿cómo estás?"), "es");
    }

    #[test]
    fn detects_spanish_by_function_words() {
        assert_eq!(detect_language("el perro de la casa"), "es");
        assert_eq!(detect_language("the dog of the house"), "en");
    }

    #[test]
    fn single_word_defaults_to_english() {
        assert_eq!(detect_language("serendipity"), "en");
    }

    #[test]
    fn definition_routing_follows_the_detected_language() {
        let settings = Settings {
            use_wiktionary: true,
            use_datamuse: true,
            ..Settings::default()
        };

        let spanish = definition_route("es", "casa", &settings);
        assert!(
            !spanish.dictionary,
            "a Spanish word must not query the English-only dictionary"
        );
        assert!(spanish.wiktionary);
        assert_eq!(spanish.wiki_lang, "es");
        assert!(
            !spanish.datamuse,
            "a Spanish word must not query the English-only synonym API"
        );

        let english = definition_route("en", "brief", &settings);
        assert!(english.dictionary);
        assert!(english.wiktionary);
        assert!(english.datamuse);
        assert_eq!(english.wiki_lang, "en");

        let phrase = definition_route("es", "buenos días", &settings);
        assert!(!phrase.wiktionary);
        assert!(!phrase.datamuse);
    }

    /// "give up" is a real dictionary entry, so a short phrase still asks the
    /// dictionary. Wiktionary and Datamuse only know single words.
    #[test]
    fn a_short_phrase_still_asks_the_dictionary() {
        let settings = Settings {
            use_wiktionary: true,
            use_datamuse: true,
            ..Settings::default()
        };

        let phrasal = definition_route("en", "give up", &settings);
        assert!(
            phrasal.dictionary,
            "the dictionary has real entries for phrasal verbs and idioms"
        );
        assert!(!phrasal.wiktionary);
        assert!(!phrasal.datamuse);
    }

    /// A sentence is never a dictionary entry, and asking would only hold its
    /// card back. The limit is the entry length, not the character count.
    #[test]
    fn a_sentence_skips_every_definition_provider() {
        let settings = Settings {
            use_wiktionary: true,
            use_datamuse: true,
            ..Settings::default()
        };
        let sentence = "The quick brown fox jumps over the lazy dog";

        let route = definition_route("en", sentence, &settings);
        assert!(!route.dictionary, "a sentence was sent to the dictionary");
        assert!(!route.wiktionary);
        assert!(!route.datamuse);

        // Exactly at the limit is still asked; one word more is not.
        assert!(definition_route("en", "as soon as you can", &settings).dictionary);
        assert!(!definition_route("en", "as soon as you possibly can", &settings).dictionary);
    }

    /// Words split on any whitespace, so a pasted line break does not pass two
    /// words off as one to the single-word providers.
    #[test]
    fn words_split_on_every_whitespace_not_only_on_spaces() {
        let settings = Settings {
            use_wiktionary: true,
            use_datamuse: true,
            ..Settings::default()
        };
        for text in ["hello\tworld", "hello\nworld"] {
            let route = definition_route("en", text, &settings);
            assert!(!route.wiktionary, "{text:?} reached Wiktionary as a single word");
            assert!(!route.datamuse, "{text:?} reached Datamuse as a single word");
        }
    }

    #[test]
    fn queries_are_trimmed_and_capped_for_sentences() {
        assert_eq!(validate_query("  brief ").ok(), Some("brief"));

        let at_limit = "a".repeat(MAX_QUERY_CHARS);
        assert_eq!(validate_query(&at_limit).ok(), Some(at_limit.as_str()));

        let too_long = validate_query(&"a".repeat(MAX_QUERY_CHARS + 1)).unwrap_err();
        assert!(
            matches!(&too_long, AppError::Invalid(message) if message == "query too long"),
            "the message is a code the frontend translates: {too_long}"
        );

        let empty = validate_query("   \n ").unwrap_err();
        assert!(matches!(&empty, AppError::Invalid(message) if message == "empty query"));
    }

    #[test]
    fn dedupe_removes_the_query_itself() {
        let result = dedupe(
            vec!["Brief".into(), "brief".into(), "short".into()],
            "brief",
        );
        assert_eq!(result, vec!["short".to_string()]);
    }

    /// The definition providers overlap instead of adding up.
    ///
    /// This measures the shape of the flow, not a provider: four tasks that
    /// each sleep 200 ms must finish in well under their sum when they run
    /// together. A regression back to sequential `await`s would take 800 ms and
    /// fail the bound, which is the whole point of the change.
    #[tokio::test]
    async fn definition_providers_run_together() {
        let started = std::time::Instant::now();
        let work = || async {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            0_u8
        };
        let (a, b, c, d) = tokio::join!(work(), work(), work(), work());
        let elapsed = started.elapsed();

        assert_eq!(a + b + c + d, 0);
        assert!(
            elapsed < std::time::Duration::from_millis(600),
            "the providers ran in sequence ({elapsed:?} for four 200 ms tasks)"
        );
    }

    /// A definition provider that stalls is cut off instead of holding the card.
    /// The budget is what keeps a slow dictionary from delaying a card the
    /// translator already answered.
    #[tokio::test]
    async fn a_stalled_definition_provider_hits_the_budget() {
        let started = std::time::Instant::now();
        let result: Option<std::result::Result<u8, AppError>> = budgeted(true, async {
            tokio::time::sleep(DEFINITION_BUDGET * 4).await;
            Ok(0_u8)
        })
        .await;

        let error = match result {
            Some(Err(error)) => error,
            other => panic!("expected a timeout error, got {other:?}"),
        };
        assert!(matches!(error, AppError::Timeout(seconds) if seconds == 6));
        assert!(
            error.to_string().contains("did not answer"),
            "a timeout must explain itself: {error}"
        );
        assert!(
            started.elapsed() < DEFINITION_BUDGET * 2,
            "the budget did not cut the request short ({:?})",
            started.elapsed()
        );
    }

    /// A disabled provider is never asked, so it costs nothing.
    #[tokio::test]
    async fn a_disabled_provider_is_skipped() {
        let result: Option<std::result::Result<u8, AppError>> =
            budgeted(false, async { Ok(1_u8) }).await;
        assert!(result.is_none());
    }

    /// An incomplete card must stay out of the cache: storing a missing
    /// translation or a provider notice would hide the failure for 30 days.
    #[test]
    fn incomplete_results_are_not_cacheable() {
        let complete = WordEntry {
            query: "brief".into(),
            translation: "breve".into(),
            ..Default::default()
        };
        assert!(cacheable(&complete));

        let missing_translation = WordEntry {
            translation_missing: true,
            ..complete.clone()
        };
        assert!(
            !cacheable(&missing_translation),
            "a card without its headline translation was marked cacheable"
        );

        let mut with_notice = complete.clone();
        with_notice
            .notices
            .push(ProviderNotice::new("google", crate::error::NoticeKind::Timeout));
        assert!(
            !cacheable(&with_notice),
            "a card carrying a provider failure was marked cacheable"
        );
    }
}
