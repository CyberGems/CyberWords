#![allow(non_snake_case)] // Crate name CyberWords is intentional
//! CyberWords: instant dictionary and translator for the word under the cursor.
//!
//! The window is a borderless panel with no taskbar presence, shown next to
//! the cursor on demand. Two global shortcuts drive it: one captures the word
//! under the pointer, the other opens a search field for typing a word.
//! Everything is local except the provider requests the user triggers.

pub mod about;
pub mod capture;
pub mod click_capture;
pub mod database;
pub mod error;
mod dev_tray_badge;
mod github_star;
mod github_star_cli;
pub mod languages;
pub mod lookup;
pub mod pronounce;
pub mod providers;
#[cfg(desktop)]
pub mod shortcuts;
pub mod updater;
#[cfg(target_os = "windows")]
mod windows_notification_area;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};

use database::{Database, HistoryRow, Settings};
use error::{AppError, Result};
use lookup::LookupService;
use providers::WordEntry;

/// Shared application state.
pub struct AppState {
    pub db: Arc<Database>,
    pub lookup: LookupService,
    pub settings: parking_lot::Mutex<Settings>,
    /// Capture waiting to be rendered. The panel window may not have its
    /// listeners attached when a hotkey fires, so the value lives here and
    /// the frontend asks for it on mount instead of relying on the event.
    pub pending_capture: parking_lot::Mutex<Option<capture::Capture>>,
    /// True when the first-run onboarding guide should open as soon as the webview attaches.
    pub pending_onboarding: parking_lot::Mutex<bool>,
    /// Whether the user pinned the panel. Kept apart from the window's
    /// z-order: the panel is created always-on-top so it can float over the
    /// app it looks words up in, and `is_always_on_top` therefore reports
    /// true all the time. Reading it as "pinned" made the hide-on-blur rule
    /// unreachable.
    pub pinned: parking_lot::Mutex<bool>,
    /// True while the panel shows the tray menu instead of a lookup surface.
    pub tray_menu_open: parking_lot::Mutex<bool>,
    /// When the tray menu was last opened. A tray menu is dismissed by losing
    /// focus, the same as any Windows menu, but the activation that follows
    /// the tray click bounces for a moment; a blur in those first instants
    /// must not close the menu the user just asked for.
    pub tray_menu_opened_at: parking_lot::Mutex<Option<std::time::Instant>>,
    /// Where the tray icon sat, in physical pixels, when the menu opened.
    ///
    /// Captured once, the way the sibling trays do it. Reading `tray.rect()`
    /// again on every resize pass is what made the menu jump screens: the shell
    /// answers that query lazily, and a pass that found nothing fell through to
    /// the primary monitor, so hovering a submenu on a secondary screen moved
    /// the whole card. The placement is a pure function of this point.
    pub tray_menu_anchor: parking_lot::Mutex<Option<(i32, i32)>>,
    /// Last measured tray canvas and card, kept across openings so the fixed
    /// reserved canvas is placed correctly before the page reports again.
    pub tray_menu_sizes: parking_lot::Mutex<Option<(f64, f64, f64, f64)>>,
    /// True while an open request waits for the page's measured geometry before
    /// the window is revealed, so the first frame shown is already final.
    pub tray_menu_pending_show: AtomicBool,
    /// Last registration result for the two global shortcuts, read by Settings
    /// so a refused or invalid chord can be explained instead of silent.
    pub shortcut_report: parking_lot::Mutex<shortcuts::ShortcutReport>,
}

impl AppState {
    pub fn settings_snapshot(&self) -> Settings {
        self.settings.lock().clone()
    }
}

/// Partial update sent by the panel's Settings view.
///
/// Fields the renderer does not own (the pin, skipped update and tray-pin
/// acknowledgement) are omitted from the payload, so a stale local copy can
/// never overwrite a value a Rust command already persisted. Tests and tooling
/// may still send those fields explicitly, and they are applied when present.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(default)]
struct SettingsUpdate {
    ui_language: Option<String>,
    target_language: Option<String>,
    source_language: Option<String>,
    theme: Option<String>,
    accent_tint: Option<String>,
    lookup_shortcut: Option<String>,
    search_shortcut: Option<String>,
    shift_click_enabled: Option<bool>,
    shift_click_modifier: Option<String>,
    shift_click_button: Option<String>,
    clipboard_selection_enabled: Option<bool>,
    use_google_translate: Option<bool>,
    use_mymemory: Option<bool>,
    use_datamuse: Option<bool>,
    use_wiktionary: Option<bool>,
    mymemory_email: Option<String>,
    pin_by_default: Option<bool>,
    copy_on_click: Option<bool>,
    history_limit: Option<i64>,
    auto_check_updates: Option<bool>,
    skipped_update_version: Option<String>,
    has_seen_tray_pin_tip: Option<bool>,
    onboarding_done: Option<bool>,
    hide_on_blur: Option<bool>,
    show_suite_recommendations: Option<bool>,
    pinned: Option<bool>,
}

impl SettingsUpdate {
    fn apply(self, settings: &mut Settings) {
        if let Some(value) = self.ui_language {
            if let Some(normalized) = database::normalize_ui_language(&value) {
                settings.ui_language = normalized;
            }
        }
        if let Some(value) = self.target_language {
            if let Some(normalized) = database::normalize_target_language(&value) {
                settings.target_language = normalized;
            }
        }
        if let Some(value) = self.source_language {
            if let Some(normalized) = database::normalize_source_language(&value) {
                settings.source_language = normalized;
            }
        }
        if let Some(value) = self.theme {
            if let Some(normalized) = database::normalize_theme(&value) {
                settings.theme = normalized;
            }
        }
        if let Some(value) = self.accent_tint {
            if let Some(normalized) = database::normalize_accent_tint(&value) {
                settings.accent_tint = normalized;
            }
        }
        if let Some(value) = self.lookup_shortcut {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                settings.lookup_shortcut = trimmed.to_string();
            }
        }
        if let Some(value) = self.search_shortcut {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                settings.search_shortcut = trimmed.to_string();
            }
        }
        if let Some(value) = self.shift_click_enabled {
            settings.shift_click_enabled = value;
        }
        if let Some(value) = self.shift_click_modifier {
            if let Some(normalized) = database::normalize_click_modifier(&value) {
                settings.shift_click_modifier = normalized;
            }
        }
        if let Some(value) = self.shift_click_button {
            if let Some(normalized) = database::normalize_click_button(&value) {
                settings.shift_click_button = normalized;
            }
        }
        if let Some(value) = self.clipboard_selection_enabled {
            settings.clipboard_selection_enabled = value;
        }
        if let Some(value) = self.use_google_translate {
            settings.use_google_translate = value;
        }
        if let Some(value) = self.use_mymemory {
            settings.use_mymemory = value;
        }
        if let Some(value) = self.use_datamuse {
            settings.use_datamuse = value;
        }
        if let Some(value) = self.use_wiktionary {
            settings.use_wiktionary = value;
        }
        if let Some(value) = self.mymemory_email {
            settings.mymemory_email = value;
        }
        if let Some(value) = self.pin_by_default {
            settings.pin_by_default = value;
        }
        if let Some(value) = self.copy_on_click {
            settings.copy_on_click = value;
        }
        if let Some(value) = self.history_limit {
            settings.history_limit = database::clamp_history_limit_value(value);
        }
        if let Some(value) = self.auto_check_updates {
            settings.auto_check_updates = value;
        }
        if let Some(value) = self.skipped_update_version {
            settings.skipped_update_version = value;
        }
        if let Some(value) = self.has_seen_tray_pin_tip {
            settings.has_seen_tray_pin_tip = value;
        }
        if let Some(value) = self.onboarding_done {
            settings.onboarding_done = value;
        }
        if let Some(value) = self.hide_on_blur {
            settings.hide_on_blur = value;
        }
        if let Some(value) = self.show_suite_recommendations {
            settings.show_suite_recommendations = value;
        }
        if let Some(value) = self.pinned {
            settings.pinned = Some(value);
        }
    }
}

const MAIN_WINDOW: &str = "main";
const TRAY_PIN_TIP_WINDOW: &str = "tray_pin_tip";
const TRAY_PIN_TIP_WIDTH: f64 = 468.0;
const TRAY_PIN_TIP_HEIGHT: f64 = 318.0;

/// Whether the visible tray-pin tip was opened automatically (checkbox shown,
/// dismissal remembered) or manually from the Help menu.
static TRAY_PIN_TIP_AUTOMATIC: AtomicBool = AtomicBool::new(true);

/// What the tray menu needs to render. Sending it as one payload keeps the
/// version, the update badge and the pin in a single round trip, so the menu
/// cannot paint three states that disagree with each other.
#[derive(serde::Serialize)]
pub struct TrayMenuState {
    pub version: String,
    /// Version waiting to be installed, if any; the row only shows when set.
    pub update_version: Option<String>,
    pub pinned: bool,
    /// Whether the tray menu offers the CyberGems suite recommendations.
    /// Defaults to on; the suite row and its submenu hide when off.
    pub show_suite_recommendations: bool,
}

