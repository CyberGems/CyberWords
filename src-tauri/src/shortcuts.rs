//! Global shortcut registration.
//!
//! Shortcuts are read from settings and re-registered whenever the user
//! changes them. A binding that the OS refuses (already taken by another app)
//! or that cannot fire while the panel resolves the same chord first is
//! reported back to Settings instead of silently saving a dead key.

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcut, GlobalShortcutExt, Shortcut};

use crate::database::Settings;

/// Local panel chords that the window resolves before a global shortcut can
/// fire. Kept in sync with `TITLEBAR_HOTKEYS` in `frontend/src/lib/hotkeys.ts`;
/// `scripts/smoke.mjs` compares both lists.
const RESERVED_LOCAL_SHORTCUTS: &[&str] = &[
    "Alt+P", "Alt+H", "Alt+S", "Alt+B", "Alt+W", "Alt+K",
];

/// Outcome of one configured global shortcut, in the vocabulary Settings uses
/// to explain it. No user-facing text lives here.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ShortcutState {
    #[default]
    Ok,
    Empty,
    Invalid,
    Reserved,
    Duplicate,
    Taken,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct ShortcutReport {
    pub lookup: ShortcutState,
    pub search: ShortcutState,
}

/// Accelerator strings reach the app in two vocabularies: settings store the
/// human form ("Ctrl+Shift+D") while the plugin reports the pressed shortcut
/// in its own canonical form ("shift+control+KeyD"). Comparing those two
/// literally never matches, which silently breaks every handler. Both sides
/// are folded into one comparable key here.
pub fn normalize_accelerator(raw: &str) -> String {
    let mut modifiers: Vec<&'static str> = Vec::new();
    let mut key = String::new();

    for part in raw.split('+') {
        let token = part.trim();
        if token.is_empty() {
            continue;
        }
        let lower = token.to_lowercase();
        let modifier = match lower.as_str() {
            "ctrl" | "control" => Some("ctrl"),
            "shift" => Some("shift"),
            "alt" | "option" => Some("alt"),
            "super" | "meta" | "cmd" | "command" | "win" => Some("super"),
            _ => None,
        };
        match modifier {
            Some(name) => {
                if !modifiers.contains(&name) {
                    modifiers.push(name);
                }
            }
            None => key = normalize_key(token),
        }
    }

    // A stable order keeps "Shift+Ctrl+D" and "Ctrl+Shift+D" equal.
    modifiers.sort_unstable();
    if key.is_empty() {
        modifiers.join("+")
    } else if modifiers.is_empty() {
        key
    } else {
        format!("{}+{}", modifiers.join("+"), key)
    }
}

/// Fold key names from either vocabulary into one token.
fn normalize_key(token: &str) -> String {
    let lower = token.to_lowercase();
    let stripped = lower
        .strip_prefix("key")
        .or_else(|| lower.strip_prefix("digit"))
        .unwrap_or(&lower);
    match stripped {
        "arrowup" | "up" => "up".into(),
        "arrowdown" | "down" => "down".into(),
        "arrowleft" | "left" => "left".into(),
        "arrowright" | "right" => "right".into(),
        " " | "space" => "space".into(),
        "escape" | "esc" => "escape".into(),
        "enter" | "return" => "enter".into(),
        "tab" => "tab".into(),
        "backspace" => "backspace".into(),
        "delete" | "del" => "delete".into(),
        "home" => "home".into(),
        "end" => "end".into(),
        "pageup" | "prior" => "pageup".into(),
        "pagedown" | "next" => "pagedown".into(),
        "insert" | "ins" => "insert".into(),
        other => other.to_string(),
    }
}

/// Validate one configured chord before asking the OS to register it.
fn classify(raw: &str) -> std::result::Result<(Shortcut, String), ShortcutState> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ShortcutState::Empty);
    }
    let normalized = normalize_accelerator(trimmed);
    if RESERVED_LOCAL_SHORTCUTS
        .iter()
        .any(|chord| normalize_accelerator(chord) == normalized)
    {
        return Err(ShortcutState::Reserved);
    }
    // Global shortcuts need at least one modifier and a key. A bare key would
    // swallow typing across every application.
    if !normalized.contains('+') {
        return Err(ShortcutState::Invalid);
    }
    match trimmed.parse::<Shortcut>() {
        Ok(shortcut) => Ok((shortcut, normalized)),
        Err(_) => Err(ShortcutState::Invalid),
    }
}

