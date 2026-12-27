//! In-app updates.
//!
//! The updater plugin does the hard part: it reads the signed manifest, checks
//! the minisign signature and hands back a verified installer. This module adds
//! what the plugin deliberately leaves to the app: a single source of truth for
//! the update in flight, progress reporting the panel can subscribe to, a
//! cancellable download, and the "skip this version" preference.
//!
//! The portable build never updates itself. Its data lives beside the
//! executable, so a silent installer would drop a second copy in Program Files
//! and leave the portable folder stale; that edition reports the situation and
//! points the user at the download page instead.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::error;
use serde::{Deserialize, Serialize};
use tauri::async_runtime::Mutex as AsyncMutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::Update;
#[cfg(not(feature = "portable"))]
use tauri_plugin_updater::UpdaterExt;
use tokio::task::AbortHandle;
use tokio::time::timeout;

use crate::error::{AppError, Result};
use crate::AppState;

/// How long a single check may take before it is reported as failed. A check
/// is a small JSON request; anything slower is a network problem, and leaving
/// the UI spinning forever is worse than asking the user to try again.
const CHECK_TIMEOUT: Duration = Duration::from_secs(15);

/// Progress is coalesced to this interval: the download callback fires far more
/// often than a 60 Hz panel can render, and each emission crosses the IPC
/// boundary.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(120);

#[derive(Default)]
pub struct UpdaterState {
    pending: Mutex<Option<PendingUpdate>>,
    check: AsyncMutex<()>,
}

struct PendingUpdate {
    update: Update,
    status: UpdateStatusPayload,
    abort: Option<AbortHandle>,
    /// The verified installer, kept in memory between download and install so
    /// the user never waits twice and the bytes cannot be swapped on disk.
    bytes: Option<Vec<u8>>,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Available,
    Downloading,
    Downloaded,
    Installing,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatusPayload {
    state: Phase,
    version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    release_notes: Option<String>,
    transferred: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    total: Option<u64>,
    cancelling: bool,
    failed: bool,
    /// The user asked for this check, so the notice must open even when the
    /// version is on the skip list.
    manual: bool,
    dismissed: bool,
}

fn lock_or_recover<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn emit_status(app: &AppHandle, status: Option<&UpdateStatusPayload>) {
    let _ = app.emit("update:status", status);
}

// Only the real check reads this preference; the portable edition
// short-circuits before it gets that far.
#[cfg(not(feature = "portable"))]
fn auto_check_enabled(app: &AppHandle) -> bool {
    app.state::<AppState>().settings.lock().auto_check_updates
}

fn skipped_version(app: &AppHandle) -> String {
    app.state::<AppState>()
        .settings
        .lock()
        .skipped_update_version
        .clone()
}

#[tauri::command]
pub fn get_update_status(app: AppHandle) -> Option<UpdateStatusPayload> {
    let state = app.state::<UpdaterState>();
    let pending = lock_or_recover(&state.pending);
    pending.as_ref().map(|p| p.status.clone())
}

/// The version worth advertising in the tray menu, if any.
///
/// A version the user asked to skip is deliberately absent: the tray is the
/// quiet channel, and it must respect the same preference as the notice. A
/// notice dismissed with "Later" still appears here, because closing the
/// panel is not the same as refusing the update.
pub fn tray_update_version(app: &AppHandle) -> Option<String> {
    let state = app.state::<UpdaterState>();
    let pending = lock_or_recover(&state.pending);
    let version = pending.as_ref()?.status.version.clone();
    if skipped_version(app) == version {
        return None;
    }
    Some(version)
}

/// Open the notice in the panel, marking the check as user-driven so a version
/// on the skip list is shown anyway when the user asks for it. The tray menu
/// uses it when its update row is clicked.
#[tauri::command]
pub fn open_update_notice(app: AppHandle) -> Result<()> {
    {
        let state = app.state::<UpdaterState>();
        let mut pending = lock_or_recover(&state.pending);
        let pending = pending
            .as_mut()
            .ok_or_else(|| AppError::coded("noUpdatePending", "no update is pending"))?;
        pending.status.manual = true;
        pending.status.dismissed = false;
        emit_status(&app, Some(&pending.status));
    }
    crate::show_panel(&app, "update");
    Ok(())
}

#[tauri::command]
pub fn open_release_page(app: AppHandle, version: String) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    // The version comes from the renderer, so it must be a bare semver before
    // it goes into a URL: anything else would let a compromised renderer
    // point the browser anywhere.
    let version = version.strip_prefix('v').unwrap_or(&version);
    if version.is_empty()
        || !version
            .chars()
            .all(|c| c.is_ascii_digit() || c == '.' || c == '-')
    {
        return Err(AppError::coded(
            "invalidReleaseVersion",
            format!("invalid release version: {version}"),
        ));
    }
    let url = format!("https://github.com/CyberGems/CyberWords/releases/tag/v{version}");
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| AppError::coded("releasePageFailed", error.to_string()))
}