#[derive(Debug, serde::Serialize)]
struct SaveSettingsResult {
    settings: Settings,
    shortcuts: shortcuts::ShortcutReport,
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn get_settings(state: tauri::State<'_, AppState>) -> Result<Settings> {
    Ok(state.settings_snapshot())
}

#[tauri::command]
fn get_shortcut_report(state: tauri::State<'_, AppState>) -> shortcuts::ShortcutReport {
    state.shortcut_report.lock().clone()
}

#[tauri::command]
async fn save_settings(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    settings: SettingsUpdate,
) -> Result<SaveSettingsResult> {
    let (previous, settings) = {
        let mut guard = state.settings.lock();
        let previous = guard.clone();
        let mut next = previous.clone();
        settings.apply(&mut next);
        state.db.save_settings(&next)?;
        *guard = next.clone();
        (previous, next)
    };
    // Re-register shortcuts only when they actually changed; doing it on
    // every save would briefly drop the user's key while typing in Settings.
    if previous.lookup_shortcut != settings.lookup_shortcut
        || previous.search_shortcut != settings.search_shortcut
    {
        let report = shortcuts::reregister(&app, &settings);
        *state.shortcut_report.lock() = report;
    }
    if previous.shift_click_enabled != settings.shift_click_enabled
        || previous.shift_click_modifier != settings.shift_click_modifier
        || previous.shift_click_button != settings.shift_click_button
    {
        click_capture::set_enabled(
            settings.shift_click_enabled,
            click_capture::ClickModifier::parse(&settings.shift_click_modifier),
            click_capture::ClickButton::parse(&settings.shift_click_button),
        );
    }
    if previous.ui_language != settings.ui_language {
        // The tray menu is a panel view now, so a language change only has to
        // reach it when it is on screen; it rereads the catalog on notify.
        notify_tray_menu(&app);
    }
    if previous.lookup_shortcut != settings.lookup_shortcut {
        if let Some(tray) = app.tray_by_id("main") {
            let _ = tray.set_tooltip(Some(format_tray_tooltip(Some(&settings.lookup_shortcut))));
        }
    }
    if !previous.onboarding_done && settings.onboarding_done && !settings.has_seen_tray_pin_tip {
        schedule_tray_pin_tip_automatically(&app, 1500);
    }
    let _ = app.emit("settings-changed", &settings);
    Ok(SaveSettingsResult {
        settings,
        shortcuts: state.shortcut_report.lock().clone(),
    })
}

/// Look up a word. `target` empty means "use the configured target language".
#[tauri::command]
async fn lookup_word(
    state: tauri::State<'_, AppState>,
    word: String,
    source: Option<String>,
    target: Option<String>,
) -> Result<WordEntry> {
    let settings = state.settings_snapshot();
    let target_lang = target.unwrap_or_else(|| settings.target_language.clone());
    // "auto" is the default: let the detector decide the source language.
    let source_lang = source.unwrap_or_else(|| "auto".into());
    state
        .lookup
        .lookup(&word, &source_lang, &target_lang, &settings)
        .await
}

/// History rows a renderer may request in one call. A negative SQLite limit
/// means "unlimited", so the command has to clamp before it reaches the query.
const HISTORY_QUERY_DEFAULT: i64 = 200;
const HISTORY_QUERY_MIN: i64 = 1;
const HISTORY_QUERY_MAX: i64 = 1000;

fn clamp_history_query(limit: Option<i64>) -> i64 {
    limit
        .unwrap_or(HISTORY_QUERY_DEFAULT)
        .clamp(HISTORY_QUERY_MIN, HISTORY_QUERY_MAX)
}

/// Bounds for the window sizes the renderer may request. The panel itself is
/// small; a corrupted or hostile call must not reach `set_size`/`SetWindowPos`
/// with a NaN, negative or enormous value.
const PANEL_MIN_WIDTH: f64 = 200.0;
const PANEL_MIN_HEIGHT: f64 = 160.0;
const PANEL_MAX_SIZE: f64 = 2000.0;
const TRAY_MIN_DIMENSION: f64 = 80.0;

fn finite_dimension(value: f64, min: f64, max: f64) -> Option<f64> {
    if !value.is_finite() || value <= 0.0 {
        return None;
    }
    Some(value.clamp(min, max))
}

fn sanitize_panel_size(width: f64, height: f64) -> Option<(f64, f64)> {
    let width = finite_dimension(width, PANEL_MIN_WIDTH, PANEL_MAX_SIZE)?;
    let height = finite_dimension(height, PANEL_MIN_HEIGHT, PANEL_MAX_SIZE)?;
    Some((width, height))
}

fn sanitize_tray_size(
    width: f64,
    height: f64,
    card_width: f64,
    card_height: f64,
) -> Option<(f64, f64, f64, f64)> {
    let width = finite_dimension(width, TRAY_MIN_DIMENSION, PANEL_MAX_SIZE)?;
    let height = finite_dimension(height, TRAY_MIN_DIMENSION, PANEL_MAX_SIZE)?;
    let card_width = finite_dimension(card_width, TRAY_MIN_DIMENSION, PANEL_MAX_SIZE)?;
    let card_height = finite_dimension(card_height, TRAY_MIN_DIMENSION, PANEL_MAX_SIZE)?;
    Some((width, height, card_width, card_height))
}

/// Run a blocking database or clipboard operation on the blocking thread pool
/// instead of holding a Tokio worker on the single SQLite connection.
async fn run_blocking<T, F>(work: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result,
        Err(error) => Err(AppError::Storage(format!(
            "blocking task failed: {error}"
        ))),
    }
}

#[tauri::command]
async fn get_history(
    state: tauri::State<'_, AppState>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<HistoryRow>> {
    let db = state.db.clone();
    let query = query.unwrap_or_default();
    let limit = clamp_history_query(limit);
    run_blocking(move || db.history(limit, &query)).await
}

#[tauri::command]
async fn set_history_saved(state: tauri::State<'_, AppState>, id: i64, saved: bool) -> Result<()> {
    let db = state.db.clone();
    run_blocking(move || db.set_saved(id, saved)).await
}

#[tauri::command]
async fn delete_history_row(state: tauri::State<'_, AppState>, id: i64) -> Result<()> {
    let db = state.db.clone();
    run_blocking(move || db.delete_history_row(id)).await
}

#[tauri::command]
async fn clear_history(state: tauri::State<'_, AppState>) -> Result<()> {
    let db = state.db.clone();
    run_blocking(move || db.clear_history()).await
}

#[tauri::command]
async fn clear_cache(state: tauri::State<'_, AppState>) -> Result<()> {
    let db = state.db.clone();
    run_blocking(move || db.cache_clear()).await
}

#[tauri::command]
async fn copy_to_clipboard(app: AppHandle, text: String) -> Result<()> {
    run_blocking(move || {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        app.clipboard()
            .write_text(text)
            .map_err(|e| AppError::Storage(e.to_string()))
    })
    .await
}

#[tauri::command]
async fn read_clipboard(app: AppHandle) -> Result<String> {
    run_blocking(move || {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        app.clipboard()
            .read_text()
            .map_err(|e| AppError::Storage(e.to_string()))
    })
    .await
}

#[tauri::command]
async fn profiles_path(state: tauri::State<'_, AppState>) -> Result<String> {
    Ok(state.db.path().to_string_lossy().to_string())
}

/// Take the pending capture, if any. Consumed once so a re-render does not
/// replay an old word.
#[tauri::command]
async fn take_pending_capture(
    state: tauri::State<'_, AppState>,
) -> Result<Option<capture::Capture>> {
    Ok(state.pending_capture.lock().take())
}

#[tauri::command]
async fn take_pending_onboarding(state: tauri::State<'_, AppState>) -> Result<bool> {
    let mut guard = state.pending_onboarding.lock();
    let pending = *guard;
    *guard = false;
    Ok(pending)
}

/// Speak `text` in `language`. Tries the online voice first because it sounds
/// better and matches the target accent, then falls back to an installed
/// system voice so pronunciation still works offline.
///
/// The Google source switch governs every request to that endpoint, audio
/// included: with it off, pronunciation goes straight to the system voice.
#[tauri::command]
async fn pronounce(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    text: String,
    language: String,
) -> Result<pronounce::Pronunciation> {
    let online_enabled = state.settings.lock().use_google_translate;

    if online_enabled {
        match pronounce::fetch_audio(&text, &language).await {
            Ok(bytes) => {
                let done_app = app.clone();
                let done_text = text.clone();
                let done_language = language.clone();
                // Playback blocks until the clip ends, so keep it off the runtime.
                std::thread::spawn(move || {
                    if let Err(error) = pronounce::play_mp3(bytes) {
                        log::warn!("pronunciation playback failed: {error}");
                    }
                    let _ = done_app.emit(
                        "pronounce-finished",
                        serde_json::json!({
                            "text": done_text,
                            "language": done_language
                        }),
                    );
                });
                return Ok(pronounce::Pronunciation {
                    source: pronounce::PronounceSource::Online,
                    language,
                });
            }
            Err(error) => {
                log::warn!("online pronunciation unavailable ({error}); using the system voice");
            }
        }
    }

    pronounce::speak_system(&text, &language)?;
    Ok(pronounce::Pronunciation {
        source: pronounce::PronounceSource::System,
        language,
    })
}

/// Highlight the captured word in its source application, when that app
/// exposes a selectable text range. Returns false when the platform cannot,
/// which is the common case for some apps and must not be shown as an error.
#[tauri::command]
async fn select_source_word(x: i32, y: i32) -> Result<bool> {
    let selected = capture::select_word_at(x, y);
    log::info!("select source word at ({x},{y}): {selected}");
    Ok(selected)
}

#[tauri::command]
async fn hide_panel(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<()> {
    // Hiding the panel for any reason ends the tray menu view too, or the
    // next normal lookup would inherit a stale "menu is open" flag and stop
    // hiding on blur.
    let was_open = {
        let mut open = state.tray_menu_open.lock();
        let was = *open;
        *open = false;
        was
    };
    state.tray_menu_pending_show.store(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        conceal_panel(&window);
    }
    if was_open {
        let _ = app.emit("tray-menu-hide", ());
    }
    Ok(())
}

/// Pin or unpin the panel. A pinned panel ignores the hide-on-blur rule, which
/// is what the toolbar button promises.
///
/// The pin is stored in `AppState` instead of being read back from the window.
/// The panel is elevated while visible and released while hidden, so the
/// z-order says nothing about whether the user pinned it.
///
/// The value is also saved, so an anchored panel survives a restart. It is a
/// different field from `pin_by_default`: that one says how a fresh panel
/// starts, this one records what the user last chose.
#[tauri::command]
async fn set_panel_pinned(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    pinned: bool,
) -> Result<()> {
    *state.pinned.lock() = pinned;
    let snapshot = {
        let mut settings = state.settings.lock();
        if settings.pinned != Some(pinned) {
            settings.pinned = Some(pinned);
            // A save failure must not make the button look broken: the pin already
            // took effect in this session and only the restart persistence would be
            // lost, which the log records.
            if let Err(error) = state.db.save_settings(&settings) {
                log::warn!("pin: could not persist: {error}");
            }
        }
        settings.clone()
    };
    let _ = app.emit("settings-changed", &snapshot);
    Ok(())
}

/// Opens the tray menu. The tray icon calls the same helper directly, because
/// its event handler is not async; this command exists for the single-instance
/// path and for tests, so both reach the menu the same way.
#[tauri::command]
async fn show_tray_menu(app: AppHandle) -> Result<()> {
    if let Err(error) = open_tray_menu_window(&app) {
        log::warn!("tray menu: could not open: {error}");
    }
    Ok(())
}

/// State the tray menu renders: version, language, pin and the pending update.
#[tauri::command]
async fn tray_menu_state(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<TrayMenuState> {
    Ok(TrayMenuState {
        version: app.package_info().version.to_string(),
        update_version: updater::tray_update_version(&app),
        pinned: *state.pinned.lock(),
        show_suite_recommendations: state.settings_snapshot().show_suite_recommendations,
    })
}

/// Leave the tray menu view.
///
/// `hide` is what distinguishes the two exits: choosing a destination closes
/// the menu but keeps the panel on screen showing that destination, while
/// clicking away or pressing Escape dismisses the panel. Clearing the flag in
/// both cases is what restores the normal hide-on-blur behaviour.
#[tauri::command]
async fn close_tray_menu(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    hide: bool,
) -> Result<()> {
    *state.tray_menu_open.lock() = false;
    state.tray_menu_pending_show.store(false, Ordering::SeqCst);
    if hide {
        if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
            conceal_panel(&window);
        }
        let _ = app.emit("tray-menu-hide", ());
    }
    Ok(())
}

/// Quit the app. Lives next to the menu commands because the tray menu offers
/// the same exit the native menu used to.
#[tauri::command]
async fn quit_app(app: AppHandle) -> Result<()> {
    app.exit(0);
    Ok(())
}

/// Resize and position the panel next to the cursor, staying on screen.
#[tauri::command]
async fn place_panel(app: AppHandle, width: f64, height: f64) -> Result<()> {
    let Some((width, height)) = sanitize_panel_size(width, height) else {
        return Err(AppError::Invalid("invalid panel size".into()));
    };
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(());
    };
    position_panel(&window, width, height);
    Ok(())
}

