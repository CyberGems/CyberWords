//! Online providers for definitions, synonyms and translations.
//!
//! Every provider is free and keyless by design: the app must work the moment
//! it is installed. Each one lives behind a small function that returns a
//! normalised shape, so the UI never learns about upstream JSON quirks and a
//! dead provider can be replaced without touching anything else.
//!
//! Attribution matters here. Wiktionary is CC BY-SA and Datamuse/Google are
//! third-party services the user queries directly; the About panel lists them
//! and the Settings page explains what leaves the machine.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::Duration;

use crate::error::{AppError, ProviderNotice};

const USER_AGENT: &str = concat!(
    "CyberWords/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/CyberGems/CyberWords)"
);

/// One client for the whole process.
///
/// Building a `reqwest::Client` per request throws away its connection pool, so
/// every provider paid a fresh TCP and TLS handshake and a lookup that reached
/// four providers opened four independent connections to two hosts. The client
/// is immutable once built, which is why sharing it is safe.
///
/// The build can fail (a broken TLS backend), and that error has to reach the
/// caller instead of being frozen, so the failure is stored and returned again
/// rather than only the `Ok` case.
static CLIENT: OnceLock<std::result::Result<reqwest::Client, String>> = OnceLock::new();

pub(crate) fn client() -> Result<reqwest::Client, AppError> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(USER_AGENT)
                .timeout(Duration::from_secs(12))
                // A stalled body must leave the timeout budget too, not park a
                // worker until the server closes the connection.
                .read_timeout(Duration::from_secs(12))
                // A lookup asks a handful of hosts; keeping a few idle
                // connections per host removes the handshake from the next one.
                .pool_idle_timeout(Duration::from_secs(90))
                .build()
                .map_err(|error| error.to_string())
        })
        .clone()
        .map_err(AppError::Network)
}

/// Largest JSON body accepted from a provider. Responses are small by design;
/// a hostile or broken endpoint must not be able to exhaust memory.
const MAX_JSON_BYTES: usize = 2 * 1024 * 1024;

/// Read a response body chunk by chunk and refuse to buffer past `limit`.
pub(crate) async fn read_limited(
    mut response: reqwest::Response,
    limit: usize,
    provider: &str,
) -> Result<Vec<u8>, AppError> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| AppError::Network(error.to_string()))?
    {
        if bytes.len().saturating_add(chunk.len()) > limit {
            return Err(AppError::Provider(format!(
                "{provider}: response exceeds {limit} bytes"
            )));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn json_limited<T: DeserializeOwned>(
    response: reqwest::Response,
    provider: &str,
) -> Result<T, AppError> {
    let bytes = read_limited(response, MAX_JSON_BYTES, provider).await?;
    serde_json::from_slice(&bytes)
        .map_err(|error| AppError::Provider(format!("{provider}: {error}")))
}

/// One sense of a word under a part of speech.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Sense {
    /// "noun", "verb", "adjective"...
    pub part_of_speech: String,
    /// The candidate translations or synonyms for this sense.
    pub terms: Vec<String>,
    /// Reverse translations, i.e. what each term means back in the source.
    #[serde(default)]
    pub reverse: Vec<String>,
    /// Definition text when the provider supplies one.
    #[serde(default)]
    pub definition: String,
    /// Example sentence when available.
    #[serde(default)]
    pub example: String,
}

/// Everything the popup needs about one word.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct WordEntry {
    pub query: String,
    /// Detected or requested source language.
    pub source_lang: String,
    pub target_lang: String,
    /// Main translation of the word itself.
    pub translation: String,
    /// Phonetic transcription when a provider has one.
    #[serde(default)]
    pub phonetic: String,
    /// Senses grouped by part of speech.
    #[serde(default)]
    pub senses: Vec<Sense>,
    /// Plain synonyms.
    #[serde(default)]
    pub synonyms: Vec<String>,
    /// Plain antonyms.
    #[serde(default)]
    pub antonyms: Vec<String>,
    /// Which providers answered, for the attribution line.
    #[serde(default)]
    pub sources: Vec<String>,
    /// Non-fatal problems worth surfacing (a provider down, rate limited).
    ///
    /// Structured as provider + kind so the card can translate the sentence;
    /// no English error message is stored here.
    #[serde(default)]
    pub notices: Vec<ProviderNotice>,
    /// The translation was asked for and is missing.
    ///
    /// A flag, not a sentence: the card explains it in the interface language.
    /// A same-language lookup never asks, so this stays false there.
    #[serde(default)]
    pub translation_missing: bool,
}

