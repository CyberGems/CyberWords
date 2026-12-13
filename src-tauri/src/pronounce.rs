//! Pronunciation: online audio first, system voice as fallback.
//!
//! Two routes, chosen for what each one is actually good at:
//!
//! 1. **Google Translate TTS** returns a real MP3 for a word. It is the same
//!    `translate_tts` endpoint the web translator uses, it is keyless, and it
//!    covers every language the app translates. Quality is clearly better than
//!    the built-in Windows voices and it matches the accent of the target
//!    language, which is the whole point of a pronunciation for a learner.
//! 2. **Windows Runtime synthesizer** through the `tts` crate when the network
//!    is down or the endpoint refuses. It speaks whatever voices are installed,
//!    so it works offline but sounds like SAPI.
//!
//! WebView2's own `speechSynthesis` is deliberately not used: on Windows it
//! speaks an utterance twice as soon as a voice is assigned, which is exactly
//! the bug CyberClock already documents and works around.

use std::io::Cursor;
use std::sync::mpsc::{self, Sender};
use std::sync::OnceLock;
use std::time::Duration;

use crate::error::{AppError, Result};

/// Which route produced the audio, so the UI can be honest about quality.
#[derive(Debug, Clone, Copy, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PronounceSource {
    /// Downloaded MP3, natural voice.
    Online,
    /// Local system voice.
    System,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct Pronunciation {
    pub source: PronounceSource,
    pub language: String,
}

/// Fetch the MP3 for `text` in `language`.
///
/// `client=tw-ob` is the identifier the web translator uses. It is not a
/// documented API, so a failure here is expected sometimes and is handled by
/// falling back to the system voice rather than surfacing an error.
pub async fn fetch_audio(text: &str, language: &str) -> Result<Vec<u8>> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::Invalid("nothing to pronounce".into()));
    }
    let url = format!(
        "https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl={}&q={}",
        crate::providers::urlencoding(language),
        crate::providers::urlencoding(text)
    );
    let response = reqwest::Client::builder()
        .user_agent(concat!(
            "CyberWords/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/CyberGems/CyberWords)"
        ))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| AppError::Network(e.to_string()))?
        .get(&url)
        .send()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(AppError::Provider(format!(
            "pronunciation: HTTP {}",
            response.status().as_u16()
        )));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = response
        .bytes()
        .await
        .map_err(|e| AppError::Network(e.to_string()))?
        .to_vec();

    // A rejection still comes back as 200 with an HTML error page, so the
    // audio signature is the real check, not the status code.
    if !looks_like_audio(&bytes) {
        return Err(AppError::Provider(format!(
            "pronunciation: not audio (content-type {content_type}, {} bytes)",
            bytes.len()
        )));
    }
    Ok(bytes)
}

/// MPEG frame sync (0xFF 0xEx/0xFx) or an ID3 tag.
fn looks_like_audio(bytes: &[u8]) -> bool {
    bytes.len() > 512
        && (bytes.starts_with(b"ID3")
            || (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0))
}

// ---------------------------------------------------------------------------
// Local playback
// ---------------------------------------------------------------------------