#[tauri::command]
async fn place_panel_tray_corner(
    app: AppHandle,
    width: f64,
    height: f64,
    card_width: f64,
    card_height: f64,
) -> Result<TrayMenuPlacement> {
    let Some((width, height, card_width, card_height)) =
        sanitize_tray_size(width, height, card_width, card_height)
    else {
        return Err(AppError::Invalid("invalid panel size".into()));
    };
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(TrayMenuPlacement::default());
    };
    let placement = position_panel_tray_corner(&window, width, height, card_width, card_height);
    if let Some(state) = app.try_state::<AppState>() {
        *state.tray_menu_sizes.lock() = Some((width, height, card_width, card_height));
        let pending = state.tray_menu_pending_show.swap(false, Ordering::SeqCst);
        if pending && *state.tray_menu_open.lock() {
            reveal_panel(&window);
            let _ = window.set_focus();
        }
    }
    Ok(placement)
}

#[tauri::command]
async fn place_panel_center(app: AppHandle, width: f64, height: f64) -> Result<()> {
    let Some((width, height)) = sanitize_panel_size(width, height) else {
        return Err(AppError::Invalid("invalid panel size".into()));
    };
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(());
    };
    position_panel_center(&window, width, height);
    Ok(())
}

// ---------------------------------------------------------------------------
// Window placement
// ---------------------------------------------------------------------------

/// Place the panel near the pointer, flipping it when it would overflow the
/// monitor work area. The cursor is kept just outside the panel so the word it
/// points at stays visible while the panel is open.
///
/// Three details matter here, and getting any of them wrong misplaces the
/// panel on a multi-monitor desk:
///
/// - The monitor is the one under the CURSOR, not the one under the window.
///   `current_monitor()` follows the window, which is still at its previous
///   position when the panel is being placed.
/// - Each monitor reports its own scale factor. A 125% laptop beside a 100%
///   external display has two different factors, and the panel must be sized
///   on the factor of the monitor it is about to land on.
/// - The bounds are the WORK AREA, so the panel does not slide under the
///   taskbar or behind an auto-hide dock.
fn position_panel(window: &WebviewWindow, width: f64, height: f64) {
    let (cursor_x, cursor_y) = capture::cursor_position();
    let offset = 18.0;

    // The monitor under the pointer, falling back to the window's own monitor
    // and finally to a single 1920x1080 screen at 100%.
    let monitor = window
        .app_handle()
        .monitor_from_point(cursor_x as f64, cursor_y as f64)
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten());

    let (area_x, area_y, area_w, area_h, scale) = match monitor {
        Some(monitor) => {
            let area = monitor.work_area();
            (
                area.position.x as f64,
                area.position.y as f64,
                area.size.width as f64,
                area.size.height as f64,
                monitor.scale_factor(),
            )
        }
        None => (0.0, 0.0, 1920.0, 1080.0, 1.0),
    };

    // Logical size arrives from the frontend; the work area is physical.
    let physical_width = width * scale;
    let physical_height = height * scale;
    let cx = cursor_x as f64;
    let cy = cursor_y as f64;

    let mut x = cx + offset;
    let mut y = cy + offset;

    // Flip horizontally when the panel would run off the right edge, and
    // vertically when it would run off the bottom.
    if x + physical_width > area_x + area_w {
        x = cx - physical_width - offset;
    }
    if y + physical_height > area_y + area_h {
        y = cy - physical_height - offset;
    }

    // Clamp into the work area, never above the monitor's own origin: with a
    // monitor to the left or above the primary one, that origin is negative.
    x = x
        .max(area_x)
        .min(area_x + area_w - physical_width)
        .max(area_x);
    y = y
        .max(area_y)
        .min(area_y + area_h - physical_height)
        .max(area_y);

    // Keep the size logical so the webview renders at the monitor's scale.
    // The window may move to a monitor with a different DPI, so set the size
    // after the position and let the shell re-clamp it.
    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

/// The centre of the tray icon, in physical pixels, read once as the menu opens.
///
/// This is the only moment the shell is asked for the rectangle. Everything the
/// placement needs afterwards comes from the stored anchor.
fn read_tray_anchor(app: &AppHandle) -> Option<(i32, i32)> {
    use tauri::{Position, Size};
    let rect = app
        .tray_by_id("main")
        .and_then(|tray| tray.rect().ok().flatten())?;
    match (rect.position, rect.size) {
        (Position::Physical(p), Size::Physical(s)) => {
            Some((p.x + s.width as i32 / 2, p.y + s.height as i32 / 2))
        }
        (Position::Logical(p), Size::Logical(s)) => Some((
            (p.x + s.width / 2.0).round() as i32,
            (p.y + s.height / 2.0).round() as i32,
        )),
        _ => None,
    }
}

/// Turns off the shell's open/close animation for this window.
///
/// A tray menu that animates while it is being resized looks like it is
/// twitching; the sibling trays suppress it for exactly this reason.
fn suppress_window_transitions(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED,
        };
        if let Ok(hwnd) = window.hwnd() {
            let disabled: i32 = 1;
            let _ = unsafe {
                DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_TRANSITIONS_FORCEDISABLED,
                    &disabled as *const i32 as *const std::ffi::c_void,
                    std::mem::size_of::<i32>() as u32,
                )
            };
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = window;
}

/// Sizes and moves the window in a single shell call.
///
/// `set_size` then `set_position` is two updates with a repaint between them,
/// and the card sits in different places in each: that gap is the jump the menu
/// made every time a flyout opened. `SetWindowPos` carries both in one message.
fn apply_panel_window_rect(window: &WebviewWindow, x: i32, y: i32, width_px: u32, height_px: u32) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
        if let Ok(hwnd) = window.hwnd() {
            let _ = unsafe {
                SetWindowPos(
                    hwnd,
                    None,
                    x,
                    y,
                    width_px as i32,
                    height_px as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                )
            };
            return;
        }
    }
    let _ = window.set_size(PhysicalSize::new(width_px, height_px));
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

/// Initial fallback estimate for the reserved slot + gap until the page has
/// measured its widest localized flyout.
const TRAY_MENU_FLYOUT_EXTRA_WIDTH: f64 = 364.0;
/// Card width and the estimates used until the page has measured itself.
const TRAY_MENU_CARD_WIDTH: f64 = 252.0;
const TRAY_MENU_CARD_EST_HEIGHT: f64 = 430.0;
const TRAY_MENU_CANVAS_EST_HEIGHT: f64 = 640.0;
/// Transparent padding around the card on every side; matches TRAY_FRAME / 2.
const TRAY_MENU_SHADOW_PAD: f64 = 12.0;
/// Gap between the card and its reserved flyout slot; matches TRAY_FLYOUT_GAP.
const TRAY_MENU_GAP: f64 = 4.0;

/// Where the placement seats the reserved flyout slot around the card.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TrayMenuPlacement {
    opens_right: bool,
    vertical_align: &'static str,
    /// True when the work area is too narrow for the card and the slot beside it.
    narrow: bool,
    /// Logical offsets inside the stage when `narrow` is true.
    card_left: f64,
    flyout_left: f64,
    flyout_max_width: f64,
    /// Logical height the boxes may take before scrolling inside the work area.
    content_max_height: f64,
}

impl Default for TrayMenuPlacement {
    fn default() -> Self {
        Self {
            opens_right: false,
            vertical_align: "bottom",
            narrow: false,
            card_left: 0.0,
            flyout_left: 0.0,
            flyout_max_width: 360.0,
            content_max_height: 736.0,
        }
    }
}

/// The window rectangle and placement for one tray menu measurement.
#[derive(Debug, Clone, PartialEq)]
struct TrayMenuGeometry {
    x: f64,
    y: f64,
    width_px: f64,
    height_px: f64,
    placement: TrayMenuPlacement,
}

