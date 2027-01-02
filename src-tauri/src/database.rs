//! Local persistence: settings, lookup cache and history.
//!
//! Everything lives in one SQLite file inside the profile directory. The
//! cache is not an optimisation detail: it is what makes a repeated lookup
//! instant, what keeps the app useful when a free provider is down, and what
//! lets the app avoid re-querying a service the user has looked a word up in
//! twice already.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};
use crate::providers::WordEntry;

/// How long a cached entry stays fresh. Free providers change rarely and a
/// day-old translation is still correct; this also caps how stale a fixed
/// typo upstream can stay visible.
const CACHE_TTL_SECONDS: i64 = 60 * 60 * 24 * 30;

/// Bounds accepted for the history limit. The stored value is clamped when a
/// profile loads and when the renderer saves a patch, so a negative or huge
/// number can never reach the SQL `LIMIT` clause.
pub const HISTORY_LIMIT_MIN: i64 = 50;
pub const HISTORY_LIMIT_MAX: i64 = 10_000;

/// Language codes offered by the source and target pickers in
/// `frontend/src/data/languages.ts`. `auto` is valid only as a source.
const SUPPORTED_LANGUAGES: &[&str] = &[
    "en", "es", "fr", "de", "it", "pt", "nl", "ru", "ja", "zh", "ko", "ar", "hi", "tr", "pl", "sv",
    "da", "fi", "el", "he", "uk",
];

const THEMES: &[&str] = &["cyberwords", "gray", "light", "system"];

const ACCENT_TINTS: &[&str] = &[
    "cyan", "blue", "violet", "pink", "rose", "red", "coral", "amber", "green", "silver",
];

const CLICK_MODIFIERS: &[&str] = &["Ctrl", "Alt", "Shift"];
const CLICK_BUTTONS: &[&str] = &["left", "right"];

/// Normalize an interface language against the shipped registry, or reject it.
pub(crate) fn normalize_ui_language(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    crate::languages::LANGUAGES
        .contains(&normalized.as_str())
        .then_some(normalized)
}

/// Normalize a source language, where `auto` is the only non-code value.
pub(crate) fn normalize_source_language(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    (normalized == "auto" || SUPPORTED_LANGUAGES.contains(&normalized.as_str()))
        .then_some(normalized)
}

/// Normalize a translation target against the picker list. `auto` is not a
/// target: the caller has to pick a concrete language.
pub(crate) fn normalize_target_language(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    SUPPORTED_LANGUAGES
        .contains(&normalized.as_str())
        .then_some(normalized)
}

pub(crate) fn normalize_theme(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    THEMES.contains(&normalized.as_str()).then_some(normalized)
}

pub(crate) fn normalize_accent_tint(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    ACCENT_TINTS
        .contains(&normalized.as_str())
        .then_some(normalized)
}

pub(crate) fn normalize_click_modifier(value: &str) -> Option<String> {
    let normalized = value.trim();
    CLICK_MODIFIERS
        .contains(&normalized)
        .then(|| normalized.to_string())
}

pub(crate) fn normalize_click_button(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    CLICK_BUTTONS
        .contains(&normalized.as_str())
        .then_some(normalized)
}

pub(crate) fn clamp_history_limit_value(value: i64) -> i64 {
    value.clamp(HISTORY_LIMIT_MIN, HISTORY_LIMIT_MAX)
}

/// Version of the meaning of a cached entry.
///
/// Bump this whenever the code that fills the cache changes what a stored
/// entry means: a provider is asked differently, a field is derived instead of
/// copied, the detection moves. The version is part of the cache key, so a
/// bump makes every older entry unreachable and it is dropped at startup
/// instead of being served for the rest of its 30-day TTL.
///
/// Without this, a fixed bug kept showing its old result: after lookups started
/// letting the provider detect the language, a word cached under the previous
/// build was still answered from the stale row. Version 3 added the provider
/// mask and replaced the English notice stored in an entry with a flag.
/// Version 4 stops serving entries that stored an incomplete lookup or a
/// provider failure notice from the previous cache policy. Version 5 replaces
/// the string notices with structured provider notices. Version 6 drops entries
/// whose Wiktionary definitions still contained CSS or undecoded entities, and
/// entries whose definition providers were routed by the pre-request guess.
pub const CACHE_SCHEMA_VERSION: i64 = 6;

/// Cache key for one lookup.
///
/// The version prefix keeps entries written by an older build from being
/// confused with the current shape. `providers` is a short mask of the sources
/// that were enabled for this lookup: a cached card carries the attribution of
/// the providers that answered, so turning one off must not keep serving its
/// data and its name from the cache.
pub fn cache_key(source: &str, target: &str, word: &str, providers: u8) -> String {
    format!(
        "v{}:{}:{}:{}:{}",
        CACHE_SCHEMA_VERSION,
        providers,
        source,
        target,
        word.to_lowercase()
    )
}