/// Play an MP3 to the default output device and return once it finishes.
///
/// Playback runs on its own thread so the command does not block the async
/// runtime. A newer request supersedes a clip already playing: pressing the
/// speaker twice used to start a second clip over the first, because each call
/// opened its own output device and never touched the previous one.
#[cfg(target_os = "windows")]
pub fn play_mp3(bytes: Vec<u8>) -> Result<()> {
    use rodio::stream::DeviceSinkBuilder;
    use std::sync::atomic::{AtomicU64, Ordering};

    // The newest request owns the output. A clip that started earlier checks
    // this token and stops as soon as it sees a newer one, so the two never
    // overlap. A counter rather than a bool because it also orders them.
    static PLAYBACK: AtomicU64 = AtomicU64::new(0);
    let token = PLAYBACK.fetch_add(1, Ordering::SeqCst) + 1;
    let is_current = || PLAYBACK.load(Ordering::SeqCst) == token;

    // Keep the sink alive for the whole playback: dropping it closes the
    // output device and cuts the sound mid-word.
    let sink = DeviceSinkBuilder::open_default_sink()
        .map_err(|e| AppError::Storage(format!("audio device: {e}")))?;
    let player = rodio::play(sink.mixer(), Cursor::new(bytes))
        .map_err(|e| AppError::Storage(format!("mp3 playback: {e}")))?;

    // Poll instead of sleeping the whole clip, so a newer request is noticed
    // quickly and the superseded one does not speak over it.
    while !player.empty() {
        if !is_current() {
            player.stop();
            break;
        }
        std::thread::sleep(Duration::from_millis(60));
    }
    drop(sink);
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn play_mp3(_bytes: Vec<u8>) -> Result<()> {
    Err(AppError::Invalid("audio playback is Windows only".into()))
}

// ---------------------------------------------------------------------------
// System voice (offline fallback)
// ---------------------------------------------------------------------------

struct SpeechJob {
    text: String,
    language: String,
}

fn sender() -> Option<&'static Sender<SpeechJob>> {
    static TX: OnceLock<Option<Sender<SpeechJob>>> = OnceLock::new();
    TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel();
        match std::thread::Builder::new()
            .name("cyberwords-speech".into())
            .spawn(move || worker(rx))
        {
            Ok(_) => Some(tx),
            Err(error) => {
                log::warn!("speech thread did not start: {error}");
                None
            }
        }
    })
    .as_ref()
}

#[cfg(target_os = "windows")]
fn worker(rx: mpsc::Receiver<SpeechJob>) {
    use tts::Tts;

    // The engine is expensive to build and cannot cross threads safely, so it
    // lives here and every request arrives over the channel.
    let mut engine = match Tts::default() {
        Ok(engine) => engine,
        Err(error) => {
            log::warn!("system speech unavailable: {error}");
            return;
        }
    };
    while let Ok(job) = rx.recv() {
        if let Err(error) = say(&mut engine, &job) {
            log::warn!("system speech failed: {error}");
        }
    }
}

#[cfg(target_os = "windows")]
fn say(engine: &mut tts::Tts, job: &SpeechJob) -> std::result::Result<(), tts::Error> {
    // Prefer a voice in the requested language; keep the default otherwise.
    if let Ok(voices) = engine.voices() {
        let wanted = job.language.to_lowercase();
        if let Some(voice) = voices
            .iter()
            .find(|voice| voice.language().to_lowercase().starts_with(&wanted))
        {
            let _ = engine.set_voice(voice);
        }
    }
    let _ = engine.stop();
    // speak() resolves to an utterance id once the queue accepts the job.
    engine.speak(&job.text, true).map(|_| ())
}

#[cfg(not(target_os = "windows"))]
fn worker(_rx: mpsc::Receiver<SpeechJob>) {}

/// Speak through the installed system voices. Returns once the queue accepts
/// the job, not once the sound finishes.
pub fn speak_system(text: &str, language: &str) -> Result<()> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::Invalid("nothing to pronounce".into()));
    }
    let Some(tx) = sender() else {
        return Err(AppError::Provider("system speech is unavailable".into()));
    };
    tx.send(SpeechJob {
        text: text.to_string(),
        language: language.to_string(),
    })
    .map_err(|e| AppError::Provider(format!("system speech: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_mpeg_and_id3() {
        let mut mpeg = vec![0xFF, 0xF3, 0x84];
        mpeg.extend(std::iter::repeat_n(0, 600));
        assert!(looks_like_audio(&mpeg));

        let mut id3 = b"ID3".to_vec();
        id3.extend(std::iter::repeat_n(0, 600));
        assert!(looks_like_audio(&id3));
    }

    #[test]
    fn rejects_html_and_short_payloads() {
        let html = b"<html><body>error</body></html>".repeat(20);
        assert!(!looks_like_audio(&html));
        assert!(!looks_like_audio(&[0xFF, 0xF3, 0x84]));
        assert!(!looks_like_audio(&[]));
    }
}