/// Computes the tray menu rectangle from the measured canvas and the work area.
///
/// The canvas reserves the side-by-side flyout slot, so the window has a fixed
/// size for a given language/state and hovering a submenu trigger only toggles
/// CSS inside it: no resize, no move, and no hover loop. The card is placed
/// first and the window is then built around it, so the card keeps its seat
/// whether or not a flyout is open and whichever edge the slot opens on.
///
/// Two constraints keep every label visible on small work areas:
/// - Height is capped at the room between the card's anchored edge and the work
///   area, so a tall flyout scrolls inside the window instead of running off the
///   screen.
/// - When neither flank of the card can hold the slot, the window is clamped to
///   the work area and the flyout opens over the card (`narrow`), positioned so
///   it stays fully on screen while the card keeps its seat.
fn tray_menu_geometry(
    work_area: (f64, f64, f64, f64),
    scale: f64,
    anchor: Option<(i32, i32)>,
    canvas_w: f64,
    canvas_h: f64,
    card_w: f64,
    card_h: f64,
) -> TrayMenuGeometry {
    let (min_x, min_y, max_x, max_y) = work_area;
    let frame = TRAY_MENU_SHADOW_PAD * scale;
    let gap = TRAY_MENU_GAP * scale;
    let card_w_px = card_w * scale;
    let card_h_px = card_h * scale;
    let canvas_w_px = (canvas_w * scale).round().max(card_w_px + 2.0 * frame);
    let canvas_h_px_natural = (canvas_h * scale).round().max(card_h_px + 2.0 * frame);
    let natural_content_h = (canvas_h_px_natural - 2.0 * frame).max(card_h_px);
    let flyout_w_px = (canvas_w_px - 2.0 * frame - card_w_px - gap).max(0.0);
    let reserve_px = flyout_w_px + gap;

    // No anchor to work from (a shell that never reports a rectangle): the card
    // goes to the bottom-right of the work area, the shape this menu had before
    // it learned about monitors at all.
    let (ax, ay) = anchor.unwrap_or(((max_x - 1.0).round() as i32, (max_y - 1.0).round() as i32));
    let axf = ax as f64;
    let ayf = ay as f64;

    // A vertical bar leaves the icon outside the work area horizontally, so the
    // card goes beside the bar and centres on the icon vertically. A horizontal
    // bar is the reverse. Comparing the icon against the area bounds reads both
    // shapes without asking the shell which one it is running.
    let clamp_x = |value: f64| value.clamp(min_x, (max_x - card_w_px).max(min_x));
    let clamp_y = |value: f64| value.clamp(min_y, (max_y - card_h_px).max(min_y));
    let card_x = clamp_x(if axf < min_x {
        axf + gap
    } else if axf >= max_x {
        axf - card_w_px - gap
    } else {
        axf - card_w_px / 2.0
    });
    let card_y = clamp_y(if ayf < min_y {
        min_y + gap
    } else if ayf >= max_y {
        ayf - card_h_px - gap
    } else {
        ayf - card_h_px / 2.0
    });

    let space_left = card_x - min_x;
    let space_right = max_x - (card_x + card_w_px);
    // One side holds the whole reserved slot and the other does not: take the
    // one that does. When neither holds it, open toward the screen center from
    // the half the tray icon sits in, the same tie the sibling trays break.
    let opens_right = if reserve_px <= 0.0 || (space_left >= reserve_px && space_right < reserve_px)
    {
        false
    } else if space_right >= reserve_px && space_left < reserve_px {
        true
    } else {
        axf < (min_x + max_x) / 2.0
    };

    // Align the taller reserved canvas from the half of the screen the tray
    // icon sits in, so the flyout area extends toward the center instead of off
    // the edge the card is parked against.
    let vertical_align = if ayf < (min_y + max_y) / 2.0 {
        "top"
    } else {
        "bottom"
    };

    // Cap the height to the room between the card's anchored edge and the work
    // area edge (and the work area itself on a very short screen). The window
    // still stays pinned to the card's edge, so the card keeps its seat and the
    // taller flyout scrolls inside the capped stage.
    let work_w = (max_x - min_x).max(1.0);
    let work_h = (max_y - min_y).max(1.0);
    let room_to_edge = if vertical_align == "top" {
        (max_y - card_y).max(0.0)
    } else {
        (card_y + card_h_px - min_y).max(0.0)
    };
    let content_h = natural_content_h.min(room_to_edge.min(work_h)).max(1.0);
    let canvas_h_px = (content_h + 2.0 * frame).round().max(1.0);

    let side_room = if opens_right { space_right } else { space_left };
    let narrow = reserve_px > 0.0 && side_room < reserve_px;

    let (x, width_px, card_left, flyout_left, flyout_max_width) = if narrow {
        /* The work area cannot hold card + slot side by side. Keep the card at
        its seat, clamp the flyout width to the stage if even it alone does
        not fit, and lay the flyout over the card at the screen-side edge so
        it stays fully inside the window. */
        let stage_max_w = (work_w - 2.0 * frame).max(card_w_px).max(1.0);
        let flyout_w = flyout_w_px.min(stage_max_w).max(1.0);
        let max_flyout_x = (max_x - flyout_w).max(min_x);
        let preferred_x = if opens_right {
            card_x + card_w_px + gap
        } else {
            card_x - gap - flyout_w
        };
        let flyout_x = preferred_x.clamp(min_x, max_flyout_x);
        let content_left = card_x.min(flyout_x);
        let content_right = (card_x + card_w_px).max(flyout_x + flyout_w);
        let window_x = content_left - frame;
        let window_w = (content_right - content_left + 2.0 * frame)
            .round()
            .max(card_w_px + 2.0 * frame)
            .max(1.0);
        let card_left = ((card_x - window_x) / scale - TRAY_MENU_SHADOW_PAD).max(0.0);
        let flyout_left = ((flyout_x - window_x) / scale - TRAY_MENU_SHADOW_PAD).max(0.0);
        (window_x, window_w, card_left, flyout_left, flyout_w / scale)
    } else {
        // The card is on the right when the flyout opens left, so the window
        // starts one reserved slot earlier; otherwise it starts at the card.
        let window_x = if opens_right {
            card_x - frame
        } else {
            card_x - frame - reserve_px
        };
        (window_x, canvas_w_px, 0.0, 0.0, flyout_w_px / scale)
    };

    // Bottom-aligned canvases are pinned to the card's bottom edge, so the
    // reserved space a taller flyout needs grows upward and cannot push the
    // card off the bottom of the screen. Top-aligned canvases mirror that.
    let y = if vertical_align == "top" {
        card_y - frame
    } else {
        card_y + card_h_px + frame - canvas_h_px
    };

    TrayMenuGeometry {
        x,
        y,
        width_px,
        height_px: canvas_h_px,
        placement: TrayMenuPlacement {
            opens_right,
            vertical_align,
            narrow,
            card_left,
            flyout_left,
            flyout_max_width,
            content_max_height: content_h / scale,
        },
    }
}

/// Places the menu against the tray and reports where its flyouts sit.
fn position_panel_tray_corner(
    window: &WebviewWindow,
    canvas_w: f64,
    canvas_h: f64,
    card_w: f64,
    card_h: f64,
) -> TrayMenuPlacement {
    let app = window.app_handle();
    let anchor = app
        .try_state::<AppState>()
        .and_then(|state| *state.tray_menu_anchor.lock());

    let monitor = anchor
        .and_then(|(x, y)| app.monitor_from_point(x as f64, y as f64).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten());

    let (work_area, scale) = match monitor {
        Some(monitor) => {
            let area = monitor.work_area();
            (
                (
                    area.position.x as f64,
                    area.position.y as f64,
                    area.position.x as f64 + area.size.width as f64,
                    area.position.y as f64 + area.size.height as f64,
                ),
                monitor.scale_factor(),
            )
        }
        None => ((0.0, 0.0, 1920.0, 1080.0), 1.0),
    };

    let geometry = tray_menu_geometry(work_area, scale, anchor, canvas_w, canvas_h, card_w, card_h);
    apply_panel_window_rect(
        window,
        geometry.x.round() as i32,
        geometry.y.round() as i32,
        geometry.width_px as u32,
        geometry.height_px as u32,
    );
    geometry.placement
}

fn position_panel_center(window: &WebviewWindow, width: f64, height: f64) {
    let monitor = window
        .app_handle()
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten());

    let (area_x, area_y, area_w, area_h, scale) = match monitor {
        Some(monitor) => {
            let area = monitor.work_area();
            (
                area.position.x as f64,
                area.position.y as f64,
                area.size.width as f64,
                area.size.height as f64,
                monitor.scale_factor(),
            )
        }
        None => (0.0, 0.0, 1920.0, 1080.0, 1.0),
    };

    let physical_width = width * scale;
    let physical_height = height * scale;
    let x = area_x + ((area_w - physical_width) / 2.0).max(0.0);
    let y = area_y + ((area_h - physical_height) / 2.0).max(0.0);

    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

/// Suppresses the Windows 11 DWM border and 8px corner mask/shadow so the
/// CSS rounded card renders cleanly on a transparent borderless window.
fn suppress_window_chrome(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
            DWMWINDOWATTRIBUTE,
        };
        let hwnd = HWND(handle.0 as _);
        let corner_pref = DWMWCP_DONOTROUND.0 as u32;
        // DWMWA_BORDER_COLOR (34) = DWMWA_COLOR_NONE suppresses the active/inactive border line.
        let color_none: u32 = 0xFFFFFFFE;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const _ as *const _,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWINDOWATTRIBUTE(34),
                &color_none as *const _ as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}

fn tray_pin_tip_monitor(app: &AppHandle, window: &WebviewWindow) -> Option<tauri::Monitor> {
    use tauri::{Position, Size};
    let anchor = app
        .tray_by_id("main")
        .and_then(|tray| tray.rect().ok().flatten())
        .and_then(|rect| match (rect.position, rect.size) {
            (Position::Physical(p), Size::Physical(s)) => {
                Some((p.x + s.width as i32 / 2, p.y + s.height as i32 / 2))
            }
            (Position::Logical(p), Size::Logical(s)) => Some((
                (p.x + s.width / 2.0).round() as i32,
                (p.y + s.height / 2.0).round() as i32,
            )),
            _ => None,
        })
        .or_else(|| {
            app.cursor_position()
                .ok()
                .map(|p| (p.x.round() as i32, p.y.round() as i32))
        });
    anchor
        .and_then(|(x, y)| app.monitor_from_point(x as f64, y as f64).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
}

fn position_tray_pin_tip(window: &WebviewWindow, logical_height: f64) {
    let clamped_h = if logical_height.is_finite() {
        logical_height.clamp(120.0, 560.0)
    } else {
        TRAY_PIN_TIP_HEIGHT
    };
    let monitor = tray_pin_tip_monitor(window.app_handle(), window);
    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        let area = monitor.work_area();
        let w_px = (TRAY_PIN_TIP_WIDTH * scale).round() as i32;
        let h_px = (clamped_h * scale).round() as i32;
        /* No extra margin: the card already keeps 44 px of transparent bleed
        inside the window, so the visible edge lands next to the taskbar. */
        let x = area.position.x + area.size.width as i32 - w_px;
        let y = area.position.y + area.size.height as i32 - h_px;
        let _ = window.set_size(PhysicalSize::new(w_px.max(1) as u32, h_px.max(1) as u32));
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

fn should_show_automatic_tray_pin_tip(app: &AppHandle) -> bool {
    app.try_state::<AppState>()
        .map(|state| {
            let settings = state.settings_snapshot();
            settings.onboarding_done && !settings.has_seen_tray_pin_tip
        })
        .unwrap_or(false)
}

fn schedule_tray_pin_tip_automatically(app: &AppHandle, delay_ms: u64) {
    if !should_show_automatic_tray_pin_tip(app) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        if should_show_automatic_tray_pin_tip(&app) {
            show_tray_pin_tip_window(&app, true);
        }
    });
}

/// Shows the tip without taking focus away from the app the user is using.
fn reveal_tray_pin_tip(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        let hwnd = HWND(handle.0 as _);
        unsafe {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }
        return;
    }
    let _ = window.show();
}

/// The tip is revealed through Win32 so showing it never steals focus. Tauri's
/// own VISIBLE flag therefore stays false, and `window.hide()` becomes a no-op
/// (tao's apply_diff returns early when nothing changed). Hide it through the
/// same Win32 path so the buttons actually dismiss the window.
fn conceal_tray_pin_tip(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
        let hwnd = HWND(handle.0 as _);
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
        return;
    }
    let _ = window.hide();
}

/// The window keeps 44 px of transparent bleed for the card shadow. Windows
/// hit-tests the whole window, so the bleed would block the tray icons below
/// the card. Watch the cursor while the tip is visible: inside the card the
/// tip takes the mouse, outside clicks pass through to the windows below.
/// Toggles click-through directly on the window style. Tauri's own
/// `set_ignore_cursor_events` goes through Tao's window flags, and applying a
/// flag diff on a window that was revealed with SW_SHOWNOACTIVATE (so Tao still
/// believes it is hidden) calls ShowWindow(SW_HIDE): the tip vanished as soon
/// as the pointer entered the card.
#[cfg(target_os = "windows")]
fn set_tray_pin_tip_click_through(hwnd_raw: isize, ignore: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, GWL_EXSTYLE, WS_EX_LAYERED, WS_EX_TRANSPARENT,
    };
    unsafe {
        let hwnd = HWND(hwnd_raw as _);
        let current = GetWindowLongW(hwnd, GWL_EXSTYLE);
        let mask = WS_EX_TRANSPARENT.0 as i32 | WS_EX_LAYERED.0 as i32;
        let next = if ignore { current | mask } else { current & !mask };
        if next != current {
            SetWindowLongW(hwnd, GWL_EXSTYLE, next);
        }
    }
}