// ---------------------------------------------------------------------------
// Google translate (gtx client)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct GtxResponse {
    #[serde(default)]
    sentences: Vec<GtxSentence>,
    #[serde(default)]
    src: String,
    #[serde(default)]
    dict: Vec<GtxDict>,
}

#[derive(Debug, Deserialize)]
struct GtxSentence {
    #[serde(default)]
    trans: String,
}

#[derive(Debug, Deserialize)]
struct GtxDict {
    #[serde(default)]
    pos: String,
    #[serde(default)]
    terms: Vec<String>,
    #[serde(default)]
    entry: Vec<GtxEntry>,
}

#[derive(Debug, Deserialize)]
struct GtxEntry {
    #[serde(default)]
    reverse_translation: Vec<String>,
}

/// Build the gtx URL, kept separate from the request so the query it produces
/// can be asserted without a network call.
fn google_url(text: &str, source: &str, target: &str) -> String {
    format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl={}&tl={}&dt=t&dt=bd&dj=1&q={}",
        urlencoding(source),
        urlencoding(target),
        urlencoding(text)
    )
}

/// Assemble the translated segments the way they arrive.
///
/// Google answers with one segment per sentence, and each segment already
/// carries the whitespace that follows it: a trailing space for a target that
/// uses them ("Hola Mundo. ") and none for one that does not (Japanese,
/// Chinese). Both were verified against the endpoint. Concatenating keeps both
/// right; joining with a space doubled the gap between Spanish sentences and
/// inserted spaces Japanese never writes. A segment without `trans` (a
/// transliteration block) contributes nothing.
fn assemble_segments(segments: &[GtxSentence]) -> String {
    segments
        .iter()
        .map(|segment| segment.trans.as_str())
        .collect::<String>()
        .trim()
        .to_string()
}

/// `client=gtx` is the endpoint Google's own web client uses. It is not a
/// documented public API, so it is labelled as unofficial in Settings and can
/// be disabled. `dt=bd` asks for the dictionary block, which is what makes a
/// single word return parts of speech instead of one flat string.
///
/// `source` accepts `auto`: the endpoint then detects the language itself and
/// reports it in `src`, which is what the caller should trust over a local
/// guess. Words, phrases and sentences all take this route.
pub async fn google_translate(
    text: &str,
    source: &str,
    target: &str,
) -> Result<WordEntry, AppError> {
    let url = google_url(text, source, target);
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "google_translate: HTTP {}",
            response.status().as_u16()
        )));
    }

    let payload: GtxResponse = json_limited(response, "google_translate").await?;

    let mut entry = WordEntry {
        query: text.to_string(),
        source_lang: if payload.src.is_empty() {
            source.to_string()
        } else {
            payload.src.clone()
        },
        target_lang: target.to_string(),
        ..Default::default()
    };
    entry.sources.push("Google Translate".into());
    entry.translation = assemble_segments(&payload.sentences);

    // The dict block is absent for words Google has no dictionary card for
    // (verified: "serendipity" returns only sentences, "brief" returns dict).
    // That is normal, not an error.
    for group in payload.dict {
        let reverse = group
            .entry
            .iter()
            .flat_map(|e| e.reverse_translation.clone())
            .collect::<Vec<_>>();
        if group.terms.is_empty() {
            continue;
        }
        entry.senses.push(Sense {
            part_of_speech: group.pos,
            terms: group.terms,
            reverse,
            ..Default::default()
        });
    }

    if entry.translation.is_empty() && entry.senses.is_empty() {
        return Err(AppError::Provider("google_translate: empty result".into()));
    }
    Ok(entry)
}

