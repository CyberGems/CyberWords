#![allow(non_snake_case)] // Crate name CyberWords is intentional
//! CyberWords: instant dictionary and translator for the word under the cursor.
//!
//! The window is a borderless panel with no taskbar presence, shown next to
//! the cursor on demand. Two global shortcuts drive it: one captures the word
//! under the pointer, the other opens a search field for typing a word.
//! Everything is local except the provider requests the user triggers.

pub mod capture;
pub mod click_capture;
pub mod database;
pub mod error;
pub mod languages;
pub mod lookup;
pub mod pronounce;
pub mod providers;
#[cfg(desktop)]
pub mod shortcuts;
pub mod updater;
#[cfg(target_os = "windows")]
mod windows_notification_area;

use std::sync::Arc;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow,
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
    /// Pending tray-pin tip mode (`Some(automatic)`) waiting for mount.
    pub pending_tray_pin: parking_lot::Mutex<Option<bool>>,
    /// True when the first-run onboarding guide should open as soon as the webview attaches.
    pub pending_onboarding: parking_lot::Mutex<bool>,
    /// Whether the user pinned the panel. Kept apart from the window's
    /// z-order: the panel is created always-on-top so it can float over the
    /// app it looks words up in, and `is_always_on_top` therefore reports
    /// true all the time. Reading it as "pinned" made the hide-on-blur rule
    /// unreachable.
    pub pinned: parking_lot::Mutex<bool>,
}

impl AppState {
    pub fn settings_snapshot(&self) -> Settings {
        self.settings.lock().clone()
    }
}

const MAIN_WINDOW: &str = "main";

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn get_settings(state: tauri::State<'_, AppState>) -> Result<Settings> {
    Ok(state.settings_snapshot())
}

#[tauri::command]
async fn save_settings(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    settings: Settings,
) -> Result<Settings> {
    state.db.save_settings(&settings)?;
    let previous = {
        let mut guard = state.settings.lock();
        let previous = guard.clone();
        *guard = settings.clone();
        previous
    };
    // Re-register shortcuts only when they actually changed; doing it on
    // every save would briefly drop the user's key while typing in Settings.
    if previous.lookup_shortcut != settings.lookup_shortcut
        || previous.search_shortcut != settings.search_shortcut
    {
        shortcuts::reregister(&app, &settings);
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
        refresh_tray_menu(&app);
    }
    if !previous.onboarding_done && settings.onboarding_done && !settings.has_seen_tray_pin_tip {
        let pin_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
            let should_show = pin_handle
                .try_state::<AppState>()
                .map(|s| {
                    let snap = s.settings_snapshot();
                    snap.onboarding_done && !snap.has_seen_tray_pin_tip
                })
                .unwrap_or(false);
            if !should_show {
                return;
            }
            let already_visible = pin_handle
                .get_webview_window(MAIN_WINDOW)
                .and_then(|win| win.is_visible().ok())
                .unwrap_or(false);
            if !already_visible {
                show_tray_pin_tip(&pin_handle, true);
            }
        });
    }
    let _ = app.emit("settings-changed", &settings);
    Ok(settings)
}

/// Capture the word under the pointer and return it with its metadata.
#[tauri::command]
async fn capture_under_cursor(state: tauri::State<'_, AppState>) -> Result<capture::Capture> {
    let (x, y) = capture::cursor_position();
    let mut captured = capture::capture_at(x, y);
    if captured.word.is_empty() {
        return Err(AppError::Invalid("no word under the cursor".into()));
    }
    let settings = state.settings_snapshot();
    captured.process = if captured.process.is_empty() {
        "unknown".into()
    } else {
        captured.process
    };
    let _ = settings;
    Ok(captured)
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

#[tauri::command]
async fn translate_term(
    state: tauri::State<'_, AppState>,
    term: String,
    from: String,
    to: String,
) -> Result<String> {
    let settings = state.settings_snapshot();
    state.lookup.translate_term(&term, &from, &to, &settings).await
}

#[tauri::command]
async fn get_history(
    state: tauri::State<'_, AppState>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<HistoryRow>> {
    state
        .db
        .history(limit.unwrap_or(200), &query.unwrap_or_default())
}

#[tauri::command]
async fn set_history_saved(
    state: tauri::State<'_, AppState>,
    id: i64,
    saved: bool,
) -> Result<()> {
    state.db.set_saved(id, saved)
}

#[tauri::command]
async fn delete_history_row(state: tauri::State<'_, AppState>, id: i64) -> Result<()> {
    state.db.delete_history_row(id)
}

#[tauri::command]
async fn clear_history(state: tauri::State<'_, AppState>) -> Result<()> {
    state.db.clear_history()
}

#[tauri::command]
async fn clear_cache(state: tauri::State<'_, AppState>) -> Result<()> {
    state.db.cache_clear()
}

#[tauri::command]
async fn copy_to_clipboard(app: AppHandle, text: String) -> Result<()> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard()
        .write_text(text)
        .map_err(|e| AppError::Storage(e.to_string()))
}

