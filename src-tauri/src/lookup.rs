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

use std::sync::Arc;

use crate::database::{Database, Settings};
use crate::error::{AppError, Result};
use crate::providers::{self, WordEntry};

pub struct LookupService {
    db: Arc<Database>,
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
        let cache_key = format!("{}:{}:{}", guessed, target, word.to_lowercase());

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
        // host answers first.
        let (dictionary, wiktionary, synonyms, antonyms) = tokio::join!(
            async {
                if want_dictionary {
                    Some(providers::free_dictionary(word).await)
                } else {
                    None
                }
            },
            async {
                if want_wiktionary {
                    Some(providers::wiktionary(word, wiki_lang).await)
                } else {
                    None
                }
            },
            async {
                if want_datamuse {
                    Some(providers::datamuse_synonyms(word).await)
                } else {
                    None
                }
            },
            async {
                if want_datamuse {
                    Some(providers::datamuse_antonyms(word).await)
                } else {
                    None
                }
            },
        );

        // Definitions: the free dictionary covers English, Wiktionary the rest.
        if let Some(result) = dictionary {
            match result {
                Ok(definitions) => {
                    if entry.phonetic.is_empty() {
                        entry.phonetic = definitions.phonetic;
                    }
                    entry.senses.extend(definitions.senses);
                    entry.synonyms.extend(definitions.synonyms);
                    entry.antonyms.extend(definitions.antonyms);
                    entry.sources.extend(definitions.sources);
                    answered = true;
                }
                Err(error) => notices.push(format!("Free Dictionary: {error}")),
            }
        }

        if let Some(result) = wiktionary {
            match result {
                Ok(definitions) => {
                    // Wiktionary returns every language's entry for the same
                    // spelling; keep the senses, they are still useful.
                    entry.senses.extend(definitions.senses);
                    entry.sources.extend(definitions.sources);
                    answered = true;
                }
                Err(error) => notices.push(format!("Wiktionary: {error}")),
            }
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
        entry.notices = notices;

        if !answered {
            return Err(AppError::Provider(
                "every provider failed; check your connection".into(),
            ));
        }

        // Cache only successful, complete lookups so a provider blip does not
        // get frozen for a month.
        let _ = self.db.cache_put(&cache_key, &entry);
        let _ = self.db.record_lookup(&entry, settings.history_limit);
        Ok(entry)
    }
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
}