#[cfg(target_os = "windows")]
fn start_tray_pin_tip_hover_watch(win: &WebviewWindow) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetWindowRect, IsWindow, IsWindowVisible,
    };
    static PIN_TIP_HOVER_GEN: AtomicU64 = AtomicU64::new(0);
    let Ok(hwnd) = win.hwnd() else { return };
    let hwnd_raw = hwnd.0 as isize;
    let pad = (44.0 * win.scale_factor().unwrap_or(1.0)).round() as i32;
    let generation = PIN_TIP_HOVER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    set_tray_pin_tip_click_through(hwnd_raw, true);
    std::thread::spawn(move || {
        let mut interactive = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));
            if PIN_TIP_HOVER_GEN.load(Ordering::SeqCst) != generation {
                break;
            }
            let hwnd = HWND(hwnd_raw as _);
            let inside = unsafe {
                if !IsWindow(Some(hwnd)).as_bool() {
                    break;
                }
                if !IsWindowVisible(hwnd).as_bool() {
                    continue;
                }
                let mut rect = RECT::default();
                let mut pt = POINT::default();
                if GetWindowRect(hwnd, &mut rect).is_err() || GetCursorPos(&mut pt).is_err() {
                    continue;
                }
                pt.x >= rect.left + pad
                    && pt.x <= rect.right - pad
                    && pt.y >= rect.top + pad
                    && pt.y <= rect.bottom - pad
            };
            if inside == interactive {
                continue;
            }
            interactive = inside;
            set_tray_pin_tip_click_through(hwnd_raw, !inside);
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_tray_pin_tip_hover_watch(_win: &tauri::WebviewWindow) {}

pub(crate) fn show_tray_pin_tip_window(app: &AppHandle, automatic: bool) {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, automatic);
        return;
    }
    #[cfg(target_os = "windows")]
    {
        if automatic && !should_show_automatic_tray_pin_tip(app) {
            return;
        }
        TRAY_PIN_TIP_AUTOMATIC.store(automatic, Ordering::Release);
        let Some(window) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) else {
            log::error!("show_tray_pin_tip: window {TRAY_PIN_TIP_WINDOW} not found");
            return;
        };
        suppress_window_chrome(&window);
        let _ = app.emit_to(
            TRAY_PIN_TIP_WINDOW,
            "tray-pin-tip-state",
            serde_json::json!({ "automatic": automatic }),
        );
        position_tray_pin_tip(&window, TRAY_PIN_TIP_HEIGHT);
        start_tray_pin_tip_hover_watch(&window);
        reveal_tray_pin_tip(&window);
    }
}

#[tauri::command]
fn tray_pin_tip_automatic() -> bool {
    TRAY_PIN_TIP_AUTOMATIC.load(Ordering::Acquire)
}

/// True Win32 visibility of the popup window. The reveal uses SW_SHOWNOACTIVATE
/// so Tauri's own VISIBLE flag stays false, which makes `window.is_visible()`
/// unusable for diagnosing whether the tip is actually on screen.
#[tauri::command]
fn tray_pin_tip_is_visible(app: AppHandle) -> bool {
    let Some(window) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) else {
        return false;
    };
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
        let hwnd = HWND(handle.0 as _);
        return unsafe { IsWindowVisible(hwnd).as_bool() };
    }
    window.is_visible().unwrap_or(false)
}

#[tauri::command]
fn resize_tray_pin_tip(app: AppHandle, height: f64) {
    if let Some(window) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) {
        position_tray_pin_tip(&window, height);
    }
}

#[tauri::command]
fn hide_tray_pin_tip(app: AppHandle) {
    if let Some(window) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) {
        conceal_tray_pin_tip(&window);
    }
}

#[tauri::command]
fn open_tray_pin_settings(app: AppHandle) {
    if let Some(window) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) {
        conceal_tray_pin_tip(&window);
    }
    #[cfg(target_os = "windows")]
    {
        windows_notification_area::open_icon_settings();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = tauri_plugin_opener::OpenerExt::opener(&app)
            .open_url("ms-settings:taskbar", None::<&str>);
    }
}

#[tauri::command]
async fn mark_tray_pin_tip_seen(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<()> {
    let next = {
        let mut guard = state.settings.lock();
        if guard.has_seen_tray_pin_tip {
            return Ok(());
        }
        let mut next = guard.clone();
        next.has_seen_tray_pin_tip = true;
        state.db.save_settings(&next)?;
        *guard = next.clone();
        next
    };
    let _ = app.emit("settings-changed", &next);
    Ok(())
}

/// Manual entry from the Help menu: closes the panel or tray menu and opens
/// the tip as a standalone window with focus, without the dismissal checkbox.
#[tauri::command]
fn show_tray_pin_tip(app: AppHandle) {
    let was_open = if let Some(state) = app.try_state::<AppState>() {
        let was = {
            let mut open = state.tray_menu_open.lock();
            let was = *open;
            *open = false;
            was
        };
        state.tray_menu_pending_show.store(false, Ordering::SeqCst);
        was
    } else {
        false
    };
    if let Some(panel) = app.get_webview_window(MAIN_WINDOW) {
        conceal_panel(&panel);
    }
    if was_open {
        let _ = app.emit("tray-menu-hide", ());
    }
    show_tray_pin_tip_window(&app, false);
}

/// Shows the panel above other windows.
///
/// The window is not created always-on-top any more. Holding that flag for the
/// whole process made the panel topmost even while hidden, and it left no way
/// to tell a pinned panel from a merely visible one. Elevating right before
/// each show gives the same experience (the panel always appears over the app
/// it read) without the window owning z-order while nobody can see it.
fn reveal_panel(window: &WebviewWindow) {
    let _ = window.set_always_on_top(true);
    let _ = window.show();
}

/// Hides the panel and gives back its z-order, so a window nobody can see is
/// not holding itself above every other application.
fn conceal_panel(window: &WebviewWindow) {
    let _ = window.hide();
    let _ = window.set_always_on_top(false);
}

/// Show the panel and tell the frontend which mode to run.
pub(crate) fn show_panel(app: &AppHandle, mode: &str) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        log::error!("show_panel: window {MAIN_WINDOW} not found");
        return;
    };
    log::info!("show_panel: mode={mode}");
    // Pre-size on the logical scale so the first frame is not a sliver. The
    // frontend asks for the real size once it knows which view it renders.
    if mode == "onboarding" {
        position_panel_center(&window, 460.0, 540.0);
    } else {
        let _ = window.set_size(tauri::LogicalSize::new(420.0, 300.0));
        position_panel(&window, 420.0, 300.0);
    }
    reveal_panel(&window);
    let _ = window.set_focus();
    let _ = window.emit("panel-mode", mode);
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------

/// Tray tooltip follows the suite format: the app name, then the primary
/// (lookup) global shortcut. No state is carried here; the pin state and the
/// update badge live in the tray menu itself. Capped at 63 characters with an
/// ellipsis so a long accelerator never truncates in the shell.
fn clamp_tray_tooltip(text: String) -> String {
    if text.chars().count() > 63 {
        format!("{}…", text.chars().take(62).collect::<String>())
    } else {
        text
    }
}

pub fn format_tray_tooltip(shortcut: Option<&str>) -> String {
    let clean = shortcut.unwrap_or("").trim();
    let text = if clean.is_empty() {
        "CyberWords".to_string()
    } else {
        format!("CyberWords · {clean}")
    };
    clamp_tray_tooltip(text)
}

/// Builds the tray icon.
///
/// The menu itself is HTML inside the panel, so the tray carries no native
/// menu at all: a native menu cannot match the suite card, cannot show a
/// highlighted pin state or a coloured update badge, and on Windows it ignores
/// the app's theme tokens. Both mouse buttons open the panel's own menu view,
/// which is one surface to keep translated, themed and positioned.
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let initial_shortcut = app
        .try_state::<AppState>()
        .map(|state| state.settings_snapshot().lookup_shortcut);
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip(format_tray_tooltip(initial_shortcut.as_deref()))
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| match event {
            // Left click keeps the quick lookup it always had; right click is
            // the menu, which is what a Windows tray icon is expected to do.
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => show_panel(tray.app_handle(), "search"),
            TrayIconEvent::Click {
                button: MouseButton::Right,
                button_state: MouseButtonState::Up,
                ..
            } => {
                // open_tray_menu_window is the only path that shows the panel
                // here: showing it first would paint it without z-order and
                // then elevate it, which flickers the menu behind other apps.
                if let Err(error) = open_tray_menu_window(tray.app_handle()) {
                    log::warn!("tray menu: could not open: {error}");
                }
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        #[cfg(debug_assertions)]
        let icon = dev_tray_badge::apply(icon);
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

/// Tells an open tray menu that its state changed, so the update row or the
/// labels refresh without reopening it. The menu asks for the full state on
/// mount and after every change, so this carries no payload.
pub(crate) fn notify_tray_menu(app: &AppHandle) {
    let _ = app.emit("tray-menu-changed", ());
}

pub(crate) fn open_tray_menu_window(app: &AppHandle) -> tauri::Result<()> {
    let fallback_sizes = (
        TRAY_MENU_CARD_WIDTH + TRAY_MENU_FLYOUT_EXTRA_WIDTH + 2.0 * TRAY_MENU_SHADOW_PAD,
        TRAY_MENU_CANVAS_EST_HEIGHT,
        TRAY_MENU_CARD_WIDTH,
        TRAY_MENU_CARD_EST_HEIGHT,
    );
    let sizes = if let Some(state) = app.try_state::<AppState>() {
        *state.tray_menu_open.lock() = true;
        *state.tray_menu_opened_at.lock() = Some(std::time::Instant::now());
        // Read the rectangle once, here, while the click that opened the menu is
        // the freshest thing in the shell. Every later pass reuses this point.
        *state.tray_menu_anchor.lock() = read_tray_anchor(app);
        (*state.tray_menu_sizes.lock()).unwrap_or(fallback_sizes)
    } else {
        fallback_sizes
    };
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Err(tauri::Error::WindowNotFound);
    };
    suppress_window_transitions(&window);
    let (canvas_w, canvas_h, card_w, card_h) = sizes;
    let _ = position_panel_tray_corner(&window, canvas_w, canvas_h, card_w, card_h);
    if let Some(state) = app.try_state::<AppState>() {
        state.tray_menu_pending_show.store(true, Ordering::SeqCst);
    }
    let _ = window.emit("panel-mode", "tray-menu");
    let _ = window.emit("tray-menu-open", ());
    // The page reports its measured canvas within a frame and the placement
    // command reveals the window then, so the first frame shown has the final
    // geometry. Reveal anyway if that report never arrives, so a broken
    // measurement cannot leave the menu invisible.
    let fallback_app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(350));
        if let Some(state) = fallback_app.try_state::<AppState>() {
            let open = *state.tray_menu_open.lock();
            let pending = state.tray_menu_pending_show.swap(false, Ordering::SeqCst);
            if open && pending {
                if let Some(window) = fallback_app.get_webview_window(MAIN_WINDOW) {
                    reveal_panel(&window);
                    let _ = window.set_focus();
                }
            }
        }
    });
    Ok(())
}