/// Bit mask of the providers a lookup may ask, in a stable order.
///
/// The bits are part of the cache key, so the order must not change between
/// builds: a reshuffle would silently answer from the wrong entry.
pub fn provider_mask(settings: &Settings) -> u8 {
    let mut mask = 0_u8;
    if settings.use_google_translate {
        mask |= 1;
    }
    if settings.use_mymemory {
        mask |= 2;
    }
    if settings.use_datamuse {
        mask |= 4;
    }
    if settings.use_wiktionary {
        mask |= 8;
    }
    mask
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    /// Language the user reads.
    pub ui_language: String,
    /// Language to translate into.
    pub target_language: String,
    /// Language to translate from. "auto" detects it per query.
    #[serde(default = "default_auto")]
    pub source_language: String,
    /// Theme id: "cyberwords", "gray" or "light".
    pub theme: String,
    /// Accent tint id. Kept as a string so a profile written by a newer or
    /// older build still loads; an unknown id falls back to cyan.
    #[serde(default = "default_accent_tint")]
    pub accent_tint: String,
    /// Global shortcut that captures the word under the cursor.
    pub lookup_shortcut: String,
    /// Global shortcut that opens the search bar.
    pub search_shortcut: String,
    /// Whether Shift+Click capture is enabled. Off by default because
    /// Shift+Click already extends selections in most editors.
    pub shift_click_enabled: bool,
    /// Which modifier enables click capture. Empty when disabled.
    pub shift_click_modifier: String,
    /// Which mouse button triggers capture: "left" or "right".
    #[serde(default = "default_left")]
    pub shift_click_button: String,
    /// Read a selection through Ctrl+C and the clipboard when UI Automation
    /// and edit controls cannot expose it. Off by default: the route replaces
    /// the clipboard for a moment and sends Ctrl+C to the focused app.
    #[serde(default)]
    pub clipboard_selection_enabled: bool,
    /// Use the unofficial Google endpoint for translation cards.
    pub use_google_translate: bool,
    /// Use MyMemory as a translation fallback.
    pub use_mymemory: bool,
    /// Use Datamuse for synonyms and antonyms.
    pub use_datamuse: bool,
    /// Use Wiktionary for definitions outside English.
    pub use_wiktionary: bool,
    /// Optional email that raises the MyMemory daily quota.
    pub mymemory_email: String,
    /// Keep the popup open until dismissed.
    pub pin_by_default: bool,
    /// Copy the selected term when clicking it.
    pub copy_on_click: bool,
    /// How many history rows to keep.
    pub history_limit: i64,
    /// Look for a new release in the background on startup.
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    /// Version the user asked to stop hearing about. Empty when none.
    #[serde(default)]
    pub skipped_update_version: String,
    /// Whether the user asked not to repeat the tray pinning reminder.
    #[serde(default)]
    pub has_seen_tray_pin_tip: bool,
    /// Whether the first-run welcome guide has been completed.
    #[serde(default)]
    pub onboarding_done: bool,
    /// Hide the panel when it loses focus, the same behaviour CyberPaste ships.
    /// On by default; a pinned panel stays open regardless.
    #[serde(default = "default_true")]
    pub hide_on_blur: bool,
    /// Show the CyberGems suite recommendations in the tray menu. On by
    /// default; turning it off hides the suite row and its submenu.
    #[serde(default = "default_true")]
    pub show_suite_recommendations: bool,
    /// The pin as the user last left it. `None` means they never chose one, and
    /// `pin_by_default` decides how the first panel starts; `Some(false)` is a
    /// deliberate unpin and must not be overridden by that default. A plain
    /// bool could not tell those two cases apart.
    #[serde(default)]
    pub pinned: Option<bool>,
}

impl Default for Settings {
    fn default() -> Self {
        let ui_language = detect_system_language();
        Self {
            // Every shipped interface language is also a translation target, so
            // a German or Brazilian system starts translating into its own
            // language instead of falling back to English.
            target_language: ui_language.clone(),
            ui_language,
            source_language: "auto".into(),
            theme: "cyberwords".into(),
            accent_tint: default_accent_tint(),
            lookup_shortcut: "Alt+Shift+D".into(),
            search_shortcut: "Alt+Shift+F".into(),
            shift_click_enabled: false,
            shift_click_modifier: "Alt".into(),
            shift_click_button: "left".into(),
            clipboard_selection_enabled: false,
            use_google_translate: true,
            use_mymemory: true,
            use_datamuse: true,
            use_wiktionary: true,
            mymemory_email: String::new(),
            pin_by_default: false,
            copy_on_click: true,
            history_limit: 500,
            auto_check_updates: true,
            skipped_update_version: String::new(),
            has_seen_tray_pin_tip: false,
            onboarding_done: false,
            hide_on_blur: true,
            show_suite_recommendations: true,
            pinned: None,
        }
    }
}

impl Settings {
    /// Repair every field whose value is outside the supported domain.
    ///
    /// A profile can be written by an older build, edited by hand or patched by
    /// a renderer bug. Applying the invariants here keeps an unknown language,
    /// theme, tint, click mode, empty shortcut or out-of-range history limit
    /// from propagating into queries or UI state.
    pub fn sanitize(&mut self) {
        self.ui_language = normalize_ui_language(&self.ui_language)
            .unwrap_or_else(|| crate::languages::DEFAULT_LANGUAGE.to_string());
        self.source_language =
            normalize_source_language(&self.source_language).unwrap_or_else(|| "auto".into());
        self.target_language = normalize_target_language(&self.target_language)
            .unwrap_or_else(|| self.ui_language.clone());
        self.theme = normalize_theme(&self.theme).unwrap_or_else(|| "cyberwords".into());
        self.accent_tint =
            normalize_accent_tint(&self.accent_tint).unwrap_or_else(default_accent_tint);
        self.shift_click_modifier =
            normalize_click_modifier(&self.shift_click_modifier).unwrap_or_else(|| "Alt".into());
        self.shift_click_button =
            normalize_click_button(&self.shift_click_button).unwrap_or_else(default_left);
        self.history_limit = clamp_history_limit_value(self.history_limit);

        let lookup = self.lookup_shortcut.trim();
        self.lookup_shortcut = if lookup.is_empty() {
            "Alt+Shift+D".into()
        } else {
            lookup.to_string()
        };
        let search = self.search_shortcut.trim();
        self.search_shortcut = if search.is_empty() {
            "Alt+Shift+F".into()
        } else {
            search.to_string()
        };
    }
}