/// Runs after startup without touching the UI: it only warms the state and the
/// tray menu, so a background check never steals focus from what the user is
/// doing in another application.
pub async fn run_background_check(app: AppHandle) {
    if cfg!(feature = "portable") {
        return;
    }
    match run_check(&app, true).await {
        Ok(_) => {}
        Err(error) => log::info!("Updater: background check skipped: {error}"),
    }
    crate::notify_tray_menu(&app);
}

/// Persist "don't tell me about this version again" and hide the notice.
#[tauri::command]
pub fn skip_update(app: AppHandle, version: String) -> Result<()> {
    let state = app.state::<AppState>();
    let snapshot = {
        let mut settings = state.settings.lock();
        settings.skipped_update_version = version.clone();
        state.db.save_settings(&settings)?;
        settings.clone()
    };
    let _ = app.emit("settings-changed", &snapshot);

    let updater = app.state::<UpdaterState>();
    let mut pending = lock_or_recover(&updater.pending);
    if let Some(pending) = pending.as_mut().filter(|p| p.status.version == version) {
        pending.status.dismissed = true;
        pending.status.manual = false;
        emit_status(&app, Some(&pending.status));
    }
    drop(pending);
    crate::notify_tray_menu(&app);
    Ok(())
}

#[derive(Serialize)]
pub struct CheckResult {
    available: bool,
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle, background: bool) -> Result<CheckResult> {
    let result = run_check(&app, background).await;
    crate::notify_tray_menu(&app);
    result
}

pub async fn run_check(app: &AppHandle, background: bool) -> Result<CheckResult> {
    timeout(CHECK_TIMEOUT, perform_check(app, background))
        .await
        .map_err(|_| AppError::coded("updateTimeout", "update check timed out"))?
        .inspect_err(|error| error!("Updater: check failed: {error}"))
}

#[cfg(feature = "portable")]
async fn perform_check(_app: &AppHandle, _background: bool) -> Result<CheckResult> {
    Err(AppError::coded(
        "portableUpdatesUnavailable",
        "in-app updates are unavailable in the portable build",
    ))
}

#[cfg(not(feature = "portable"))]
async fn perform_check(app: &AppHandle, background: bool) -> Result<CheckResult> {
    let state = app.state::<UpdaterState>();
    let _guard = state.check.lock().await;

    // A download or an installer already in flight is more interesting than a
    // fresh check; report it instead of replacing it.
    if lock_or_recover(&state.pending)
        .as_ref()
        .is_some_and(|pending| pending.status.state != Phase::Available)
    {
        return Ok(CheckResult { available: true });
    }

    if background && !auto_check_enabled(app) {
        let pending = lock_or_recover(&state.pending);
        return Ok(CheckResult {
            available: pending.is_some(),
        });
    }

    let updater = app
        .updater()
        .map_err(|error| AppError::coded("updateCheckFailed", error.to_string()))?;
    let release = updater
        .check()
        .await
        .map_err(|error| AppError::coded("updateCheckFailed", error.to_string()))?;
    let mut pending = lock_or_recover(&state.pending);

    let Some(update) = release else {
        if pending.take().is_some() {
            emit_status(app, None);
        }
        return Ok(CheckResult { available: false });
    };

    if pending
        .as_ref()
        .is_some_and(|existing| existing.status.version == update.version)
    {
        return Ok(CheckResult { available: true });
    }

    // A skipped version stays quiet in the background but still shows up when
    // the user asks for a check on purpose.
    let skipped = background && skipped_version(app) == update.version;
    let status = UpdateStatusPayload {
        state: Phase::Available,
        version: update.version.clone(),
        release_notes: update.body.clone(),
        transferred: 0,
        total: None,
        cancelling: false,
        failed: false,
        manual: !background,
        dismissed: skipped,
    };
    emit_status(app, Some(&status));
    *pending = Some(PendingUpdate {
        update,
        status,
        abort: None,
        bytes: None,
    });
    Ok(CheckResult { available: true })
}