/// Capture the word under the pointer and open the panel with it.
fn trigger_capture(app: &AppHandle) {
    // Read the option before spawning: the capture thread must use the value
    // that was active when the user pressed the shortcut, and a settings lock
    // must never be held during the capture itself.
    let allow_clipboard = app
        .try_state::<AppState>()
        .is_some_and(|state| state.settings_snapshot().clipboard_selection_enabled);
    // Do the capture on a blocking thread: UIA calls can take tens of
    // milliseconds and must not stall the async runtime.
    let handle = app.clone();
    std::thread::spawn(move || {
        // A selection in the focused control wins over the word under the
        // pointer, but only when it says more than one word (`selected_text`
        // decides). Selecting a phrase and pressing the lookup hotkey is the
        // sentence gesture, and it needs no shortcut of its own. This runs
        // before the panel takes focus, so the focused control is still the
        // one the user selected in.
        let captured = {
            let selected = capture::selection_at(allow_clipboard);
            if selected.word.is_empty() {
                let (x, y) = capture::cursor_position();
                let captured = capture::capture_at(x, y);
                log::info!(
                    "capture at ({x},{y}): word_len={} source={:?} {}ms process={}",
                    captured.word.chars().count(),
                    captured.source,
                    captured.elapsed_ms,
                    captured.process
                );
                captured
            } else {
                log::info!(
                    "selection capture: len={} source={:?} {}ms process={}",
                    selected.word.chars().count(),
                    selected.source,
                    selected.elapsed_ms,
                    selected.process
                );
                selected
            }
        };
        if captured.word.is_empty() {
            // Still surface the panel: a silent failure looks like a
            // dead hotkey. The frontend explains what happened and offers
            // the search field instead.
            let _ = handle.emit("capture-failed", ());
            show_panel(&handle, "search");
            return;
        }
        // Publish the capture before showing the panel. Delivery goes through
        // this slot only: a freshly created webview reads it on mount and an
        // already-open one drains it on the panel-mode event, so the capture is
        // accepted exactly once.
        if let Some(state) = handle.try_state::<AppState>() {
            *state.pending_capture.lock() = Some(captured.clone());
        }
        show_panel(&handle, "lookup");
    });
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

/// Opens a WebView2 remote debugging port in development builds only.
///
/// This lets a session drive the webview (invoke a command, inspect a view,
/// read a computed style) without depending on a human click. The packaged
/// release never has it: `debug_assertions` is off there, and an open remote
/// debugging port is an attack surface nobody should ship.
///
/// WebView2 reads `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` itself. Using that
/// variable instead of Tauri's `additional_browser_args` keeps wry's default
/// `--disable-features` list intact; the Tauri option replaces that list, and
/// dropping `msWebOOUI`/`msPdfOOUI` would change how the panel's own webview
/// behaves.
#[cfg(debug_assertions)]
fn enable_dev_remote_debugging() {
    // The test hook passes its own arguments through the window config; an
    // environment variable pointing at another port would compete with it.
    if test_webview2_args().is_some() {
        log::info!("devtools: test arguments supplied through the window config");
        return;
    }
    // Loopback only: the browser side binds 127.0.0.1, not 0.0.0.0.
    const DEBUG_ARG: &str = "--remote-debugging-port=9222";

    match std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        Ok(existing) if existing.contains("remote-debugging-port") => {
            log::info!("devtools: keeping the debugging port from the environment");
        }
        Ok(existing) if !existing.trim().is_empty() => {
            std::env::set_var(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                format!("{existing} {DEBUG_ARG}"),
            );
            log::info!("devtools: remote debugging on 127.0.0.1:9222");
        }
        _ => {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", DEBUG_ARG);
            log::info!("devtools: remote debugging on 127.0.0.1:9222");
        }
    }
}

/// The release build has no debugging port. Keeping the call site identical
/// means `run_app` needs no `cfg` of its own.
#[cfg(not(debug_assertions))]
fn enable_dev_remote_debugging() {}

/// wry's own default WebView2 arguments.
///
/// `additional_browser_args` replaces them instead of appending, so the test
/// hook restores them before adding its own flags.
#[cfg(debug_assertions)]
const WRY_WEBVIEW2_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Extra WebView2 arguments for a test run, from `CYBERWORDS_TEST_WEBVIEW2_ARGS`.
///
/// WebView2 reads `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` on its own, but a
/// hosted GitHub runner starts the browser without the debugging port even
/// though the variable reaches this process. Passing the flags through the
/// window config is the same core API, so the debug build accepts them here as
/// an explicit opt-in. Release builds ignore the variable entirely.
#[cfg(debug_assertions)]
fn test_webview2_args() -> Option<String> {
    let value = std::env::var_os("CYBERWORDS_TEST_WEBVIEW2_ARGS")?;
    let text = value.to_string_lossy();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(format!("{WRY_WEBVIEW2_DEFAULT_ARGS} {trimmed}"))
}