fn default_true() -> bool {
    true
}

fn default_auto() -> String {
    "auto".into()
}

fn default_left() -> String {
    "left".into()
}

fn default_accent_tint() -> String {
    "cyan".into()
}

/// Shipped interface language for the system locale, or the default language.
///
/// The codes come from `languages.rs`, generated from the frontend registry, so
/// adding a language does not require a new branch here. A system in German or
/// Brazilian Portuguese now starts in that language instead of English.
fn detect_system_language() -> String {
    crate::languages::resolve_locale(&sys_locale()).to_string()
}

fn sys_locale() -> String {
    // A Windows GUI process rarely inherits LANG/LC_ALL, so the Win32 user
    // locale is the only source that reflects the real system language; the
    // environment variables remain as the fallback for other platforms.
    #[cfg(target_os = "windows")]
    if let Some(locale) = windows_locale() {
        return locale;
    }
    std::env::var("LANG")
        .or_else(|_| std::env::var("LC_ALL"))
        .unwrap_or_else(|_| "en".into())
}

/// BCP 47 name of the Windows user locale, e.g. "de-DE".
#[cfg(target_os = "windows")]
fn windows_locale() -> Option<String> {
    use windows::Win32::Globalization::GetUserDefaultLocaleName;

    // LOCALE_NAME_MAX_LENGTH; the call returns the length including the null.
    let mut buffer = [0u16; 85];
    let length = unsafe { GetUserDefaultLocaleName(&mut buffer) };
    if length <= 0 {
        return None;
    }
    Some(String::from_utf16_lossy(&buffer[..length as usize - 1]))
}

/// One row of lookup history.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryRow {
    pub id: i64,
    pub word: String,
    pub source_lang: String,
    pub target_lang: String,
    pub translation: String,
    /// Unix seconds.
    pub looked_up_at: i64,
    /// Whether the user saved this word.
    pub saved: bool,
}

pub struct Database {
    connection: Mutex<Connection>,
    path: PathBuf,
}

impl Database {
    pub fn open(path: &Path) -> Result<Arc<Self>> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let connection = Connection::open(path)?;
        // A second process or a slow writer must wait briefly instead of
        // failing the first query with SQLITE_BUSY.
        connection.busy_timeout(std::time::Duration::from_secs(5))?;
        // WAL keeps reads fast while a lookup writes history.
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.pragma_update(None, "synchronous", "NORMAL")?;
        connection.pragma_update(None, "foreign_keys", "ON")?;