#[tauri::command]
async fn read_clipboard(app: AppHandle) -> Result<String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard()
        .read_text()
        .map_err(|e| AppError::Storage(e.to_string()))
}

#[tauri::command]
async fn profiles_path(state: tauri::State<'_, AppState>) -> Result<String> {
    Ok(state.db.path().to_string_lossy().to_string())
}

/// Take the pending capture, if any. Consumed once so a re-render does not
/// replay an old word.
#[tauri::command]
async fn take_pending_capture(state: tauri::State<'_, AppState>) -> Result<Option<capture::Capture>> {
    Ok(state.pending_capture.lock().take())
}

#[tauri::command]
async fn take_pending_tray_pin(state: tauri::State<'_, AppState>) -> Result<Option<bool>> {
    Ok(state.pending_tray_pin.lock().take())
}

#[tauri::command]
async fn take_pending_onboarding(state: tauri::State<'_, AppState>) -> Result<bool> {
    let mut guard = state.pending_onboarding.lock();
    let pending = *guard;
    *guard = false;
    Ok(pending)
}

#[tauri::command]
async fn open_taskbar_settings() -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        windows_notification_area::open_icon_settings();
    }
    Ok(())
}

/// Speak `text` in `language`. Tries the online voice first because it sounds
/// better and matches the target accent, then falls back to an installed
/// system voice so pronunciation still works offline.
#[tauri::command]
async fn pronounce(text: String, language: String) -> Result<pronounce::Pronunciation> {
    match pronounce::fetch_audio(&text, &language).await {
        Ok(bytes) => {
            // Playback blocks until the clip ends, so keep it off the runtime.
            std::thread::spawn(move || {
                if let Err(error) = pronounce::play_mp3(bytes) {
                    log::warn!("pronunciation playback failed: {error}");
                }
            });
            Ok(pronounce::Pronunciation {
                source: pronounce::PronounceSource::Online,
                language,
            })
        }
        Err(error) => {
            log::warn!("online pronunciation unavailable ({error}); using the system voice");
            pronounce::speak_system(&text, &language)?;
            Ok(pronounce::Pronunciation {
                source: pronounce::PronounceSource::System,
                language,
            })
        }
    }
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
async fn hide_panel(app: AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        window.hide().ok();
    }
    Ok(())
}

/// Pin or unpin the panel. A pinned panel ignores the hide-on-blur rule, which
/// is what the toolbar button promises.
///
/// The pin is stored in `AppState` instead of being read back from the window.
/// The panel is created always-on-top so it floats over the app being read,
/// so the z-order says nothing about whether the user pinned it; deriving the
/// pin from it would keep the panel permanently exempt from hide-on-blur.
#[tauri::command]
async fn set_panel_pinned(state: tauri::State<'_, AppState>, pinned: bool) -> Result<()> {
    *state.pinned.lock() = pinned;
    Ok(())
}

/// Resize and position the panel next to the cursor, staying on screen.
#[tauri::command]
async fn place_panel(app: AppHandle, width: f64, height: f64) -> Result<()> {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(());
    };
    position_panel(&window, width, height);
    Ok(())
}

#[tauri::command]
async fn place_panel_tray_corner(app: AppHandle, width: f64, height: f64) -> Result<()> {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(());
    };
    position_panel_tray_corner(&window, width, height);
    Ok(())
}