// ---------------------------------------------------------------------------
// Datamuse (synonyms / antonyms)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct DatamuseWord {
    word: String,
}

async fn datamuse(relation: &str, word: &str, limit: u8) -> Result<Vec<String>, AppError> {
    let url = format!(
        "https://api.datamuse.com/words?{}={}&max={}",
        relation,
        urlencoding(word),
        limit
    );
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;
    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "datamuse: HTTP {}",
            response.status().as_u16()
        )));
    }
    let words: Vec<DatamuseWord> = json_limited(response, "datamuse").await?;
    Ok(words.into_iter().map(|w| w.word).collect())
}

pub async fn datamuse_synonyms(word: &str) -> Result<Vec<String>, AppError> {
    datamuse("rel_syn", word, 12).await
}

pub async fn datamuse_antonyms(word: &str) -> Result<Vec<String>, AppError> {
    datamuse("rel_ant", word, 8).await
}

// ---------------------------------------------------------------------------
// Free Dictionary API (definitions in English)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct FdEntry {
    #[serde(default)]
    word: String,
    #[serde(default)]
    phonetic: String,
    #[serde(default)]
    phonetics: Vec<FdPhonetic>,
    #[serde(default)]
    meanings: Vec<FdMeaning>,
}

#[derive(Debug, Deserialize)]
struct FdPhonetic {
    #[serde(default)]
    text: String,
}

#[derive(Debug, Deserialize)]
struct FdMeaning {
    #[serde(default, rename = "part_of_speech")]
    part_of_speech: String,
    #[serde(default)]
    definitions: Vec<FdDefinition>,
    #[serde(default)]
    synonyms: Vec<String>,
    #[serde(default)]
    antonyms: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct FdDefinition {
    #[serde(default)]
    definition: String,
    #[serde(default)]
    example: String,
}

/// definitions: https://dictionaryapi.dev, no key, English only.
pub async fn free_dictionary(word: &str) -> Result<WordEntry, AppError> {
    let url = format!(
        "https://api.dictionaryapi.dev/api/v2/entries/en/{}",
        urlencoding(word)
    );
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;
    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "free_dictionary: HTTP {}",
            response.status().as_u16()
        )));
    }
    let entries: Vec<FdEntry> = json_limited(response, "free_dictionary").await?;

    let mut entry = WordEntry {
        source_lang: "en".into(),
        ..Default::default()
    };
    entry.sources.push("Free Dictionary API".into());

    for item in &entries {
        if entry.query.is_empty() {
            entry.query = item.word.clone();
        }
        if entry.phonetic.is_empty() {
            entry.phonetic = if !item.phonetic.is_empty() {
                item.phonetic.clone()
            } else {
                item.phonetics
                    .iter()
                    .map(|p| p.text.clone())
                    .find(|t| !t.is_empty())
                    .unwrap_or_default()
            };
        }
        for meaning in &item.meanings {
            for definition in &meaning.definitions {
                entry.senses.push(Sense {
                    part_of_speech: meaning.part_of_speech.clone(),
                    terms: Vec::new(),
                    reverse: Vec::new(),
                    definition: definition.definition.clone(),
                    example: definition.example.clone(),
                });
            }
            entry.synonyms.extend(meaning.synonyms.clone());
            entry.antonyms.extend(meaning.antonyms.clone());
        }
    }
    entry.synonyms = dedupe(entry.synonyms);
    entry.antonyms = dedupe(entry.antonyms);
    Ok(entry)
}

// ---------------------------------------------------------------------------
// Wiktionary (definitions for languages without a free dictionary API)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct WikiDefinitionPage {
    #[serde(default)]
    definitions: Vec<WikiDefinition>,
    #[serde(default)]
    language: String,
}

#[derive(Debug, Deserialize)]
struct WikiDefinition {
    #[serde(default)]
    definition: String,
    // Wiktionary mixes two shapes here: objects with an `example` field and
    // bare HTML strings. Both are accepted and flattened to plain text.
    #[serde(default, rename = "parsedExamples", deserialize_with = "wiki_examples")]
    parsed_examples: Vec<String>,
    #[serde(default, deserialize_with = "wiki_examples")]
    examples: Vec<String>,
}

