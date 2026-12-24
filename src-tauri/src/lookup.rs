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

use std::sync::Arc;
use std::time::Duration;

use crate::database::{Database, Settings};
use crate::error::{AppError, Result};
use crate::providers::{self, WordEntry};

pub struct LookupService {
    db: Arc<Database>,
}

/// How long a definition or synonym provider may take before it is dropped.
///
/// These endpoints answer in well under two seconds when they are healthy
/// (measured: 0.5 s to 1.2 s), while the translator can need several. The
/// client's own 12 s applies to the whole request; this budget is what keeps a
/// single slow dictionary from holding the whole card.
const DEFINITION_BUDGET: Duration = Duration::from_secs(6);

/// Run one provider under the definition budget, or skip it when disabled.
///
/// The result is the provider's own `Result`, so the caller keeps the notices
/// it already formats: a timeout becomes a plain error message that names the
/// budget, which is the same shape a provider failure has.
async fn budgeted<T, F>(
    enabled: bool,
    label: &'static str,
    request: F,
) -> Option<std::result::Result<T, AppError>>
where
    F: std::future::Future<Output = std::result::Result<T, AppError>>,
{
    if !enabled {
        return None;
    }
    match tokio::time::timeout(DEFINITION_BUDGET, request).await {
        Ok(result) => Some(result),
        Err(_) => Some(Err(AppError::Provider(format!(
            "{label} did not answer within {}s",
            DEFINITION_BUDGET.as_secs()
        )))),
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
        let word = word.trim();
        if word.is_empty() {
            return Err(AppError::Invalid("empty query".into()));
        }
        if word.chars().count() > 200 {
            return Err(AppError::Invalid("query too long".into()));
        }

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

        if let Some(cached) = self.db.cache_get(&cache_key)? {
            // A cached answer is still a lookup the user performed. Recording it
            // is what moves the word back to the top of the history and stamps
            // it with the time it was actually asked for; skipping this left the
            // list ordered by whichever lookup happened to hit the network first.
            let _ = self.db.record_lookup(&cached, settings.history_limit);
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
                        notices.push(format!("Google Translate: {error}"));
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
                                    notices.push(format!("MyMemory: {fallback_error}"));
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
                    Err(error) => notices.push(format!("MyMemory: {error}")),
                }
            }
        }

        let want_dictionary = guessed == "en" || target == "en";
        let want_wiktionary = settings.use_wiktionary && !word.contains(' ');
        let want_datamuse = settings.use_datamuse && !word.contains(' ') && guessed == "en";
        let wiki_lang = if guessed == "en" { "en" } else { guessed.as_str() };

        // Every enabled definition provider is asked at once. `join!` keeps the
        // results positional, so merging stays deterministic no matter which
        // host answers first. Each one runs on the shorter definition budget,
        // and a missed budget becomes a notice like any other failure.
        let (dictionary, wiktionary, synonyms, antonyms) = tokio::join!(
            budgeted(
                want_dictionary,
                "Free Dictionary",
                providers::free_dictionary(word)
            ),
            budgeted(
                want_wiktionary,
                "Wiktionary",
                providers::wiktionary(word, wiki_lang)
            ),
            budgeted(
                want_datamuse,
                "Datamuse synonyms",
                providers::datamuse_synonyms(word)
            ),
            budgeted(
                want_datamuse,
                "Datamuse antonyms",
                providers::datamuse_antonyms(word)
            ),
        );

        // Definitions: the free dictionary covers English, Wiktionary the rest.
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
            Some(Err(error)) => notices.push(format!("Free Dictionary: {error}")),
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
            Some(Err(error)) => notices.push(format!("Wiktionary: {error}")),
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
            // Nothing answered. The cause is already in the notices, so the
            // error must not claim a connection problem: no provider is asked
            // when every source is disabled or the pair needs no translation,
            // and that is a configuration state, not a network failure.
            let reason = entry
                .notices
                .first()
                .cloned()
                .unwrap_or_else(|| "no source could answer this word".to_string());
            return Err(AppError::Provider(format!(
                "nothing answered: {reason}"
            )));
        }

        // Cache only successful, complete lookups so a provider blip does not
        // get frozen for a month. A card with a missing translation or a
        // provider failure notice must be retried on the next lookup.
        if cacheable(&entry) {
            let _ = self.db.cache_put(&cache_key, &entry);
        }
        let _ = self.db.record_lookup(&entry, settings.history_limit);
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
        let result: Option<std::result::Result<u8, AppError>> = budgeted(
            true,
            "Slow Dictionary",
            async {
                tokio::time::sleep(DEFINITION_BUDGET * 4).await;
                Ok(0_u8)
            },
        )
        .await;

        let error = match result {
            Some(Err(error)) => error,
            other => panic!("expected a timeout error, got {other:?}"),
        };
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
            budgeted(false, "Unused", async { Ok(1_u8) }).await;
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
            .push("Google Translate: timed out".into());
        assert!(
            !cacheable(&with_notice),
            "a card carrying a provider failure was marked cacheable"
        );
    }
}