pub fn run_app() {
    enable_dev_remote_debugging();
    // Tauri creates the panel declared in tauri.conf.json itself. Stamp the
    // test arguments into that config so it opens with the hook's browser
    // arguments; WebView2 refuses a profile whose windows differ.
    let mut context = tauri::generate_context!();
    #[cfg(debug_assertions)]
    if let Some(args) = test_webview2_args() {
        for window in context.config_mut().app.windows.iter_mut() {
            window.additional_browser_args = Some(args.clone());
        }
    }
    let runner = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                // The builder ships with default targets; adding one without
                // clearing them logs every line twice.
                .clear_targets()
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::LogDir { file_name: None },
                ))
                // A panel this small has no console; the file is the only
                // way to diagnose a capture or shortcut problem after the fact.
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // Registered here even though the panel drives it through the commands
        // below: the plugin owns the manifest fetch, the signature check and the
        // installer launch, and none of that works unless it is initialised.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::UpdaterState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // A second launch just surfaces the existing panel.
            show_panel(app, "search");
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        return;
                    }
                    let state = app.state::<AppState>();
                    let settings = state.settings_snapshot();
                    // The plugin reports "shift+control+KeyD" while settings
                    // hold "Ctrl+Shift+D"; both are folded to one form or the
                    // comparison silently never matches.
                    let triggered = shortcuts::normalize_accelerator(&shortcut.to_string());
                    let lookup_key = shortcuts::normalize_accelerator(&settings.lookup_shortcut);
                    let search_key = shortcuts::normalize_accelerator(&settings.search_shortcut);
                    log::info!("shortcut fired: {triggered} (lookup={lookup_key})");
                    if triggered == lookup_key {
                        trigger_capture(app);
                    } else if triggered == search_key {
                        show_panel(app, "search");
                    }
                })
                .build(),
        )
        .setup(|app| {
            let db_path = database::data_dir()?.join("cyberwords.db");
            let db = Database::open(&db_path)?;
            let settings = db.load_settings()?;
            // The pin starts from the saved preference, so a user who asked for
            // a pinned panel never sees it close on the first click away.
            // A recorded pin wins on a restart, including a recorded `false`:
            // a user who unpinned the panel yesterday should not have it
            // resurrected by `pin_by_default`. Only a profile that never chose
            // one falls back to that preference.
            let pinned_by_default = settings.pinned.unwrap_or(settings.pin_by_default);

            app.manage(AppState {
                lookup: LookupService::new(db.clone()),
                db,
                settings: parking_lot::Mutex::new(settings.clone()),
                pending_capture: parking_lot::Mutex::new(None),
                pending_onboarding: parking_lot::Mutex::new(!settings.onboarding_done),
                pinned: parking_lot::Mutex::new(pinned_by_default),
                tray_menu_open: parking_lot::Mutex::new(false),
                tray_menu_opened_at: parking_lot::Mutex::new(None),
                tray_menu_anchor: parking_lot::Mutex::new(None),
                tray_menu_sizes: parking_lot::Mutex::new(None),
                tray_menu_pending_show: AtomicBool::new(false),
                shortcut_report: parking_lot::Mutex::new(shortcuts::ShortcutReport::default()),
            });

            // Tauri creates the configured windows before this hook runs, so a
            // webview invoking `get_settings` on mount could beat `.manage()`
            // and fail with "state not managed". The windows are marked
            // `create: false` in tauri.conf.json and built here, after the
            // shared state exists.
            let window_configs = app.config().app.windows.clone();
            for config in window_configs {
                tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.build()?;
            }

            let report = shortcuts::register_all(app.handle(), &settings);
            *app.state::<AppState>().shortcut_report.lock() = report;

            // Hide the panel when it loses focus, the same rule CyberPaste uses:
            // a pinned panel stays open, and a short grace lets the webview's own
            // activation settle before deciding the user really left.
            if let Some(panel) = app.get_webview_window(MAIN_WINDOW) {
                let panel_events = panel.clone();
                let app_events = app.handle().clone();
                panel.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        let app = app_events.clone();
                        let panel = panel_events.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(90));
                            if panel.is_focused().unwrap_or(false) {
                                return;
                            }
                            let (hide_on_blur, pinned, menu_open, menu_settling) = app
                                .try_state::<AppState>()
                                .map(|state| {
                                    let settling = state
                                        .tray_menu_opened_at
                                        .lock()
                                        .map(|opened| {
                                            opened.elapsed() < std::time::Duration::from_millis(400)
                                        })
                                        .unwrap_or(false);
                                    (
                                        state.settings.lock().hide_on_blur,
                                        *state.pinned.lock(),
                                        *state.tray_menu_open.lock(),
                                        settling,
                                    )
                                })
                                .unwrap_or((true, false, false, false));

                            // An open menu ignores the hide-on-blur preference:
                            // a tray menu is transient by nature and closes when
                            // focus leaves, whether or not the panel behind it
                            // was set to stay open.
                            if menu_open {
                                if !menu_settling {
                                    conceal_panel(&panel);
                                    if let Some(state) = app.try_state::<AppState>() {
                                        *state.tray_menu_open.lock() = false;
                                        state.tray_menu_pending_show.store(false, Ordering::SeqCst);
                                    }
                                    let _ = app.emit("tray-menu-hide", ());
                                }
                                return;
                            }
                            if hide_on_blur && !pinned {
                                conceal_panel(&panel);
                            }
                        });
                    }
                });
            }

            // The click hook is installed once and then toggled through
            // settings, so enabling or disabling it never needs a restart.
            let click_app = app.handle().clone();
            if let Err(error) = click_capture::install(move |click| {
                let handle = click_app.clone();
                std::thread::spawn(move || {
                    let captured = capture::capture_at(click.x, click.y);
                    log::info!(
                        "click capture ({} click) at ({},{}): word_len={} source={:?}",
                        click.modifier,
                        click.x,
                        click.y,
                        captured.word.chars().count(),
                        captured.source
                    );
                    if captured.word.is_empty() {
                        return;
                    }
                    if let Some(state) = handle.try_state::<AppState>() {
                        *state.pending_capture.lock() = Some(captured.clone());
                    }
                    show_panel(&handle, "lookup");
                });
            }) {
                log::warn!("click capture unavailable: {error}");
            }
            click_capture::set_enabled(
                settings.shift_click_enabled,
                click_capture::ClickModifier::parse(&settings.shift_click_modifier),
                click_capture::ClickButton::parse(&settings.shift_click_button),
            );
            log::info!(
                "startup: lookup={} search={} db={}",
                settings.lookup_shortcut,
                settings.search_shortcut,
                db_path.display()
            );
            build_tray(app.handle())?;

            if let Some(main_win) = app.get_webview_window(MAIN_WINDOW) {
                suppress_window_chrome(&main_win);
            }
            if let Some(pin_win) = app.get_webview_window(TRAY_PIN_TIP_WINDOW) {
                suppress_window_chrome(&pin_win);
            }

            if !settings.onboarding_done {
                let onb_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(450)).await;
                    show_panel(&onb_handle, "onboarding");
                });
            }

            if settings.onboarding_done && !settings.has_seen_tray_pin_tip {
                schedule_tray_pin_tip_automatically(app.handle(), 2000);
            }

            // The check runs after the window and the tray exist, and it never
            // opens anything: a background result only changes the tray label.
            let update_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                updater::run_background_check(update_handle).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            get_shortcut_report,
            save_settings,
            lookup_word,
            get_history,
            set_history_saved,
            delete_history_row,
            clear_history,
            clear_cache,
            copy_to_clipboard,
            read_clipboard,
            profiles_path,
            hide_panel,
            set_panel_pinned,
            show_tray_menu,
            tray_menu_state,
            close_tray_menu,
            quit_app,
            place_panel,
            place_panel_tray_corner,
            place_panel_center,
            take_pending_capture,
            take_pending_onboarding,
            tray_pin_tip_automatic,
            tray_pin_tip_is_visible,
            resize_tray_pin_tip,
            hide_tray_pin_tip,
            open_tray_pin_settings,
            mark_tray_pin_tip_seen,
            show_tray_pin_tip,
            pronounce,
            select_source_word,
            updater::check_for_updates,
            updater::get_update_status,
            updater::download_update,
            updater::cancel_update_download,
            updater::install_update,
            updater::skip_update,
            updater::open_update_notice,
            updater::open_release_page,
            about::open_about_link,
            about::is_portable_build,
            github_star::star_repository,
        ]);
    if let Err(error) = runner.run(context) {
        log::error!("CyberWords failed to run: {error}");
        eprintln!("CyberWords failed to run: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        clamp_history_query, format_tray_tooltip, languages, sanitize_panel_size,
        sanitize_tray_size, SettingsUpdate, PANEL_MAX_SIZE, PANEL_MIN_HEIGHT, PANEL_MIN_WIDTH,
    };
    use crate::database::Settings;

    /// A language that reached the picker but not the generated list would
    /// never be selected for its own system locale.
    #[test]
    fn every_shipped_language_resolves_to_itself() {
        for code in languages::LANGUAGES {
            assert_eq!(languages::resolve_locale(code), *code);
            assert!(
                !code.trim().is_empty(),
                "a shipped language has an empty code"
            );
        }
    }

    /// A regional locale must still select its language, and a locale the app
    /// does not ship must fall back instead of leaving the UI without text.
    #[test]
    fn locales_resolve_against_the_registry() {
        assert_eq!(languages::resolve_locale("de-DE"), "de");
        assert_eq!(languages::resolve_locale("de_AT"), "de");
        assert_eq!(languages::resolve_locale("pt-BR"), "pt");
        assert_eq!(languages::resolve_locale("fr"), "fr");
        assert_eq!(
            languages::resolve_locale("ja-JP"),
            languages::DEFAULT_LANGUAGE
        );
        assert_eq!(languages::resolve_locale(""), languages::DEFAULT_LANGUAGE);
    }

    /// The default language must be one of the shipped codes, or the fallback
    /// above would return something the UI cannot render.
    #[test]
    fn the_default_language_is_shipped() {
        assert!(
            languages::LANGUAGES.contains(&languages::DEFAULT_LANGUAGE),
            "the default language is missing from the generated list"
        );
    }

    /// The tray tooltip names the app first and carries the primary lookup
    /// shortcut after the middle dot, following the suite format.
    #[test]
    fn tray_tooltip_uses_the_suite_format() {
        assert_eq!(
            format_tray_tooltip(Some("Alt+Shift+D")),
            "CyberWords · Alt+Shift+D"
        );
    }

    /// Without a shortcut the tooltip is the bare name; a long accelerator is
    /// capped at 63 characters with an ellipsis instead of being cut silently.
    #[test]
    fn tray_tooltip_without_shortcut_is_the_app_name() {
        assert_eq!(format_tray_tooltip(None), "CyberWords");
        assert_eq!(format_tray_tooltip(Some("")), "CyberWords");
        assert_eq!(format_tray_tooltip(Some("   ")), "CyberWords");
        let long = format_tray_tooltip(Some(
            "Ctrl+Alt+Shift+Super+Meta+Win+Hyper+Command+Option+Shift+KeyX",
        ));
        assert!(
            long.chars().count() <= 63,
            "tooltip exceeds 63 chars: {long}"
        );
        assert!(
            long.ends_with('…'),
            "long tooltip must end with an ellipsis: {long}"
        );
    }

    /// A partial patch from Settings leaves the fields Rust commands own
    /// untouched, so a stale copy of them cannot be sent back at all.
    #[test]
    fn a_partial_settings_update_keeps_backend_owned_fields() {
        let mut settings = Settings {
            pinned: Some(true),
            skipped_update_version: "0.4.0".into(),
            has_seen_tray_pin_tip: true,
            theme: "gray".into(),
            ..Default::default()
        };
        let update: SettingsUpdate = serde_json::from_value(serde_json::json!({
            "theme": "light",
            "onboarding_done": false
        }))
        .unwrap();

        update.apply(&mut settings);

        assert_eq!(settings.theme, "light");
        assert!(!settings.onboarding_done);
        assert_eq!(settings.pinned, Some(true));
        assert_eq!(settings.skipped_update_version, "0.4.0");
        assert!(settings.has_seen_tray_pin_tip);
    }

    /// Tooling and tests may still send a backend-owned field explicitly; a
    /// full object from the E2E harness seeds those values through this path.
    #[test]
    fn an_explicit_backend_owned_field_in_the_update_is_applied() {
        let mut settings = Settings {
            has_seen_tray_pin_tip: true,
            skipped_update_version: "0.4.0".into(),
            ..Default::default()
        };
        let update: SettingsUpdate = serde_json::from_value(serde_json::json!({
            "has_seen_tray_pin_tip": false,
            "skipped_update_version": ""
        }))
        .unwrap();

        update.apply(&mut settings);

        assert!(!settings.has_seen_tray_pin_tip);
        assert!(settings.skipped_update_version.is_empty());
    }

    #[test]
    fn partial_settings_updates_reject_unsupported_values() {
        let mut settings = Settings {
            ui_language: "en".into(),
            target_language: "en".into(),
            source_language: "auto".into(),
            theme: "cyberwords".into(),
            accent_tint: "cyan".into(),
            lookup_shortcut: "Alt+Shift+D".into(),
            search_shortcut: "Alt+Shift+F".into(),
            shift_click_modifier: "Alt".into(),
            shift_click_button: "left".into(),
            history_limit: 500,
            ..Default::default()
        };
        let update: SettingsUpdate = serde_json::from_value(serde_json::json!({
            "ui_language": "xx",
            "target_language": "auto",
            "source_language": "klingon",
            "theme": "neon",
            "accent_tint": "plasma",
            "lookup_shortcut": "   ",
            "search_shortcut": "Ctrl+Shift+F",
            "shift_click_modifier": "Hyper",
            "shift_click_button": "middle",
            "history_limit": -5
        }))
        .unwrap();

        update.apply(&mut settings);

        assert_eq!(settings.ui_language, "en");
        assert_eq!(settings.target_language, "en");
        assert_eq!(settings.source_language, "auto");
        assert_eq!(settings.theme, "cyberwords");
        assert_eq!(settings.accent_tint, "cyan");
        assert_eq!(settings.lookup_shortcut, "Alt+Shift+D");
        assert_eq!(settings.search_shortcut, "Ctrl+Shift+F");
        assert_eq!(settings.shift_click_modifier, "Alt");
        assert_eq!(settings.shift_click_button, "left");
        assert_eq!(settings.history_limit, crate::database::HISTORY_LIMIT_MIN);
    }

    #[test]
    fn supported_settings_values_are_normalized_and_clamped() {
        let mut settings = Settings::default();
        let update: SettingsUpdate = serde_json::from_value(serde_json::json!({
            "ui_language": " ES ",
            "target_language": "FR",
            "source_language": "DE",
            "theme": " Light ",
            "accent_tint": " SILVER ",
            "shift_click_modifier": "Ctrl",
            "shift_click_button": "RIGHT",
            "clipboard_selection_enabled": true,
            "history_limit": 99999
        }))
        .unwrap();

        update.apply(&mut settings);

        assert_eq!(settings.ui_language, "es");
        assert_eq!(settings.target_language, "fr");
        assert_eq!(settings.source_language, "de");
        assert_eq!(settings.theme, "light");
        assert_eq!(settings.accent_tint, "silver");
        assert_eq!(settings.shift_click_modifier, "Ctrl");
        assert_eq!(settings.shift_click_button, "right");
        assert!(settings.clipboard_selection_enabled);
        assert_eq!(settings.history_limit, crate::database::HISTORY_LIMIT_MAX);
    }

    #[test]
    fn history_queries_are_clamped_before_sql() {
        assert_eq!(clamp_history_query(None), 200);
        assert_eq!(clamp_history_query(Some(-1)), 1);
        assert_eq!(clamp_history_query(Some(0)), 1);
        assert_eq!(clamp_history_query(Some(300)), 300);
        assert_eq!(clamp_history_query(Some(100_000)), 1000);
    }

    #[test]
    fn panel_sizes_are_checked_before_resizing() {
        assert!(sanitize_panel_size(f64::NAN, 400.0).is_none());
        assert!(sanitize_panel_size(430.0, f64::INFINITY).is_none());
        assert!(sanitize_panel_size(-1.0, 400.0).is_none());
        assert_eq!(
            sanitize_panel_size(10.0, 10.0),
            Some((PANEL_MIN_WIDTH, PANEL_MIN_HEIGHT))
        );
        assert_eq!(
            sanitize_panel_size(99999.0, 99999.0),
            Some((PANEL_MAX_SIZE, PANEL_MAX_SIZE))
        );
        assert!(sanitize_tray_size(640.0, 640.0, f64::NAN, 400.0).is_none());
        assert!(sanitize_tray_size(640.0, 640.0, 250.0, -3.0).is_none());
        assert!(sanitize_tray_size(640.0, 640.0, 250.0, 430.0).is_some());
    }
}

