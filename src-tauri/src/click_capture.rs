//! Click-to-capture.
//!
//! A low-level mouse hook watches for a modifier-held click and asks the app
//! to look up the word under the pointer. This is the Babylon gesture, and it
//! is opt-in for a reason:
//!
//! A click that triggers a lookup is a click the application behind it never
//! receives: the hook swallows the press as well as the release. Swallowing
//! only the release left the application with a mouse button it never saw come
//! up, so it kept the mouse captured, a text selection kept following the
//! pointer, and every other window, the panel included, stopped receiving
//! hover. Verified on Windows 11 with Firefox: intercepting `mousedown` turns
//! Ctrl+Click on a link into a click whose target is the document body, so the
//! link does not open and the browser's own Ctrl+Click (open in new tab) is
//! gone. That is the cost of the gesture, and the settings page states it.
//!
//! Unmodified clicks are never swallowed, so normal use of every application is
//! unaffected while the feature is on. A modifier-held press and its release
//! belong to the lookup whole, so a drag with the modifier held does nothing:
//! that is the price of never leaving an application with half a gesture. The
//! hook still only fires a lookup for a press-release pair that stayed still.

use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::OnceLock;

use parking_lot::Mutex;
use serde::Serialize;

/// What happened to a captured click.
#[derive(Debug, Clone, Serialize)]
pub struct ClickCapture {
    pub x: i32,
    pub y: i32,
    pub modifier: String,
}

/// Modifier the user must hold while clicking.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClickModifier {
    Ctrl,
    Alt,
    Shift,
}

impl ClickModifier {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_lowercase().as_str() {
            "alt" => ClickModifier::Alt,
            "shift" => ClickModifier::Shift,
            _ => ClickModifier::Ctrl,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            ClickModifier::Ctrl => "Ctrl",
            ClickModifier::Alt => "Alt",
            ClickModifier::Shift => "Shift",
        }
    }
}

static ENABLED: AtomicBool = AtomicBool::new(false);
static MODIFIER: AtomicI32 = AtomicI32::new(0); // 0 ctrl, 1 alt, 2 shift
static RIGHT_BUTTON: AtomicBool = AtomicBool::new(false);
static PRESS_X: AtomicI32 = AtomicI32::new(0);
static PRESS_Y: AtomicI32 = AtomicI32::new(0);
static PRESSED: AtomicBool = AtomicBool::new(false);

/// Signature of the callback the hook invokes for a completed gesture.
type CaptureCallback = Box<dyn Fn(ClickCapture) + Send + Sync>;

static CALLBACK: OnceLock<Mutex<Option<CaptureCallback>>> = OnceLock::new();

