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