#[tauri::command]
pub async fn download_update(app: AppHandle, version: String) -> Result<()> {
    if cfg!(feature = "portable") {
        return Err(AppError::coded(
            "portableUpdatesUnavailable",
            "in-app downloads are unavailable in the portable build",
        ));
    }

    let state = app.state::<UpdaterState>();
    let _guard = state.check.lock().await;
    let mut guard = lock_or_recover(&state.pending);
    let download = {
        let pending = guard
            .as_mut()
            .filter(|p| p.status.version == version && p.status.state == Phase::Available)
            .ok_or_else(|| {
                AppError::coded(
                    "updateUnavailable",
                    "this update is no longer available to download",
                )
            })?;

        let update = pending.update.clone();
        let progress_app = app.clone();
        let progress_version = version.clone();
        let download = tauri::async_runtime::spawn(async move {
            let mut transferred = 0_u64;
            let mut last_tick = None::<Instant>;
            update
                .download(
                    move |chunk, total| {
                        transferred = transferred.saturating_add(chunk as u64);
                        let now = Instant::now();
                        let finished = total == Some(transferred);
                        if !finished
                            && last_tick
                                .is_some_and(|tick| now.duration_since(tick) < PROGRESS_INTERVAL)
                        {
                            return;
                        }
                        last_tick = Some(now);
                        let state = progress_app.state::<UpdaterState>();
                        let mut pending = lock_or_recover(&state.pending);
                        if let Some(p) = pending.as_mut().filter(|p| {
                            p.status.version == progress_version
                                && p.status.state == Phase::Downloading
                                && !p.status.cancelling
                        }) {
                            p.status.transferred = transferred;
                            p.status.total = total;
                            emit_status(&progress_app, Some(&p.status));
                        }
                    },
                    || {},
                )
                .await
                .map_err(|error| AppError::coded("downloadFailed", error.to_string()))
        });

        pending.status.state = Phase::Downloading;
        pending.status.failed = false;
        pending.status.manual = true;
        pending.status.dismissed = false;
        pending.status.transferred = 0;
        pending.status.total = None;
        pending.abort = Some(download.inner().abort_handle());
        emit_status(&app, Some(&pending.status));
        download
    };
    drop(guard);

    // The completion task owns the download so the panel can be closed while
    // the file keeps arriving.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = download
            .await
            .map_err(|error| AppError::coded("downloadFailed", error.to_string()))
            .and_then(|result| result);
        finish_download(&app, &version, result);
    });
    Ok(())
}

fn finish_download(app: &AppHandle, version: &str, result: Result<Vec<u8>>) {
    let state = app.state::<UpdaterState>();
    let mut pending = lock_or_recover(&state.pending);
    let Some(pending) = pending
        .as_mut()
        .filter(|p| p.status.version == version && p.status.state == Phase::Downloading)
    else {
        return;
    };
    let cancelled = pending.status.cancelling;
    pending.abort = None;
    pending.status.cancelling = false;
    pending.status.state = Phase::Available;
    pending.status.dismissed = false;
    if !cancelled {
        match result {
            Ok(bytes) => {
                pending.bytes = Some(bytes);
                pending.status.state = Phase::Downloaded;
            }
            Err(error) => {
                pending.status.failed = true;
                error!("Updater: download failed: {error}");
            }
        }
    }
    emit_status(app, Some(&pending.status));
}

#[tauri::command]
pub fn cancel_update_download(app: AppHandle, version: String) -> Result<()> {
    let state = app.state::<UpdaterState>();
    let mut pending = lock_or_recover(&state.pending);
    let pending = pending
        .as_mut()
        .filter(|p| p.status.version == version)
        .ok_or_else(|| {
            AppError::coded(
                "cancelNotDownloading",
                "this update is no longer downloading",
            )
        })?;
    let abort = pending.abort.as_ref().ok_or_else(|| {
        AppError::coded(
            "cancelNotDownloading",
            "this update is no longer downloading",
        )
    })?;
    pending.status.cancelling = true;
    emit_status(&app, Some(&pending.status));
    abort.abort();
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, version: String) -> Result<()> {
    if cfg!(feature = "portable") {
        return Err(AppError::coded(
            "portableUpdatesUnavailable",
            "in-app installation is unavailable in the portable build",
        ));
    }

    let (update, bytes) = {
        let state = app.state::<UpdaterState>();
        let mut pending = lock_or_recover(&state.pending);
        let pending = pending
            .as_mut()
            .filter(|p| p.status.version == version && p.status.state == Phase::Downloaded)
            .ok_or_else(|| {
                AppError::coded("updateNotReady", "this update is not ready to install")
            })?;
        let bytes = pending.bytes.take().ok_or_else(|| {
            AppError::coded("packageMissing", "the verified package is missing")
        })?;
        pending.status.state = Phase::Installing;
        pending.status.failed = false;
        emit_status(&app, Some(&pending.status));
        (pending.update.clone(), bytes)
    };

    // On Windows the verified installer closes the app and handles the relaunch.
    if let Err(error) = update.install(&bytes) {
        let state = app.state::<UpdaterState>();
        let mut pending = lock_or_recover(&state.pending);
        if let Some(pending) = pending.as_mut() {
            pending.bytes = Some(bytes);
            pending.status.state = Phase::Downloaded;
            pending.status.failed = true;
            emit_status(&app, Some(&pending.status));
        }
        let message = error.to_string();
        error!("Updater: installation failed: {message}");
        return Err(AppError::coded("installFailed", message));
    }

    app.request_restart();
    Ok(())
}