fn register_one<R: Runtime>(
    manager: &GlobalShortcut<R>,
    label: &str,
    raw: &str,
    prepared: std::result::Result<(Shortcut, String), ShortcutState>,
) -> ShortcutState {
    match prepared {
        Err(state) => {
            log::warn!("{label} shortcut {raw:?} rejected: {state:?}");
            state
        }
        Ok((shortcut, _normalized)) => match manager.register(shortcut) {
            Ok(()) => {
                log::info!(
                    "registered {label} shortcut {raw} (is_registered={})",
                    manager.is_registered(shortcut)
                );
                ShortcutState::Ok
            }
            Err(error) => {
                log::warn!("could not register {label} shortcut {raw}: {error}");
                ShortcutState::Taken
            }
        },
    }
}

/// Register both app shortcuts, replacing any previous binding, and report what
/// happened to each one so Settings can explain a failure.
pub fn register_all(app: &AppHandle, settings: &Settings) -> ShortcutReport {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let lookup_raw = settings.lookup_shortcut.as_str();
    let search_raw = settings.search_shortcut.as_str();
    let lookup = classify(lookup_raw);
    let search = classify(search_raw);

    if let (Ok((_, lookup_key)), Ok((_, search_key))) = (&lookup, &search) {
        if lookup_key == search_key {
            log::warn!("lookup and search shortcuts share {lookup_key}");
            return ShortcutReport {
                lookup: ShortcutState::Duplicate,
                search: ShortcutState::Duplicate,
            };
        }
    }

    ShortcutReport {
        lookup: register_one(manager, "lookup", lookup_raw, lookup),
        search: register_one(manager, "search", search_raw, search),
    }
}

/// Called after a settings save that changed a shortcut.
pub fn reregister(app: &AppHandle, settings: &Settings) -> ShortcutReport {
    register_all(app, settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn human_and_plugin_forms_match() {
        assert_eq!(
            normalize_accelerator("Ctrl+Shift+D"),
            normalize_accelerator("shift+control+KeyD")
        );
        assert_eq!(
            normalize_accelerator("Alt+M"),
            normalize_accelerator("alt+KeyM")
        );
    }

    #[test]
    fn modifier_order_does_not_matter() {
        assert_eq!(
            normalize_accelerator("Shift+Ctrl+D"),
            normalize_accelerator("Ctrl+Shift+D")
        );
    }

    #[test]
    fn different_bindings_stay_different() {
        assert_ne!(
            normalize_accelerator("Ctrl+Shift+D"),
            normalize_accelerator("Ctrl+Shift+F")
        );
        assert_ne!(
            normalize_accelerator("Ctrl+D"),
            normalize_accelerator("Ctrl+Shift+D")
        );
    }

    #[test]
    fn named_keys_fold_to_the_same_token() {
        assert_eq!(
            normalize_accelerator("Ctrl+ArrowUp"),
            normalize_accelerator("control+ArrowUp")
        );
        assert_eq!(normalize_accelerator("F6"), normalize_accelerator("f6"));
    }

    #[test]
    fn settings_shortcuts_reject_empty_invalid_and_reserved_chords() {
        assert_eq!(classify(""), Err(ShortcutState::Empty));
        assert_eq!(classify("F6"), Err(ShortcutState::Invalid));
        assert_eq!(classify("Ctrl+A+B"), Err(ShortcutState::Invalid));
        for chord in RESERVED_LOCAL_SHORTCUTS {
            assert_eq!(classify(chord), Err(ShortcutState::Reserved), "{chord}");
        }
        assert!(classify("Ctrl+Shift+D").is_ok());
    }

    #[test]
    fn report_serializes_states_for_the_renderer() {
        let report = ShortcutReport {
            lookup: ShortcutState::Ok,
            search: ShortcutState::Taken,
        };
        let value = serde_json::to_value(report).unwrap();
        assert_eq!(value["lookup"], "ok");
        assert_eq!(value["search"], "taken");
    }
}