/// Accept `["text"]` and `[{"example": "text"}]` in the same field.
fn wiki_examples<'de, D>(deserializer: D) -> std::result::Result<Vec<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Either {
        Text(String),
        Object { example: String },
    }

    let entries = Vec::<Either>::deserialize(deserializer)?;
    Ok(entries
        .into_iter()
        .map(|entry| match entry {
            Either::Text(text) => text,
            Either::Object { example } => example,
        })
        .collect())
}

/// Wiktionary REST API. Returned strings contain HTML links, so tags are
/// stripped before they reach the UI. Wiktionary content is CC BY-SA.
pub async fn wiktionary(word: &str, lang: &str) -> Result<WordEntry, AppError> {
    let url = format!(
        "https://{}.wiktionary.org/api/rest_v1/page/definition/{}",
        urlencoding(lang),
        urlencoding(word)
    );
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;
    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "wiktionary: HTTP {}",
            response.status().as_u16()
        )));
    }
    let groups: std::collections::HashMap<String, Vec<WikiDefinitionPage>> =
        json_limited(response, "wiktionary").await?;

    let mut entry = WordEntry {
        query: word.to_string(),
        source_lang: lang.to_string(),
        ..Default::default()
    };
    entry.sources.push("Wiktionary".into());

    for pages in groups.values() {
        for page in pages {
            let pos = if page.language.is_empty() {
                String::new()
            } else {
                page.language.clone()
            };
            for definition in &page.definitions {
                let text = strip_html(&definition.definition);
                if text.is_empty() {
                    continue;
                }
                let example = definition
                    .parsed_examples
                    .iter()
                    .chain(definition.examples.iter())
                    .map(|entry| strip_html(entry))
                    .find(|entry| !entry.is_empty())
                    .unwrap_or_default();
                entry.senses.push(Sense {
                    part_of_speech: pos.clone(),
                    definition: text,
                    example,
                    ..Default::default()
                });
            }
        }
    }

    if entry.senses.is_empty() {
        return Err(AppError::Provider("wiktionary: no definitions".into()));
    }
    Ok(entry)
}

// ---------------------------------------------------------------------------
// MyMemory (translation fallback)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct MyMemoryResponse {
    #[serde(default, rename = "responseData")]
    response_data: MyMemoryData,
    #[serde(default, rename = "responseStatus")]
    response_status: serde_json::Value,
}

#[derive(Debug, Default, Deserialize)]
struct MyMemoryData {
    #[serde(default, rename = "translatedText")]
    translated_text: String,
}