#[tauri::command]
async fn place_panel_center(app: AppHandle, width: f64, height: f64) -> Result<()> {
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
    x = x.max(area_x).min(area_x + area_w - physical_width).max(area_x);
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

fn position_panel_tray_corner(window: &WebviewWindow, width: f64, height: f64) {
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
    let margin = 12.0 * scale;
    let x = (area_x + area_w - physical_width - margin).max(area_x);
    let y = (area_y + area_h - physical_height - margin).max(area_y);

    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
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
            DwmSetWindowAttribute, DWMWINDOWATTRIBUTE, DWMWA_WINDOW_CORNER_PREFERENCE,
            DWMWCP_DONOTROUND,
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

pub(crate) fn show_tray_pin_tip(app: &AppHandle, automatic: bool) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        log::error!("show_tray_pin_tip: window {MAIN_WINDOW} not found");
        return;
    };
    if let Some(state) = app.try_state::<AppState>() {
        *state.pending_tray_pin.lock() = Some(automatic);
    }
    let initial_height = if automatic { 294.0 } else { 268.0 };
    position_panel_tray_corner(&window, 392.0, initial_height);
    let _ = window.show();
    if !automatic {
        let _ = window.set_focus();
    }
    let mode = if automatic { "tray-pin-auto" } else { "tray-pin" };
    let _ = window.emit("panel-mode", mode);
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
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit("panel-mode", mode);
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------

/// Builds the tray menu. The update entry is the only item whose label changes:
/// it advertises the version that is actually waiting instead of a generic
/// "check", which is the whole point of having it in the tray at all.
///
/// Every other label comes from `languages::tray`, generated from the frontend
/// catalogs, so the tray speaks all six shipped languages and the stored
/// `ui_language` is the only switch. The menu is rebuilt on language change by
/// `save_settings`, not only at startup.
fn build_menu(app: &AppHandle, update_version: Option<&str>) -> tauri::Result<Menu<tauri::Wry>> {
    let ui_language = app
        .try_state::<AppState>()
        .map(|state| state.settings_snapshot().ui_language)
        .unwrap_or_else(|| languages::DEFAULT_LANGUAGE.to_string());
    let labels = languages::tray(&ui_language);
    let lookup = MenuItem::with_id(app, "lookup", labels.lookup, true, None::<&str>)?;
    let search = MenuItem::with_id(app, "search", labels.search, true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", labels.settings, true, None::<&str>)?;
    let tray_pin_item =
        MenuItem::with_id(app, "tray-pin", labels.keep_visible, true, None::<&str>)?;
    let update_label = match update_version {
        Some(version) => labels.update_label(version),
        None => labels.check_updates.to_string(),
    };
    let update_item = MenuItem::with_id(app, "update", update_label, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", labels.quit, true, None::<&str>)?;
    let items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![
        &lookup,
        &search,
        &settings_item,
        &tray_pin_item,
        &update_item,
        &separator,
        &quit,
    ];
    Menu::with_items(app, &items)
}

/// Replaces the tray menu in place after the update state changes.
pub(crate) fn refresh_tray_menu(app: &AppHandle) {
    let version = updater::tray_update_version(app);
    let menu = match build_menu(app, version.as_deref()) {
        Ok(menu) => menu,
        Err(error) => {
            log::warn!("tray menu: could not build: {error}");
            return;
        }
    };
    if let Some(tray) = app.tray_by_id("main") {
        if let Err(error) = tray.set_menu(Some(menu)) {
            log::warn!("tray menu: could not apply: {error}");
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app, updater::tray_update_version(app).as_deref())?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("CyberWords")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "lookup" => trigger_capture(app),
            "search" => show_panel(app, "search"),
            "settings" => show_panel(app, "settings"),
            "tray-pin" => show_tray_pin_tip(app, false),
            "update" => updater::handle_tray_update(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_panel(tray.app_handle(), "search");
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

/// Capture the word under the pointer and open the panel with it.
fn trigger_capture(app: &AppHandle) {
    // Do the capture on a blocking thread: UIA calls can take tens of
    // milliseconds and must not stall the async runtime.
    let handle = app.clone();
    std::thread::spawn(move || {
        let (x, y) = capture::cursor_position();
        let captured = capture::capture_at(x, y);
        log::info!(
            "capture at ({x},{y}): word={:?} source={:?} {}ms process={}",
            captured.word,
            captured.source,
            captured.elapsed_ms,
            captured.process
        );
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

pub fn run_app() {
    tauri::Builder::default()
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
            let pinned_by_default = settings.pin_by_default;

            app.manage(AppState {
                lookup: LookupService::new(db.clone()),
                db,
                settings: parking_lot::Mutex::new(settings.clone()),
                pending_capture: parking_lot::Mutex::new(None),
                pending_tray_pin: parking_lot::Mutex::new(None),
                pending_onboarding: parking_lot::Mutex::new(!settings.onboarding_done),
                pinned: parking_lot::Mutex::new(pinned_by_default),
            });

            shortcuts::register_all(app.handle(), &settings);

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
                            // A pinned panel is meant to stay on screen. The
                            // pin comes from app state, not from the window:
                            // the panel is always-on-top for the lookup case.
                            let (hide_on_blur, pinned) = app
                                .try_state::<AppState>()
                                .map(|state| {
                                    (state.settings.lock().hide_on_blur, *state.pinned.lock())
                                })
                                .unwrap_or((true, false));
                            if hide_on_blur && !pinned {
                                panel.hide().ok();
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
                        "click capture ({} click) at ({},{}): word={:?} source={:?}",
                        click.modifier,
                        click.x,
                        click.y,
                        captured.word,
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

            if !settings.onboarding_done {
                let onb_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(450)).await;
                    show_panel(&onb_handle, "onboarding");
                });
            }

            if settings.onboarding_done && !settings.has_seen_tray_pin_tip {
                let pin_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    let allowed = pin_handle
                        .try_state::<AppState>()
                        .map(|s| {
                            let snap = s.settings_snapshot();
                            snap.onboarding_done && !snap.has_seen_tray_pin_tip
                        })
                        .unwrap_or(false);
                    if !allowed {
                        return;
                    }
                    let already_visible = pin_handle
                        .get_webview_window(MAIN_WINDOW)
                        .and_then(|win| win.is_visible().ok())
                        .unwrap_or(false);
                    if !already_visible {
                        show_tray_pin_tip(&pin_handle, true);
                    }
                });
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
            save_settings,
            capture_under_cursor,
            lookup_word,
            translate_term,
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
            place_panel,
            place_panel_tray_corner,
            place_panel_center,
            take_pending_capture,
            take_pending_tray_pin,
            take_pending_onboarding,
            open_taskbar_settings,
            pronounce,
            select_source_word,
            updater::check_for_updates,
            updater::get_update_status,
            updater::download_update,
            updater::cancel_update_download,
            updater::install_update,
            updater::dismiss_update_notice,
            updater::skip_update,
            updater::open_update_notice,
            updater::open_release_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CyberWords");
}

#[cfg(test)]
mod tests {
    use super::languages;

    /// The tray menu is built from the generated artifact, so a language that
    /// reached the picker but not the artifact would ship an empty menu item.
    #[test]
    fn every_shipped_language_has_tray_labels() {
        for entry in languages::LANGUAGES {
            let labels = languages::tray(entry.code);
            for (name, label) in [
                ("lookup", labels.lookup),
                ("search", labels.search),
                ("settings", labels.settings),
                ("keep_visible", labels.keep_visible),
                ("update_to_version", labels.update_to_version),
                ("check_updates", labels.check_updates),
                ("quit", labels.quit),
            ] {
                assert!(!label.trim().is_empty(), "{} has no {name} label", entry.code);
            }
            assert!(
                labels.update_label("9.9.9").contains("9.9.9"),
                "{} drops the version from the update label",
                entry.code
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
        assert_eq!(languages::resolve_locale("ja-JP"), languages::DEFAULT_LANGUAGE);
        assert_eq!(languages::resolve_locale(""), languages::DEFAULT_LANGUAGE);
    }

    /// The fallback path must never return an empty label either.
    #[test]
    fn an_unknown_language_falls_back_to_the_default_labels() {
        let fallback = languages::tray("xx");
        let expected = languages::tray(languages::DEFAULT_LANGUAGE);
        assert_eq!(fallback.quit, expected.quit);
    }
}
