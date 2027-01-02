//! Integration checks against the live providers.
//!
//! These hit the network, so they are `#[ignore]`d by default: `cargo test`
//! stays fast and offline. Run them with `cargo test -- --ignored` when you
//! need to know whether a free provider still answers in the shape the
//! parsers expect. They are the early warning for an upstream change.

use CyberWords::providers;

#[tokio::test]
#[ignore = "hits translate.googleapis.com"]
async fn google_translate_returns_a_translation() {
    let entry = providers::google_translate("brief", "en", "es")
        .await
        .expect("google translate should answer");
    assert!(!entry.translation.is_empty(), "translation must not be empty");
    assert_eq!(entry.source_lang, "en");
    assert!(entry.sources.iter().any(|s| s.contains("Google")));
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com"]
async fn google_translate_dictionary_block_is_optional() {
    // "brief" has a dictionary card; the card must parse into senses.
    let with_card = providers::google_translate("brief", "en", "es")
        .await
        .expect("brief should resolve");
    assert!(
        !with_card.senses.is_empty(),
        "brief should return the dictionary block"
    );
    assert!(
        with_card.senses.iter().any(|s| !s.part_of_speech.is_empty()),
        "senses should carry a part of speech"
    );

    // A word without a card must still succeed with only a translation.
    let without_card = providers::google_translate("serendipity", "en", "es")
        .await
        .expect("serendipity should still translate");
    assert!(
        !without_card.translation.is_empty(),
        "translation-only results are valid"
    );
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com"]
async fn google_translate_translates_a_sentence() {
    // The same endpoint answers whole sentences, which is what a phrase card
    // relies on. `auto` must come back as the detected language.
    let sentence = "The quick brown fox jumps over the lazy dog.";
    let entry = providers::google_translate(sentence, "auto", "es")
        .await
        .expect("google translate should translate a sentence");
    assert_eq!(entry.query, sentence);
    assert!(
        !entry.translation.trim().is_empty(),
        "the sentence translation must not be empty"
    );
    assert_eq!(entry.source_lang, "en");
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com"]
async fn google_translate_keeps_the_spacing_between_sentences() {
    // A Spanish answer arrives as one segment per sentence, each with its own
    // trailing space, so joining them must not grow a double gap.
    let spanish = providers::google_translate("Hello world. How are you? I am fine.", "en", "es")
        .await
        .expect("google translate should translate a paragraph");
    assert!(
        !spanish.translation.contains("  "),
        "sentences were joined with an extra space: {}",
        spanish.translation
    );

    // A Japanese answer carries no space after its sentence marks, and the
    // join must not write one.
    let japanese = providers::google_translate(
        "The weather is nice today. Let's go for a walk.",
        "en",
        "ja",
    )
    .await
    .expect("google translate should translate into Japanese");
    assert!(
        !japanese.translation.contains("。 "),
        "a space was written after a Japanese sentence: {}",
        japanese.translation
    );
}

#[tokio::test]
#[ignore = "hits api.datamuse.com"]
async fn datamuse_returns_synonyms_and_antonyms() {
    let synonyms = providers::datamuse_synonyms("happy")
        .await
        .expect("datamuse should answer");
    assert!(!synonyms.is_empty(), "happy should have synonyms");

    let antonyms = providers::datamuse_antonyms("happy")
        .await
        .expect("datamuse should answer");
    assert!(!antonyms.is_empty(), "happy should have antonyms");
}

#[tokio::test]
#[ignore = "hits api.dictionaryapi.dev"]
async fn free_dictionary_returns_definitions() {
    let entry = providers::free_dictionary("brief")
        .await
        .expect("free dictionary should answer");
    assert!(!entry.senses.is_empty(), "brief should have definitions");
    assert!(
        entry.senses.iter().any(|s| !s.definition.is_empty()),
        "at least one sense should carry definition text"
    );
}

#[tokio::test]
#[ignore = "hits api.dictionaryapi.dev"]
async fn free_dictionary_knows_short_phrases_and_answers_404_for_sentences() {
    // A phrasal verb is a real entry, which is why a short phrase still asks
    // the dictionary.
    let entry = providers::free_dictionary("give up")
        .await
        .expect("give up is a dictionary entry");
    assert!(!entry.senses.is_empty(), "give up should have definitions");

    // A sentence is not an entry, and the 404 it gets is the answer the
    // lookup treats as "nothing here" instead of a provider failure.
    let error = providers::free_dictionary("the quick brown fox")
        .await
        .expect_err("a sentence is not a dictionary entry");
    assert!(
        error.is_not_found(),
        "a sentence must come back as a missing entry, got {error}"
    );
}

#[tokio::test]
#[ignore = "hits en.wiktionary.org"]
async fn wiktionary_strips_html_from_definitions() {
    let entry = providers::wiktionary("word", "en")
        .await
        .expect("wiktionary should answer");
    assert!(!entry.senses.is_empty(), "word should have definitions");
    for sense in &entry.senses {
        assert!(
            !sense.definition.contains('<') && !sense.definition.contains("href="),
            "definition still contains HTML: {}",
            sense.definition
        );
        assert!(
            !sense.definition.contains("mw-parser-output")
                && !sense.definition.contains("&quot;")
                && !sense.definition.contains("&#39;"),
            "definition still contains CSS or raw entities: {}",
            sense.definition
        );
    }
}

#[tokio::test]
#[ignore = "hits api.mymemory.translated.net"]
async fn mymemory_translates() {
    let entry = providers::mymemory_translate("hello", "en", "es", "")
        .await
        .expect("mymemory should answer");
    assert!(!entry.translation.is_empty());
}

#[tokio::test]
#[ignore = "hits api.mymemory.translated.net"]
async fn mymemory_translates_a_sentence() {
    // MyMemory is the fallback when Google is down or throttled, so a phrase
    // card must be able to show its answer.
    let sentence = "No dejes para mañana lo que puedas hacer hoy.";
    let entry = providers::mymemory_translate(sentence, "es", "en", "")
        .await
        .expect("mymemory should translate a sentence");
    assert!(!entry.translation.is_empty());
    assert_eq!(entry.query, sentence);
}

#[tokio::test]
#[ignore = "network"]
async fn lookup_service_caches_and_records_history() {
    use std::sync::Arc;
    use CyberWords::database::Database;

    let dir = std::env::temp_dir().join(format!(
        "cyberwords-lookup-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db = Database::open(&dir.join("t.db")).unwrap();
    let settings = db.load_settings().unwrap();
    let service = CyberWords::lookup::LookupService::new(Arc::clone(&db));

    let first = service.lookup("brief", "auto", "es", &settings).await.unwrap();
    assert!(!first.translation.is_empty());

    // Second call must come from cache: the history grows once, not twice.
    let before = db.history(50, "").unwrap().len();
    let second = service.lookup("brief", "auto", "es", &settings).await.unwrap();
    let after = db.history(50, "").unwrap().len();
    assert_eq!(second.translation, first.translation);
    assert_eq!(before, after, "cached lookups must not duplicate history");

    drop(db);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com (tts)"]
async fn pronunciation_returns_real_mp3() {
    let bytes = CyberWords::pronounce::fetch_audio("concatenation", "en")
        .await
        .expect("tts should answer");
    assert!(bytes.len() > 2000, "audio too small: {} bytes", bytes.len());
    assert!(
        bytes.starts_with(b"ID3") || (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0),
        "payload is not an MP3: first bytes {:?}",
        &bytes[..3.min(bytes.len())]
    );
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com (tts)"]
async fn pronunciation_covers_several_languages() {
    for (word, lang) in [("hola", "es"), ("bonjour", "fr"), ("ciao", "it")] {
        let bytes = CyberWords::pronounce::fetch_audio(word, lang)
            .await
            .unwrap_or_else(|e| panic!("{lang} failed: {e}"));
        assert!(bytes.len() > 1000, "{lang}: only {} bytes", bytes.len());
    }
}

#[tokio::test]
#[ignore = "hits translate.googleapis.com (tts)"]
async fn pronunciation_speaks_long_text_in_chunks() {
    // The online endpoint refuses more than 200 characters per request
    // (measured: 199 answer with audio, 201 is an HTTP 400). A longer text must
    // be split and its chunks concatenated, adding audio rather than failing.
    let sentence = "It was a bright cold day in April, and the clocks were striking thirteen. ";
    let long: String = sentence.repeat(10);

    let fits: String = long.chars().take(199).collect();
    let single = CyberWords::pronounce::fetch_audio(&fits, "en")
        .await
        .expect("199 characters should be spoken");
    assert!(single.len() > 1000, "only {} bytes", single.len());

    let long_text: String = long.chars().take(450).collect();
    let chunked = CyberWords::pronounce::fetch_audio(&long_text, "en")
        .await
        .expect("450 characters should be spoken in chunks");
    assert!(
        chunked.len() > single.len(),
        "the long text produced no more audio than 199 characters: {} vs {}",
        chunked.len(),
        single.len()
    );
    assert!(
        chunked.starts_with(b"ID3") || (chunked[0] == 0xFF && (chunked[1] & 0xE0) == 0xE0),
        "the concatenated payload is not an MP3: {:?}",
        &chunked[..3.min(chunked.len())]
    );
    // The chunks are joined into one stream and played by the same decoder,
    // so the concatenation itself has to decode from start to end.
    let decoded = rodio::Decoder::new(std::io::Cursor::new(chunked.clone()))
        .expect("the concatenated chunks should decode as one MP3 stream");
    let samples = decoded.count();
    assert!(
        samples > 50_000,
        "only {samples} samples decoded from the chunked audio"
    );
}
