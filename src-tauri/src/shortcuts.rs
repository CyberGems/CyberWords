//! Global shortcut registration.
//!
//! Shortcuts are read from settings and re-registered whenever the user
//! changes them. A binding that the OS refuses (already taken by another app)
//! is logged so Settings can explain it instead of silently saving a key that
//! will never fire.

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::database::Settings;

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

/// Register both app shortcuts, replacing any previous binding.
pub fn register_all(app: &AppHandle, settings: &Settings) {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    for (label, accelerator) in [
        ("lookup", settings.lookup_shortcut.as_str()),
        ("search", settings.search_shortcut.as_str()),
    ] {
        if accelerator.trim().is_empty() {
            continue;
        }
        match accelerator.parse::<Shortcut>() {
            Ok(shortcut) => match manager.register(shortcut) {
                Ok(()) => log::info!(
                    "registered {label} shortcut {accelerator} (is_registered={})",
                    manager.is_registered(shortcut)
                ),
                Err(error) => {
                    log::warn!("could not register {label} shortcut {accelerator}: {error}")
                }
            },
            Err(error) => {
                log::warn!("invalid {label} shortcut {accelerator:?}: {error}");
            }
        }
    }
}

/// Called after a settings save that changed a shortcut.
pub fn reregister(app: &AppHandle, settings: &Settings) {
    register_all(app, settings);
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
}