        let db = Arc::new(Self {
            connection: Mutex::new(connection),
            path: path.to_path_buf(),
        });
        db.migrate()?;
        Ok(db)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn migrate(&self) -> Result<()> {
        let mut connection = self.connection.lock();
        // Schema, deduplication, index creation and cache pruning are one
        // atomic migration: a crash halfway cannot leave a partially migrated
        // profile.
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS cache (
                cache_key   TEXT PRIMARY KEY,
                payload     TEXT NOT NULL,
                created_at  INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS history (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                word         TEXT NOT NULL,
                source_lang  TEXT NOT NULL,
                target_lang  TEXT NOT NULL,
                translation  TEXT NOT NULL,
                looked_up_at INTEGER NOT NULL,
                saved        INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_history_time ON history (looked_up_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_word ON history (word);

            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            "#,
        )?;

        // One row per word and language pair, so a repeated lookup moves the
        // existing row back to the top instead of appending a duplicate. This
        // is what keeps `looked_up_at` meaningful: a cached answer used to skip
        // the history write entirely, freezing the order at the first query.
        //
        // The index is the version marker. A profile that predates it can hold
        // duplicates, which would make its creation fail, so they are collapsed
        // once and only once: the survivor is the saved row when there is one
        // (saving a word is a deliberate act) and otherwise the most recent.
        let has_unique: bool = transaction
            .query_row(
                "SELECT 1 FROM sqlite_master
                 WHERE type = 'index' AND name = 'idx_history_unique'",
                [],
                |_| Ok(true),
            )
            .optional()?
            .unwrap_or(false);

        if !has_unique {
            transaction.execute(
                "DELETE FROM history WHERE id IN (
                    SELECT id FROM (
                        SELECT id, ROW_NUMBER() OVER (
                            PARTITION BY word, source_lang, target_lang
                            ORDER BY saved DESC, looked_up_at DESC, id DESC
                        ) AS position
                        FROM history
                    ) WHERE position > 1
                )",
                [],
            )?;
            transaction.execute_batch(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_history_unique
                     ON history (word, source_lang, target_lang);",
            )?;
        }

        // Entries written under an older cache schema can never be read again,
        // because the key now carries the version. Dropping them here keeps the
        // profile from holding dead rows for a month, and it is cheap: the
        // prefix match walks the primary key.
        transaction.execute(
            "DELETE FROM cache WHERE cache_key NOT LIKE ?1",
            params![format!("v{CACHE_SCHEMA_VERSION}:%")],
        )?;
        transaction.commit()?;
        Ok(())
    }

    // -- settings ----------------------------------------------------------

    pub fn load_settings(&self) -> Result<Settings> {
        let raw: Option<String> = {
            let connection = self.connection.lock();
            connection
                .query_row("SELECT value FROM settings WHERE key = 'main'", [], |row| {
                    row.get(0)
                })
                .optional()?
        };

        match raw {
            Some(json) => {
                // Existing installations before the onboarding flag should never
                // see the first-run wizard on upgrade. If a stored row misses
                // `onboarding_done`, mark it complete and persist once.
                let value = match serde_json::from_str::<serde_json::Value>(&json) {
                    Ok(value) => value,
                    Err(error) => {
                        self.recover_corrupt_settings(&json, &error.to_string());
                        return Ok(self.reset_settings_after_corruption());
                    }
                };
                let missing_onboarding = value.get("onboarding_done").is_none();
                let mut parsed: Settings = match serde_json::from_value(value) {
                    Ok(parsed) => parsed,
                    Err(error) => {
                        self.recover_corrupt_settings(&json, &error.to_string());
                        return Ok(self.reset_settings_after_corruption());
                    }
                };
                parsed.sanitize();
                if missing_onboarding {
                    parsed.onboarding_done = true;
                    let _ = self.save_settings(&parsed);
                }
                Ok(parsed)
            }
            None => Ok(Settings::default()),
        }
    }

    /// Keep the raw profile blob before discarding it, so a corrupt row is not
    /// lost without a trace. The backup lives beside the database with a
    /// timestamped name.
    fn recover_corrupt_settings(&self, raw: &str, detail: &str) {
        let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%S%.3fZ");
        let backup = self
            .path
            .with_file_name(format!("cyberwords-settings-backup-{stamp}.json"));
        match std::fs::write(&backup, raw) {
            Ok(()) => log::warn!(
                "settings row could not be parsed ({detail}); raw profile saved to {}",
                backup.display()
            ),
            Err(error) => log::warn!(
                "settings row could not be parsed ({detail}); backup to {} failed: {error}",
                backup.display()
            ),
        }
    }

    fn reset_settings_after_corruption(&self) -> Settings {
        let fallback = Settings::default();
        if let Err(error) = self.save_settings(&fallback) {
            log::warn!("could not replace corrupt settings with defaults: {error}");
        }
        fallback
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<()> {
        let json = serde_json::to_string(settings)?;
        let connection = self.connection.lock();
        connection.execute(
            "INSERT INTO settings (key, value) VALUES ('main', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        )?;
        Ok(())
    }

    // -- cache -------------------------------------------------------------

    pub fn cache_get(&self, key: &str) -> Result<Option<WordEntry>> {
        let connection = self.connection.lock();
        let row: Option<(String, i64)> = connection
            .query_row(
                "SELECT payload, created_at FROM cache WHERE cache_key = ?1",
                params![key],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;

        let Some((payload, created_at)) = row else {
            return Ok(None);
        };
        if now_seconds() - created_at > CACHE_TTL_SECONDS {
            connection.execute("DELETE FROM cache WHERE cache_key = ?1", params![key])?;
            return Ok(None);
        }
        Ok(serde_json::from_str(&payload).ok())
    }

    pub fn cache_put(&self, key: &str, entry: &WordEntry) -> Result<()> {
        let payload = serde_json::to_string(entry)?;
        let connection = self.connection.lock();
        connection.execute(
            "INSERT INTO cache (cache_key, payload, created_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(cache_key) DO UPDATE SET
                payload = excluded.payload,
                created_at = excluded.created_at",
            params![key, payload, now_seconds()],
        )?;
        Ok(())
    }

    pub fn cache_clear(&self) -> Result<()> {
        let connection = self.connection.lock();
        connection.execute("DELETE FROM cache", [])?;
        Ok(())
    }

    // -- history -----------------------------------------------------------

    pub fn record_lookup(&self, entry: &WordEntry, history_limit: i64) -> Result<()> {
        if entry.query.trim().is_empty() {
            return Ok(());
        }
        let connection = self.connection.lock();
        let translation = if entry.translation.is_empty() {
            entry
                .senses
                .first()
                .map(|s| s.terms.join(", "))
                .unwrap_or_default()
        } else {
            entry.translation.clone()
        };
        // Upsert on the natural key: a word looked up twice moves back to the
        // top instead of appending a second row. `saved` is preserved so a
        // bookmark survives a repeat lookup, and the translation is refreshed
        // because a provider may have answered better this time.
        connection.execute(
            "INSERT INTO history (word, source_lang, target_lang, translation, looked_up_at, saved)
             VALUES (?1, ?2, ?3, ?4, ?5, 0)
             ON CONFLICT(word, source_lang, target_lang) DO UPDATE SET
                translation = excluded.translation,
                looked_up_at = excluded.looked_up_at",
            params![
                entry.query,
                entry.source_lang,
                entry.target_lang,
                translation,
                now_seconds()
            ],
        )?;
        // Trim oldest unsaved rows beyond the limit.
        connection.execute(
            "DELETE FROM history WHERE saved = 0 AND id NOT IN (
                SELECT id FROM history ORDER BY looked_up_at DESC LIMIT ?1
             )",
            params![history_limit.max(50)],
        )?;
        Ok(())
    }

    pub fn history(&self, limit: i64, query: &str) -> Result<Vec<HistoryRow>> {
        let connection = self.connection.lock();
        // The user types a substring, not a pattern. Without escaping, `%` and
        // `_` act as wildcards, so filtering for "50%" matched the whole list
        // and a bare "_" matched every word with at least one character.
        let pattern = format!("%{}%", escape_like(&query.trim().to_lowercase()));
        let mut statement = connection.prepare(
            "SELECT id, word, source_lang, target_lang, translation, looked_up_at, saved
             FROM history
             WHERE ?1 = '' OR lower(word) LIKE ?2 ESCAPE '\\'
             ORDER BY saved DESC, looked_up_at DESC
             LIMIT ?3",
        )?;
        let rows = statement
            .query_map(params![query.trim(), pattern, limit], |row| {
                Ok(HistoryRow {
                    id: row.get(0)?,
                    word: row.get(1)?,
                    source_lang: row.get(2)?,
                    target_lang: row.get(3)?,
                    translation: row.get(4)?,
                    looked_up_at: row.get(5)?,
                    saved: row.get::<_, i64>(6)? != 0,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn set_saved(&self, id: i64, saved: bool) -> Result<()> {
        let connection = self.connection.lock();
        connection.execute(
            "UPDATE history SET saved = ?1 WHERE id = ?2",
            params![if saved { 1 } else { 0 }, id],
        )?;
        Ok(())
    }

    pub fn delete_history_row(&self, id: i64) -> Result<()> {
        let connection = self.connection.lock();
        connection.execute("DELETE FROM history WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn clear_history(&self) -> Result<()> {
        let connection = self.connection.lock();
        connection.execute("DELETE FROM history WHERE saved = 0", [])?;
        Ok(())
    }
}

fn now_seconds() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Make a user's text mean itself inside a `LIKE` pattern.
///
/// SQLite treats `%` and `_` as wildcards and takes the backslash as the escape
/// character here, so all three have to be doubled for the query to match the
/// literal text the user typed.
fn escape_like(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Profile override for the suite's harnesses, from `CYBERWORDS_USER_DATA_DIR`.
///
/// A test run must never read or write the profile of the copy the user has
/// installed. Debug builds only, and absolute paths only: a relative one would
/// silently resolve against the process working directory.
#[cfg(debug_assertions)]
fn test_data_dir() -> Option<PathBuf> {
    let raw = std::env::var_os("CYBERWORDS_USER_DATA_DIR")?;
    let path = PathBuf::from(raw);
    path.is_absolute().then_some(path)
}

/// Resolve the profile directory, honouring the portable feature.
pub fn data_dir() -> Result<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(dir) = test_data_dir() {
        return Ok(dir);
    }
    #[cfg(feature = "portable")]
    {
        // Portable builds keep everything beside the executable.
        let exe = std::env::current_exe()?;
        let base = exe
            .parent()
            .ok_or_else(|| AppError::Storage("executable has no parent".into()))?;
        Ok(base.join("data"))
    }
    #[cfg(not(feature = "portable"))]
    {
        let base = dirs::data_dir()
            .ok_or_else(|| AppError::Storage("no data directory available".into()))?;
        Ok(base.join("CyberWords"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> (Arc<Database>, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("cyberwords-test-{}", uuid_like()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("test.db");
        (Database::open(&path).unwrap(), dir)
    }

    fn uuid_like() -> String {
        use std::time::{SystemTime, UNIX_EPOCH};
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        format!("{nanos}")
    }

    #[test]
    fn settings_round_trip() {
        let (db, dir) = temp_db();
        let mut settings = db.load_settings().unwrap();
        settings.theme = "light".into();
        settings.history_limit = 420;
        settings.clipboard_selection_enabled = true;
        db.save_settings(&settings).unwrap();

        let reloaded = db.load_settings().unwrap();
        assert_eq!(reloaded.theme, "light");
        assert_eq!(reloaded.history_limit, 420);
        assert!(reloaded.clipboard_selection_enabled);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn loaded_settings_are_sanitized_to_supported_values() {
        let (db, dir) = temp_db();
        let settings = Settings {
            ui_language: "xx".into(),
            source_language: "nope".into(),
            target_language: "auto".into(),
            theme: "neon".into(),
            accent_tint: "plasma".into(),
            shift_click_modifier: "Hyper".into(),
            shift_click_button: "middle".into(),
            history_limit: -5,
            lookup_shortcut: "   ".into(),
            search_shortcut: "".into(),
            ..Default::default()
        };
        db.save_settings(&settings).unwrap();

        let loaded = db.load_settings().unwrap();
        assert_eq!(loaded.ui_language, crate::languages::DEFAULT_LANGUAGE);
        assert_eq!(loaded.source_language, "auto");
        assert_eq!(loaded.target_language, crate::languages::DEFAULT_LANGUAGE);
        assert_eq!(loaded.theme, "cyberwords");
        assert_eq!(loaded.accent_tint, "cyan");
        assert_eq!(loaded.shift_click_modifier, "Alt");
        assert_eq!(loaded.shift_click_button, "left");
        assert_eq!(loaded.history_limit, HISTORY_LIMIT_MIN);
        assert_eq!(loaded.lookup_shortcut, "Alt+Shift+D");
        assert_eq!(loaded.search_shortcut, "Alt+Shift+F");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn corrupt_settings_are_backed_up_and_replaced_with_defaults() {
        let (db, dir) = temp_db();
        let raw = "{ this is not valid json";
        {
            let connection = db.connection.lock();
            connection
                .execute(
                    "INSERT INTO settings (key, value) VALUES ('main', ?1)",
                    params![raw],
                )
                .unwrap();
        }

        let loaded = db.load_settings().unwrap();
        assert_eq!(loaded.history_limit, 500);
        assert!(!loaded.onboarding_done);

        let backups: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("cyberwords-settings-backup-")
            })
            .collect();
        assert_eq!(backups.len(), 1, "the corrupt blob was not backed up");
        assert_eq!(std::fs::read_to_string(backups[0].path()).unwrap(), raw);

        // The corrupt row was replaced, so a second load is clean and creates
        // no further backup.
        let reloaded = db.load_settings().unwrap();
        assert_eq!(reloaded.history_limit, 500);
        let backups_after = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("cyberwords-settings-backup-")
            })
            .count();
        assert_eq!(backups_after, 1);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_saved_unpin_survives_a_reload() {
        let (db, dir) = temp_db();

        // Never chosen: no value, so the caller falls back to the preference.
        let fresh = db.load_settings().unwrap();
        assert_eq!(
            fresh.pinned, None,
            "a new profile should not claim a pin choice"
        );

        // A deliberate unpin is a value, not "no choice". If it came back as
        // None, pin_by_default would resurrect the pin on the next launch.
        let mut settings = fresh;
        settings.pin_by_default = true;
        settings.pinned = Some(false);
        db.save_settings(&settings).unwrap();

        let reloaded = db.load_settings().unwrap();
        assert_eq!(reloaded.pinned, Some(false));
        assert!(
            !reloaded.pinned.unwrap_or(reloaded.pin_by_default),
            "a saved unpin must win over pin_by_default"
        );

        // And an anchor round-trips too.
        let mut pinned = reloaded;
        pinned.pinned = Some(true);
        db.save_settings(&pinned).unwrap();
        assert_eq!(db.load_settings().unwrap().pinned, Some(true));

        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn cache_round_trip_and_clear() {
        let (db, dir) = temp_db();
        let entry = WordEntry {
            query: "brief".into(),
            translation: "breve".into(),
            ..Default::default()
        };
        let key = cache_key("en", "es", "brief", 15);
        db.cache_put(&key, &entry).unwrap();
        let cached = db.cache_get(&key).unwrap().unwrap();
        assert_eq!(cached.translation, "breve");

        db.cache_clear().unwrap();
        assert!(db.cache_get(&key).unwrap().is_none());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A key written by an older build must never be served: the version is
    /// what keeps a fixed bug from answering with its stale result.
    #[test]
    fn a_key_from_an_older_schema_is_not_read() {
        let (db, dir) = temp_db();
        let entry = WordEntry {
            query: "brief".into(),
            translation: "breve".into(),
            ..Default::default()
        };
        let current = cache_key("en", "es", "brief", 15);
        assert!(current.starts_with(&format!("v{CACHE_SCHEMA_VERSION}:")));

        // The shape an older build wrote, with no version prefix.
        db.cache_put("en:es:brief", &entry).unwrap();
        assert!(
            db.cache_get(&current).unwrap().is_none(),
            "an unversioned entry was read through the current key"
        );
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Opening a profile drops entries it can no longer read, so they do not
    /// sit in the file for the rest of their TTL.
    #[test]
    fn opening_a_profile_drops_entries_from_an_older_schema() {
        let dir = std::env::temp_dir().join(format!("cyberwords-cachever-{}", uuid_like()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("versioned.db");

        let current = cache_key("en", "es", "kept", 15);
        {
            // Write both shapes into a profile, then close it.
            let connection = rusqlite::Connection::open(&path).unwrap();
            connection
                .execute_batch(
                    "CREATE TABLE cache (
                        cache_key TEXT PRIMARY KEY,
                        payload TEXT NOT NULL,
                        created_at INTEGER NOT NULL
                     );",
                )
                .unwrap();
            let entry = serde_json::to_string(&WordEntry::default()).unwrap();
            for key in ["en:es:brief", current.as_str()] {
                connection
                    .execute(
                        "INSERT INTO cache (cache_key, payload, created_at) VALUES (?1, ?2, ?3)",
                        params![key, entry, now_seconds()],
                    )
                    .unwrap();
            }
        }

        // Opening runs the migration, which removes the unreadable shape.
        let db = Database::open(&path).unwrap();
        let connection = db.connection.lock();
        let keys: Vec<String> = connection
            .prepare("SELECT cache_key FROM cache")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        assert_eq!(keys, vec![current], "the older entry survived the cleanup");
        drop(connection);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn history_records_and_searches() {
        let (db, dir) = temp_db();
        let entry = WordEntry {
            query: "Serendipity".into(),
            source_lang: "en".into(),
            target_lang: "es".into(),
            translation: "casualidad".into(),
            ..Default::default()
        };
        db.record_lookup(&entry, 500).unwrap();

        let all = db.history(10, "").unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].word, "Serendipity");

        let matched = db.history(10, "seren").unwrap();
        assert_eq!(matched.len(), 1);

        let missing = db.history(10, "zzz").unwrap();
        assert!(missing.is_empty());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A wildcard typed into the filter is a character, not a pattern.
    #[test]
    fn the_history_filter_treats_wildcards_as_text() {
        let (db, dir) = temp_db();
        for word in ["50%", "50plus", "a_b", "axb"] {
            db.record_lookup(
                &WordEntry {
                    query: word.into(),
                    source_lang: "en".into(),
                    target_lang: "es".into(),
                    translation: word.into(),
                    ..Default::default()
                },
                500,
            )
            .unwrap();
        }

        // "%" used to match every row; now it only matches the literal.
        let percent = db.history(10, "%").unwrap();
        assert_eq!(
            percent.len(),
            1,
            "a percent sign still behaves as a wildcard"
        );
        assert_eq!(percent[0].word, "50%");

        // "_" used to match any single character.
        let underscore = db.history(10, "a_b").unwrap();
        assert_eq!(
            underscore.len(),
            1,
            "an underscore still behaves as a wildcard"
        );
        assert_eq!(underscore[0].word, "a_b");

        // A plain substring still works, which is the normal case.
        assert_eq!(db.history(10, "50p").unwrap().len(), 1);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn saved_rows_survive_history_trim() {
        let (db, dir) = temp_db();
        for word in ["first", "second", "third"] {
            let entry = WordEntry {
                query: word.into(),
                translation: word.into(),
                ..Default::default()
            };
            db.record_lookup(&entry, 500).unwrap();
        }
        let rows = db.history(10, "").unwrap();
        let keep = rows.last().unwrap().id;
        db.set_saved(keep, true).unwrap();

        // Trim to the minimum allowed window; the saved row must remain.
        db.record_lookup(
            &WordEntry {
                query: "newer".into(),
                translation: "newer".into(),
                ..Default::default()
            },
            50,
        )
        .unwrap();
        let after = db.history(100, "").unwrap();
        assert!(after.iter().any(|row| row.id == keep && row.saved));
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn clear_history_keeps_saved_rows() {
        let (db, dir) = temp_db();
        let entry = WordEntry {
            query: "kept".into(),
            translation: "kept".into(),
            ..Default::default()
        };
        db.record_lookup(&entry, 500).unwrap();
        let id = db.history(10, "").unwrap()[0].id;
        db.set_saved(id, true).unwrap();
        db.record_lookup(
            &WordEntry {
                query: "dropped".into(),
                translation: "dropped".into(),
                ..Default::default()
            },
            500,
        )
        .unwrap();

        db.clear_history().unwrap();
        let left = db.history(10, "").unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].word, "kept");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A repeated lookup is one row that moves back to the top, not a second
    /// row. This is what makes `looked_up_at` mean "when the user last asked",
    /// which the history list sorts by.
    #[test]
    fn a_repeated_lookup_moves_its_row_to_the_top() {
        let (db, dir) = temp_db();
        let lookup = |word: &str, translation: &str| WordEntry {
            query: word.into(),
            source_lang: "en".into(),
            target_lang: "es".into(),
            translation: translation.into(),
            ..Default::default()
        };

        db.record_lookup(&lookup("brief", "breve"), 500).unwrap();
        db.record_lookup(&lookup("serendipity", "casualidad"), 500)
            .unwrap();
        db.record_lookup(&lookup("brief", "breve"), 500).unwrap();

        let rows = db.history(10, "").unwrap();
        assert_eq!(rows.len(), 2, "the repeat appended a duplicate row");
        assert_eq!(rows[0].word, "brief", "the repeat did not move to the top");
        assert_eq!(rows[1].word, "serendipity");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Saving a word is deliberate, so a later lookup of that word must not
    /// clear the bookmark while it refreshes the row.
    #[test]
    fn a_repeat_lookup_keeps_the_saved_flag() {
        let (db, dir) = temp_db();
        let entry = WordEntry {
            query: "brief".into(),
            translation: "breve".into(),
            ..Default::default()
        };
        db.record_lookup(&entry, 500).unwrap();
        let id = db.history(10, "").unwrap()[0].id;
        db.set_saved(id, true).unwrap();

        db.record_lookup(&entry, 500).unwrap();

        let rows = db.history(10, "").unwrap();
        assert_eq!(rows.len(), 1);
        assert!(rows[0].saved, "the repeat lookup dropped the bookmark");
        assert_eq!(rows[0].id, id, "the row was replaced instead of updated");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The refresh must pick up a better answer from a provider, otherwise the
    /// history would keep the first translation of a word forever.
    #[test]
    fn a_repeat_lookup_refreshes_the_translation() {
        let (db, dir) = temp_db();
        let entry = |translation: &str| WordEntry {
            query: "brief".into(),
            source_lang: "en".into(),
            target_lang: "es".into(),
            translation: translation.into(),
            ..Default::default()
        };
        db.record_lookup(&entry("breve"), 500).unwrap();
        db.record_lookup(&entry("corto"), 500).unwrap();

        let rows = db.history(10, "").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].translation, "corto");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The same spelling in two language pairs is two different lookups, so the
    /// unique index must not collapse them.
    #[test]
    fn the_same_word_in_two_pairs_is_two_rows() {
        let (db, dir) = temp_db();
        for (source, target) in [("en", "es"), ("en", "de")] {
            let entry = WordEntry {
                query: "brief".into(),
                source_lang: source.into(),
                target_lang: target.into(),
                translation: "…".into(),
                ..Default::default()
            };
            db.record_lookup(&entry, 500).unwrap();
        }
        assert_eq!(db.history(10, "").unwrap().len(), 2);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A profile written before the unique index can hold duplicates; opening
    /// it must collapse them instead of failing to build the index, and the
    /// saved row has to be the one that survives.
    #[test]
    fn a_legacy_profile_collapses_duplicates_keeping_the_saved_row() {
        let dir = std::env::temp_dir().join(format!("cyberwords-legacy-{}", uuid_like()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("legacy.db");

        // Build the pre-index shape by hand.
        {
            let connection = rusqlite::Connection::open(&path).unwrap();
            connection
                .execute_batch(
                    "CREATE TABLE history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        word TEXT NOT NULL,
                        source_lang TEXT NOT NULL,
                        target_lang TEXT NOT NULL,
                        translation TEXT NOT NULL,
                        looked_up_at INTEGER NOT NULL,
                        saved INTEGER NOT NULL DEFAULT 0
                     );
                     INSERT INTO history (word, source_lang, target_lang, translation, looked_up_at, saved)
                     VALUES ('brief','en','es','old',100,0),
                            ('brief','en','es','newer',200,0),
                            ('brief','en','es','bookmarked',50,1);",
                )
                .unwrap();
        }

        let db = Database::open(&path).unwrap();
        let rows = db.history(10, "").unwrap();
        assert_eq!(rows.len(), 1, "the duplicates were not collapsed");
        assert!(rows[0].saved, "the saved row was the one dropped");
        assert_eq!(rows[0].translation, "bookmarked");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Turning a provider off must not keep serving its cached card: the mask
    /// is part of the key, so the same word asks again with the new set.
    #[test]
    fn the_provider_mask_separates_cache_entries() {
        let mut settings = Settings::default();
        let all = provider_mask(&settings);
        assert_eq!(
            all, 15,
            "the default profile does not enable every provider"
        );

        settings.use_wiktionary = false;
        let without_wiki = provider_mask(&settings);
        assert_ne!(all, without_wiki, "disabling a provider kept the same mask");
        assert_ne!(
            cache_key("en", "es", "brief", all),
            cache_key("en", "es", "brief", without_wiki),
            "the two provider sets share a cache entry"
        );

        // Every combination must be a distinct key, or one setting would
        // answer with another setting's card.
        let mut seen = std::collections::HashSet::new();
        for mask in 0..=15_u8 {
            assert!(seen.insert(cache_key("en", "es", "brief", mask)));
        }
        assert_eq!(seen.len(), 16);
    }

    #[test]
    fn fresh_db_starts_with_onboarding_pending() {
        let (db, dir) = temp_db();
        let loaded = db.load_settings().unwrap();
        assert!(!loaded.onboarding_done);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn opening_a_profile_configures_a_busy_timeout() {
        let (db, dir) = temp_db();
        let connection = db.connection.lock();
        let timeout: i64 = connection
            .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
            .unwrap();
        assert!(timeout >= 5000, "busy_timeout was {timeout}");
        drop(connection);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn legacy_settings_row_without_onboarding_flag_migrates_to_done() {
        let (db, dir) = temp_db();
        {
            let connection = db.connection.lock();
            connection
                .execute(
                    "INSERT INTO settings (key, value) VALUES ('main', ?1)",
                    params![r#"{"ui_language":"es","target_language":"en","theme":"gray","lookup_shortcut":"Ctrl+Shift+D","search_shortcut":"Ctrl+Shift+F","shift_click_enabled":false,"shift_click_modifier":"Alt","use_google_translate":true,"use_mymemory":true,"use_datamuse":true,"use_wiktionary":true,"mymemory_email":"","pin_by_default":false,"copy_on_click":true,"history_limit":500}"#],
                )
                .unwrap();
        }
        let migrated = db.load_settings().unwrap();
        assert!(migrated.onboarding_done);
        assert_eq!(migrated.theme, "gray");
        assert!(
            !migrated.clipboard_selection_enabled,
            "a profile written before the clipboard fallback must start with it off"
        );
        let reloaded = db.load_settings().unwrap();
        assert!(reloaded.onboarding_done);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn explicit_onboarding_false_survives_reload() {
        let (db, dir) = temp_db();
        let settings = Settings {
            onboarding_done: false,
            ..Default::default()
        };
        db.save_settings(&settings).unwrap();
        let reloaded = db.load_settings().unwrap();
        assert!(!reloaded.onboarding_done);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[cfg(debug_assertions)]
    #[test]
    fn the_test_profile_override_accepts_absolute_paths_only() {
        struct Guard(Option<std::ffi::OsString>);
        impl Guard {
            fn set(value: Option<&str>) -> Self {
                let previous = std::env::var_os("CYBERWORDS_USER_DATA_DIR");
                match value {
                    Some(text) => std::env::set_var("CYBERWORDS_USER_DATA_DIR", text),
                    None => std::env::remove_var("CYBERWORDS_USER_DATA_DIR"),
                }
                Guard(previous)
            }
        }
        impl Drop for Guard {
            fn drop(&mut self) {
                match self.0.take() {
                    Some(value) => std::env::set_var("CYBERWORDS_USER_DATA_DIR", value),
                    None => std::env::remove_var("CYBERWORDS_USER_DATA_DIR"),
                }
            }
        }

        let _unset = Guard::set(None);
        assert_eq!(test_data_dir(), None);

        {
            let _blank = Guard::set(Some("   "));
            assert_eq!(test_data_dir(), None);
        }

        let _relative = Guard::set(Some(r"relative\profile"));
        assert_eq!(test_data_dir(), None);

        let _absolute = Guard::set(Some(r"C:\temp\cyberwords-e2e"));
        assert_eq!(
            test_data_dir(),
            Some(std::path::PathBuf::from(r"C:\temp\cyberwords-e2e"))
        );
    }
}