/// MyMemory allows 5,000 characters/day anonymously and 50,000 with an email.
/// Fine for words and short phrases, which is exactly the app's scope.
pub async fn mymemory_translate(
    text: &str,
    source: &str,
    target: &str,
    email: &str,
) -> Result<WordEntry, AppError> {
    let pair = format!("{}|{}", source, target);
    let mut url = format!(
        "https://api.mymemory.translated.net/get?q={}&langpair={}",
        urlencoding(text),
        urlencoding(&pair)
    );
    if !email.is_empty() {
        url.push_str(&format!("&de={}", urlencoding(email)));
    }
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;
    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "mymemory: HTTP {}",
            response.status().as_u16()
        )));
    }
    let payload: MyMemoryResponse = json_limited(response, "mymemory").await?;

    // MyMemory reports quota exhaustion inside a 200 response.
    if payload.response_status.as_u64().unwrap_or(200) >= 400 {
        return Err(AppError::Provider(
            "mymemory: quota or language pair rejected".into(),
        ));
    }
    let translation = payload
        .response_data
        .translated_text
        .trim()
        .trim_matches('"')
        .to_string();
    if translation.is_empty() {
        return Err(AppError::Provider("mymemory: empty result".into()));
    }

    Ok(WordEntry {
        query: text.to_string(),
        source_lang: source.to_string(),
        target_lang: target.to_string(),
        translation,
        sources: vec!["MyMemory".into()],
        ..Default::default()
    })
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Percent-encode a query component. `reqwest` can do this through `Url`, but
/// building the string directly keeps provider URLs readable in logs.
pub fn urlencoding(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Remove HTML blocks, tags and entities, then collapse whitespace.
///
/// Wiktionary definitions embed links such as `<a href="/wiki/word">word</a>`
/// and, for some pages, an inline `<style>` block with the parser's CSS rules.
/// Comments and script blocks are dropped with their content too, tags are
/// stripped, and entities are decoded after tags so an escaped `&lt;` stays as
/// text instead of opening a tag.
pub fn strip_html(input: &str) -> String {
    let without_blocks = remove_html_blocks(input);
    let without_tags = remove_html_tags(&without_blocks);
    let decoded = decode_html_entities(&without_tags);
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Drop comments and the whole content of `<style>` and `<script>` elements.
fn remove_html_blocks(input: &str) -> String {
    const BLOCKS: [&str; 2] = ["style", "script"];
    let lower = input.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;

    while cursor < input.len() {
        let rest = &lower[cursor..];
        let Some(offset) = rest.find('<') else {
            out.push_str(&input[cursor..]);
            break;
        };
        let start = cursor + offset;

        if lower[start..].starts_with("<!--") {
            out.push_str(&input[cursor..start]);
            cursor = match lower[start + 4..].find("-->") {
                Some(end) => start + 4 + end + 3,
                None => input.len(),
            };
            continue;
        }

        let mut skipped_block = false;
        for tag in BLOCKS {
            let open = format!("<{tag}");
            if !lower[start..].starts_with(&open) {
                continue;
            }
            let after = start + open.len();
            let delimiter = input
                .as_bytes()
                .get(after)
                .is_some_and(|byte| byte.is_ascii_whitespace() || *byte == b'>' || *byte == b'/');
            if !delimiter {
                continue;
            }
            let Some(open_end) = lower[after..].find('>') else {
                continue;
            };
            let body_start = after + open_end + 1;
            let close = format!("</{tag}");
            let Some(close_rel) = lower[body_start..].find(&close) else {
                out.push_str(&input[cursor..start]);
                cursor = input.len();
                skipped_block = true;
                break;
            };
            let close_start = body_start + close_rel;
            out.push_str(&input[cursor..start]);
            cursor = match lower[close_start..].find('>') {
                Some(close_end) => close_start + close_end + 1,
                None => input.len(),
            };
            skipped_block = true;
            break;
        }
        if skipped_block {
            continue;
        }

        out.push_str(&input[cursor..start + 1]);
        cursor = start + 1;
    }

    out
}

/// Strip angle-bracket tags from already block-cleared HTML.
fn remove_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut inside_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => inside_tag = true,
            '>' => inside_tag = false,
            _ if !inside_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

/// Decode numeric and the common named HTML entities in one pass.
fn decode_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(index) = rest.find('&') {
        out.push_str(&rest[..index]);
        let candidate = &rest[index..];
        if let Some(end) = candidate.find(';').filter(|&end| end <= 12) {
            if let Some(text) = decode_entity(&candidate[1..end]) {
                out.push_str(&text);
                rest = &candidate[end + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &candidate[1..];
    }
    out.push_str(rest);
    out
}

fn decode_entity(name: &str) -> Option<String> {
    if let Some(number) = name.strip_prefix('#') {
        let code = if let Some(hex) = number
            .strip_prefix('x')
            .or_else(|| number.strip_prefix('X'))
        {
            u32::from_str_radix(hex, 16).ok()?
        } else {
            number.parse::<u32>().ok()?
        };
        return char::from_u32(code).map(|ch| ch.to_string());
    }
    let text = match name.to_ascii_lowercase().as_str() {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        "nbsp" => " ",
        "ndash" => "–",
        "mdash" => "—",
        "hellip" => "…",
        "lsquo" => "‘",
        "rsquo" => "’",
        "ldquo" => "“",
        "rdquo" => "”",
        _ => return None,
    };
    Some(text.to_string())
}

fn dedupe(items: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    items
        .into_iter()
        .filter(|item| !item.trim().is_empty() && seen.insert(item.to_lowercase()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_html_removes_tags_and_collapses_space() {
        let raw = r#"<span class="label">The</span> smallest   <a href="/wiki/unit">unit</a>"#;
        assert_eq!(strip_html(raw), "The smallest unit");
    }

    #[test]
    fn strip_html_drops_style_script_and_comment_blocks() {
        let raw = concat!(
            r#"<style media="all">.mw-parser-output .definition { color: red; }</style>"#,
            r#"<p>A unit<!-- hidden note --> of measure</p>"#,
            r#"<SCRIPT>alert("no")</SCRIPT>"#,
        );
        assert_eq!(strip_html(raw), "A unit of measure");
    }

    #[test]
    fn strip_html_decodes_entities_after_stripping_tags() {
        let raw = r#"<span class="definition">A &quot;small&quot; unit &amp; its &#39;friends&#39; &lt;tag&gt; &ndash; &nbsp;done</span>"#;
        assert_eq!(
            strip_html(raw),
            "A \"small\" unit & its 'friends' <tag> – done"
        );
        assert_eq!(strip_html("caf&#xE9; &amp;lt;"), "café &lt;");
    }

    #[test]
    fn urlencoding_escapes_reserved_characters() {
        assert_eq!(urlencoding("hello world"), "hello%20world");
        assert_eq!(urlencoding("a&b=c"), "a%26b%3Dc");
        assert_eq!(urlencoding("niño"), "ni%C3%B1o");
    }

    #[test]
    fn dedupe_is_case_insensitive_and_drops_blanks() {
        let result = dedupe(vec!["Happy".into(), "happy".into(), "".into(), "sad".into()]);
        assert_eq!(result, vec!["Happy".to_string(), "sad".to_string()]);
    }

    /// `sl=auto` is the whole point of letting Google detect: without it the
    /// endpoint is told a language and never corrects a wrong guess.
    #[test]
    fn the_gtranslate_url_forwards_auto_detection() {
        let url = google_url("café", "auto", "es");
        assert!(url.contains("sl=auto&"), "auto detection is not forwarded: {url}");
        assert!(url.contains("tl=es&"), "the target language is missing: {url}");
        assert!(url.contains("q=caf%C3%A9"), "the query is not encoded: {url}");
    }

    /// An explicit source still wins; the user may know better than the
    /// detector, which is why the setting exists.
    #[test]
    fn the_gtranslate_url_keeps_an_explicit_source() {
        let url = google_url("brief", "en", "es");
        assert!(url.contains("sl=en&"), "an explicit source was replaced: {url}");
    }

    /// Each segment carries its own trailing whitespace, so the segments are
    /// concatenated. A space between them doubled the gap in Spanish and
    /// wrote one Japanese never uses.
    #[test]
    fn sentence_segments_keep_their_own_spacing() {
        let latin = vec![
            GtxSentence { trans: "Hola Mundo. ".into() },
            GtxSentence { trans: "¿Cómo estás? ".into() },
            GtxSentence { trans: "Estoy bien.".into() },
        ];
        assert_eq!(assemble_segments(&latin), "Hola Mundo. ¿Cómo estás? Estoy bien.");

        let japanese = vec![
            GtxSentence { trans: "今日はいい天気ですね。".into() },
            GtxSentence { trans: "散歩に行きましょう。".into() },
        ];
        assert_eq!(assemble_segments(&japanese), "今日はいい天気ですね。散歩に行きましょう。");

        let with_transliteration = vec![
            GtxSentence { trans: String::new() },
            GtxSentence { trans: " breve".into() },
        ];
        assert_eq!(assemble_segments(&with_transliteration), "breve");
    }

    #[test]
    fn a_working_client_is_reusable() {
        // Two calls must return a usable client, not a poisoned shared slot.
        assert!(client().is_ok());
        assert!(client().is_ok());
    }
}