#[cfg(test)]
mod webview2_args_tests {
    #[cfg(debug_assertions)]
    use super::{test_webview2_args, WRY_WEBVIEW2_DEFAULT_ARGS};

    /// Sets and restores the test variable so tests never leak into each other.
    #[cfg(debug_assertions)]
    struct ArgsGuard {
        previous: Option<std::ffi::OsString>,
    }

    #[cfg(debug_assertions)]
    impl ArgsGuard {
        fn set(value: Option<&str>) -> Self {
            let previous = std::env::var_os("CYBERWORDS_TEST_WEBVIEW2_ARGS");
            match value {
                Some(text) => std::env::set_var("CYBERWORDS_TEST_WEBVIEW2_ARGS", text),
                None => std::env::remove_var("CYBERWORDS_TEST_WEBVIEW2_ARGS"),
            }
            Self { previous }
        }
    }

    #[cfg(debug_assertions)]
    impl Drop for ArgsGuard {
        fn drop(&mut self) {
            match self.previous.take() {
                Some(value) => std::env::set_var("CYBERWORDS_TEST_WEBVIEW2_ARGS", value),
                None => std::env::remove_var("CYBERWORDS_TEST_WEBVIEW2_ARGS"),
            }
        }
    }

    #[cfg(debug_assertions)]
    #[test]
    fn the_test_arguments_are_inert_until_the_variable_is_set() {
        let _guard = ArgsGuard::set(None);
        assert_eq!(test_webview2_args(), None);

        {
            let _blank = ArgsGuard::set(Some("  \t "));
            assert_eq!(test_webview2_args(), None);
        }

        let _args = ArgsGuard::set(Some("--remote-debugging-port=9337"));
        let value = test_webview2_args().expect("an explicit value is forwarded");
        // The wry defaults are restored, then the test flag is appended.
        assert!(value.starts_with(WRY_WEBVIEW2_DEFAULT_ARGS));
        assert!(value.ends_with("--remote-debugging-port=9337"));
    }

    /// The constant above must match the wry source that compiled, otherwise the
    /// desktop E2E would silently disable features the shipped build keeps.
    ///
    /// Reading the dependency source is the guard: a wry upgrade that changes
    /// its default arguments fails here until the constant is updated.
    #[cfg(debug_assertions)]
    #[test]
    fn the_webview2_default_arguments_match_the_wry_source() {
        /// `name = "wry"` followed by its version in Cargo.lock.
        fn locked_wry_version(lockfile: &str) -> Option<String> {
            let mut in_wry = false;
            for line in lockfile.lines() {
                let line = line.trim();
                if line.starts_with("name = ") {
                    in_wry = line == r#"name = "wry""#;
                } else if in_wry && line.starts_with("version = ") {
                    return Some(
                        line.trim_start_matches("version = ")
                            .trim_matches('"')
                            .to_string(),
                    );
                }
            }
            None
        }

        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let lockfile = std::fs::read_to_string(manifest_dir.join("Cargo.lock"))
            .expect("Cargo.lock sits next to the crate manifest");
        let version = locked_wry_version(&lockfile).expect("wry is a locked dependency");

        // The registry checkout of exactly that version, wherever CARGO_HOME is.
        let cargo_home = std::env::var_os("CARGO_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| {
                std::env::var_os("USERPROFILE")
                    .or_else(|| std::env::var_os("HOME"))
                    .map(|home| std::path::PathBuf::from(home).join(".cargo"))
            })
            .expect("a cargo home is resolvable");
        let registry = cargo_home.join("registry").join("src");
        let mut source = None;
        for index in std::fs::read_dir(&registry).into_iter().flatten().flatten() {
            let candidate = index
                .path()
                .join(format!("wry-{version}"))
                .join("src")
                .join("webview2")
                .join("mod.rs");
            if candidate.is_file() {
                source = Some(candidate);
                break;
            }
        }
        let Some(source) = source else {
            // A vendored or offline build has no registry checkout to compare
            // against; skipping is honest, asserting on a guess is not.
            eprintln!(
                "skipping: wry-{version} source not found under {}",
                registry.display()
            );
            return;
        };

        let text = std::fs::read_to_string(&source).expect("the wry source is readable");
        let expected = format!("let default_args = \"{WRY_WEBVIEW2_DEFAULT_ARGS}\";");
        assert!(
            text.contains(&expected),
            "wry-{version} no longer uses {WRY_WEBVIEW2_DEFAULT_ARGS} as its default WebView2 arguments; update WRY_WEBVIEW2_DEFAULT_ARGS"
        );
    }

    /// The hook must not call `additional_browser_args` on a builder by itself:
    /// the panel is declared in tauri.conf.json and the arguments are stamped
    /// into that config, so any other path would open a window without them.
    #[test]
    fn the_test_arguments_are_applied_through_the_window_config() {
        let lib = std::fs::read_to_string(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("src")
                .join("lib.rs"),
        )
        .expect("lib.rs is readable");
        // This test names the forbidden call itself; scanning its own body
        // would flag it. Only production code is checked.
        let production = lib.split("#[cfg(test)]").next().unwrap_or(&lib);
        assert!(
            production.contains("window.additional_browser_args = Some(args.clone())"),
            "the test arguments are no longer stamped into the window config"
        );
        let builder_call = concat!(".additional_browser", "_args(");
        assert!(
            !production.contains(builder_call),
            "a builder call would drop wry's default feature list"
        );
    }
}

#[cfg(test)]
mod tray_placement_tests {
    use super::tray_menu_geometry;

    const CANVAS_W: f64 = 586.0;
    const CANVAS_H: f64 = 530.0;
    const CARD_W: f64 = 252.0;
    const CARD_H: f64 = 375.0;

    fn approx(actual: f64, expected: f64, what: &str) {
        assert!(
            (actual - expected).abs() < 1e-4,
            "{what}: expected {expected}, got {actual}"
        );
    }

    /// A normal desktop keeps the card at its tray seat with the slot beside it
    /// and the full content height.
    #[test]
    fn wide_work_area_keeps_card_seat_and_full_canvas() {
        let geometry = tray_menu_geometry(
            (0.0, 0.0, 1920.0, 1040.0),
            1.0,
            Some((1900, 1050)),
            CANVAS_W,
            CANVAS_H,
            CARD_W,
            CARD_H,
        );
        let p = &geometry.placement;
        assert!(!p.opens_right);
        assert_eq!(p.vertical_align, "bottom");
        assert!(!p.narrow);
        approx(geometry.width_px, 586.0, "width");
        approx(geometry.height_px, 530.0, "height");
        // Card seat: right edge against the work area, bottom above the bar.
        approx(p.content_max_height, 506.0, "content max height");
        approx(geometry.x + 12.0 + 306.0 + 4.0, 1668.0, "card left seat");
        approx(
            geometry.y + geometry.height_px - 12.0,
            1040.0,
            "card bottom seat",
        );
    }

    /// A work area narrower than card + slot keeps the card seat, clamps the
    /// window, and opens the flyout over the card fully inside the monitor.
    #[test]
    fn narrow_work_area_keeps_card_seat_and_fits_flyout() {
        let geometry = tray_menu_geometry(
            (0.0, 0.0, 500.0, 800.0),
            1.0,
            Some((510, 400)),
            CANVAS_W,
            CANVAS_H,
            CARD_W,
            CARD_H,
        );
        let p = &geometry.placement;
        assert!(p.narrow);
        assert!(!p.opens_right);
        approx(geometry.width_px, 524.0, "window width");
        approx(geometry.height_px, 530.0, "window height");
        approx(p.card_left, 248.0, "card offset inside stage");
        approx(p.flyout_left, 0.0, "flyout offset inside stage");
        approx(p.flyout_max_width, 306.0, "flyout max width");
        // Screen coordinates on scale 1: stage origin is window + frame.
        let card_left = geometry.x + 12.0 + p.card_left;
        let flyout_left = geometry.x + 12.0 + p.flyout_left;
        let flyout_right = flyout_left + p.flyout_max_width;
        approx(card_left, 248.0, "card screen left");
        assert!(flyout_left >= 0.0, "flyout starts inside the work area");
        assert!(flyout_right <= 500.0, "flyout ends inside the work area");
        let card_bottom = geometry.y + geometry.height_px - 12.0;
        approx(card_bottom, 587.5, "card screen bottom");
    }

    /// A left-docked bar opens rightward and, when narrow, overlaps the card
    /// from the screen-side edge without leaving the work area.
    #[test]
    fn narrow_work_area_on_left_bar_opens_right_and_stays_inside() {
        let geometry = tray_menu_geometry(
            (0.0, 0.0, 500.0, 800.0),
            1.0,
            Some((-10, 400)),
            CANVAS_W,
            CANVAS_H,
            CARD_W,
            CARD_H,
        );
        let p = &geometry.placement;
        assert!(p.narrow);
        assert!(p.opens_right);
        approx(p.card_left, 0.0, "card offset inside stage");
        approx(p.flyout_left, 194.0, "flyout offset inside stage");
        let flyout_left = geometry.x + 12.0 + p.flyout_left;
        let flyout_right = flyout_left + p.flyout_max_width;
        assert!(flyout_left >= 0.0, "flyout starts inside the work area");
        assert!(flyout_right <= 500.0, "flyout ends inside the work area");
    }

    /// A short work area caps the height from the card's anchored edge so the
    /// window never runs off screen; the flyout scrolls inside the stage.
    #[test]
    fn short_work_area_caps_height_from_the_card_edge() {
        let geometry = tray_menu_geometry(
            (0.0, 0.0, 1200.0, 420.0),
            1.0,
            Some((1180, 430)),
            CANVAS_W,
            CANVAS_H,
            CARD_W,
            CARD_H,
        );
        let p = &geometry.placement;
        assert!(!p.narrow);
        approx(p.content_max_height, 420.0, "content max height");
        approx(geometry.height_px, 444.0, "window height");
        approx(geometry.y, -12.0, "window top keeps the 12px frame");
        approx(
            geometry.y + geometry.height_px - 12.0,
            420.0,
            "card bottom seat",
        );
    }

    /// Logical offsets and the content cap survive a fractional display scale.
    #[test]
    fn fractional_scale_converts_offsets_and_cap_to_logical_pixels() {
        let geometry = tray_menu_geometry(
            (0.0, 0.0, 625.0, 1000.0),
            1.25,
            Some((640, 500)),
            CANVAS_W,
            CANVAS_H,
            CARD_W,
            CARD_H,
        );
        let p = &geometry.placement;
        assert!(p.narrow);
        approx(p.card_left, 248.0, "card offset in logical pixels");
        approx(p.flyout_left, 0.0, "flyout offset in logical pixels");
        approx(p.flyout_max_width, 306.4, "flyout max width");
        approx(p.content_max_height, 506.4, "content max height");
        let stage_left = geometry.x + 15.0;
        approx(
            (stage_left + p.card_left * 1.25) / 1.25,
            248.0,
            "card logical seat",
        );
    }
}