#[cfg(target_os = "windows")]
pub fn install<F>(callback: F) -> Result<(), String>
where
    F: Fn(ClickCapture) + Send + Sync + 'static,
{
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowsHookExW, HHOOK, WH_MOUSE_LL};

    let slot = CALLBACK.get_or_init(|| Mutex::new(None));
    *slot.lock() = Some(Box::new(callback));

    // The hook must live on a thread with a message loop. Windows delivers
    // low-level hook callbacks to the installing thread, so this one parks in
    // GetMessage for the lifetime of the process.
    std::thread::Builder::new()
        .name("cyberwords-click-hook".into())
        .spawn(|| unsafe {
            let hook: HHOOK = match SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), None, 0) {
                Ok(hook) => hook,
                Err(error) => {
                    log::warn!("click hook could not be installed: {error}");
                    return;
                }
            };
            log::info!("click hook installed");
            let mut message = windows::Win32::UI::WindowsAndMessaging::MSG::default();
            while windows::Win32::UI::WindowsAndMessaging::GetMessageW(&mut message, None, 0, 0)
                .as_bool()
            {
                let _ = windows::Win32::UI::WindowsAndMessaging::TranslateMessage(&message);
                let _ = windows::Win32::UI::WindowsAndMessaging::DispatchMessageW(&message);
            }
            let _ = windows::Win32::UI::WindowsAndMessaging::UnhookWindowsHookEx(hook);
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn install<F>(_callback: F) -> Result<(), String>
where
    F: Fn(ClickCapture) + Send + Sync + 'static,
{
    Err("click capture is Windows only".into())
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn mouse_proc(code: i32, wparam: windows::Win32::Foundation::WPARAM, lparam: windows::Win32::Foundation::LPARAM) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_RBUTTONDOWN,
        WM_RBUTTONUP,
    };

    if code < 0 || !ENABLED.load(Ordering::Relaxed) {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
    let message = wparam.0 as u32;

    let right = RIGHT_BUTTON.load(Ordering::Relaxed);
    let (down_msg, up_msg) = if right {
        (WM_RBUTTONDOWN, WM_RBUTTONUP)
    } else {
        (WM_LBUTTONDOWN, WM_LBUTTONUP)
    };

    if message == down_msg {
        // Only the configured button, and only when the chosen modifier is
        // held. Checked at press time so the matching release is decided by
        // `PRESSED`, not by whether the modifier is still down.
        let modifier_down = match MODIFIER.load(Ordering::Relaxed) {
            1 => is_down(0x12), // VK_MENU
            2 => is_down(0x10), // VK_SHIFT
            _ => is_down(0x11), // VK_CONTROL
        };
        if !modifier_down {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        PRESS_X.store(info.pt.x, Ordering::Relaxed);
        PRESS_Y.store(info.pt.y, Ordering::Relaxed);
        PRESSED.store(true, Ordering::Relaxed);
        // Swallow the press together with the release. Delivering only the
        // press let the application start a drag it never saw end, which kept
        // the mouse captured: the selection followed the pointer and no other
        // window received hover.
        return LRESULT(1);
    }

    if message == up_msg && PRESSED.swap(false, Ordering::Relaxed) {
        let dx = (info.pt.x - PRESS_X.load(Ordering::Relaxed)).abs();
        let dy = (info.pt.y - PRESS_Y.load(Ordering::Relaxed)).abs();
        // The press was swallowed, so the release must be too, or the
        // application would receive an up it never saw come down.
        if dx > 4 || dy > 4 {
            return LRESULT(1);
        }
        let modifier = match MODIFIER.load(Ordering::Relaxed) {
            1 => "Alt",
            2 => "Shift",
            _ => "Ctrl",
        };
        if let Some(slot) = CALLBACK.get() {
            if let Some(callback) = slot.lock().as_ref() {
                callback(ClickCapture {
                    x: info.pt.x,
                    y: info.pt.y,
                    modifier: modifier.to_string(),
                });
            }
        }
        // Swallow the release so the app does not also act on the click.
        return LRESULT(1);
    }

    CallNextHookEx(None, code, wparam, lparam)
}

#[cfg(target_os = "windows")]
fn is_down(vk: i32) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    unsafe { (GetAsyncKeyState(vk) & 0x8000u16 as i16) != 0 }
}

/// Which mouse button triggers the gesture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClickButton {
    Left,
    Right,
}

impl ClickButton {
    pub fn parse(raw: &str) -> Self {
        if raw.trim().eq_ignore_ascii_case("right") {
            ClickButton::Right
        } else {
            ClickButton::Left
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            ClickButton::Left => "Left",
            ClickButton::Right => "Right",
        }
    }
}

/// Turn the gesture on or off without reinstalling the hook.
pub fn set_enabled(enabled: bool, modifier: ClickModifier, button: ClickButton) {
    RIGHT_BUTTON.store(button == ClickButton::Right, Ordering::Relaxed);
    MODIFIER.store(
        match modifier {
            ClickModifier::Ctrl => 0,
            ClickModifier::Alt => 1,
            ClickModifier::Shift => 2,
        },
        Ordering::Relaxed,
    );
    ENABLED.store(enabled, Ordering::Relaxed);
    log::info!(
        "click capture {} ({} + {} button)",
        if enabled { "enabled" } else { "disabled" },
        modifier.as_str(),
        button.as_str().to_lowercase()
    );
}

pub fn is_enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modifier_names() {
        assert_eq!(ClickModifier::parse("Ctrl"), ClickModifier::Ctrl);
        assert_eq!(ClickModifier::parse("ctrl"), ClickModifier::Ctrl);
        assert_eq!(ClickModifier::parse("Alt"), ClickModifier::Alt);
        assert_eq!(ClickModifier::parse("Shift"), ClickModifier::Shift);
        // Unknown values fall back to Ctrl rather than disabling capture.
        assert_eq!(ClickModifier::parse("Meta"), ClickModifier::Ctrl);
    }

    #[test]
    fn modifier_round_trips_through_str() {
        for modifier in [ClickModifier::Ctrl, ClickModifier::Alt, ClickModifier::Shift] {
            assert_eq!(ClickModifier::parse(modifier.as_str()), modifier);
        }
    }
}
