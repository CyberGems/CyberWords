//! Word capture under the mouse cursor.
//!
//! Windows exposes text through several unrelated mechanisms, and no single
//! one covers every application. The cascade below is ordered by how much
//! information each route returns, not by speed:
//!
//! 1. UI Automation `TextPattern` — browsers, Office, WinUI, Electron.
//!    Returns the real word with its text range, so selection is exact.
//!    The pattern is looked up on the element under the pointer and then on
//!    its ancestors: a link or a bare text node exposes none of its own
//!    while the document above it does.
//! 2. Classic Win32 `Edit`/`RichEdit` — `EM_CHARFROMPOS`. Notepad, older
//!    dialogs and anything built on raw common controls. Verified: UIA
//!    reports no TextPattern for these, so this route is not optional.
//! 3. MSAA `accValue`/`accName` — last resort for legacy accessibility
//!    providers. It only knows an object's whole name, never the word under
//!    the pointer, so a multi-word result is rejected rather than looked up
//!    as if it were a word.
//!
//! Every route is best-effort: a failure returns `None` and the next one
//! runs. Nothing here raises a dialog or blocks the caller for long.

use serde::Serialize;

/// Where a captured word came from, so the UI can be honest about confidence.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CaptureSource {
    /// UI Automation text range: exact word.
    Uia,
    /// Win32 edit control: exact word.
    Edit,
    /// MSAA value/name: may be a whole field, needs review.
    Msaa,
    /// Nothing usable was under the cursor.
    None,
}

#[derive(Debug, Clone, Serialize)]
pub struct Capture {
    /// The resolved word, already trimmed.
    pub word: String,
    /// Which route produced it.
    pub source: CaptureSource,
    /// How long the winning route took, in milliseconds.
    pub elapsed_ms: u128,
    /// Foreground process name, for diagnostics and future exclusions.
    pub process: String,
    /// Screen point the capture came from, so the word can be re-selected
    /// there later. `None` when the route cannot support that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point: Option<(i32, i32)>,
}

/// Strip punctuation that word-range expansion includes but a dictionary
/// lookup must not see. Keeps internal apostrophes and hyphens because those
/// are part of real words ("don't", "well-known").
pub fn clean_word(raw: &str) -> String {
    let trimmed = raw.trim();
    let cleaned = trimmed.trim_matches(|c: char| {
        !c.is_alphanumeric() && c != '\u{27}' && c != '\u{2019}' && c != '-'
    });
    // A lone hyphen or apostrophe is not a word.
    if cleaned.chars().any(|c| c.is_alphanumeric()) {
        cleaned.to_string()
    } else {
        String::new()
    }
}

/// Reduce provider text to a single word, or nothing.
///
/// No route here can say exactly which word the pointer is over when the
/// provider answers with a whole value, so text that still contains
/// whitespace is a field or a link label rather than the word that was
/// clicked. Rejecting it lets the next route try, and if none succeeds the
/// panel reports that no word was found instead of looking up a whole title.
pub fn one_word(raw: &str) -> Option<String> {
    let word = clean_word(raw);
    if word.is_empty() || word.chars().count() > 64 || word.chars().any(char::is_whitespace) {
        return None;
    }
    Some(word)
}

/// Locate the word that contains `offset` inside a single line of text.
///
/// Returns the character range in the line, so the caller can both read the
/// word and select it again. `offset` may point at whitespace or punctuation
/// when the cursor sits between words; in that case it walks outward a few
/// characters to the nearest word character, which is what a user means by
/// "the word here".
pub fn word_span_at_offset(line: &str, offset: usize) -> Option<(usize, usize)> {
    let chars: Vec<char> = line.chars().collect();
    if chars.is_empty() {
        return None;
    }
    let is_word = |c: char| c.is_alphanumeric() || c == '\u{27}' || c == '\u{2019}' || c == '-';

    let mut i = offset.min(chars.len() - 1);
    if !is_word(chars[i]) {
        let mut found = None;
        for distance in 1..40usize {
            if i >= distance && is_word(chars[i - distance]) {
                found = Some(i - distance);
                break;
            }
            if i + distance < chars.len() && is_word(chars[i + distance]) {
                found = Some(i + distance);
                break;
            }
        }
        i = found?;
    }

    let mut start = i;
    while start > 0 && is_word(chars[start - 1]) {
        start -= 1;
    }
    let mut end = i + 1;
    while end < chars.len() && is_word(chars[end]) {
        end += 1;
    }
    Some((start, end))
}

/// Extract the cleaned word that contains `offset` inside a single line.
pub fn word_at_offset(line: &str, offset: usize) -> String {
    let Some((start, end)) = word_span_at_offset(line, offset) else {
        return String::new();
    };
    let chars: Vec<char> = line.chars().collect();
    clean_word(&chars[start..end].iter().collect::<String>())
}

/// Name of the executable owning the foreground window.
pub fn foreground_process() -> String {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows::Win32::System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
            PROCESS_QUERY_LIMITED_INFORMATION,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return String::new();
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return String::new();
        }
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_FORMAT(0),
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = windows::Win32::Foundation::CloseHandle(handle);
        if ok.is_err() {
            return String::new();
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        full.rsplit(['\\', '/']).next().unwrap_or("").to_string()
    }
    #[cfg(not(target_os = "windows"))]
    {
        String::new()
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::{clean_word, one_word, word_span_at_offset, Capture, CaptureSource};
    use std::time::Instant;

    use uiautomation::patterns::UITextPattern;
    use uiautomation::types::{Point as UiaPoint, TextUnit};
    use uiautomation::{UIAutomation, UIElement};
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::UI::Controls::{
        EM_CHARFROMPOS, EM_GETLINE, EM_LINEINDEX, EM_LINEFROMCHAR, EM_SETSEL,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, SendMessageW, WindowFromPoint, WM_GETTEXTLENGTH,
    };

    /// Route 1: UI Automation text range at the cursor.
    pub fn via_uia(x: i32, y: i32) -> Option<Capture> {
        let started = Instant::now();
        let automation = UIAutomation::new().ok()?;
        let point = UiaPoint::new(x, y);
        let element = automation.element_from_point(point).ok()?;
        let pattern = text_pattern_at(&automation, &element)?;
        let range = pattern.get_range_from_point(point).ok()?;
        range.expand_to_enclosing_unit(TextUnit::Word).ok()?;
        let text = range.get_text(-1).ok()?;
        let word = one_word(&text)?;
        Some(Capture {
            word,
            source: CaptureSource::Uia,
            elapsed_ms: started.elapsed().as_millis(),
            process: String::new(),
            // UIA text ranges can be selected again, which is what makes the
            // Babylon-style highlight possible.
            point: Some((x, y)),
        })
    }

    /// The text pattern that governs `element`, walking up the control view
    /// when the element itself exposes none.
    ///
    /// A link is the common case: the pointer lands on a `Hyperlink`, which
    /// carries no pattern of its own, while the document above it does. The
    /// range from the same point still resolves to the word that was clicked,
    /// which is what keeps a link label or a video title from being captured
    /// whole.
    pub fn text_pattern_at(automation: &UIAutomation, element: &UIElement) -> Option<UITextPattern> {
        if let Ok(pattern) = element.get_pattern::<UITextPattern>() {
            return Some(pattern);
        }
        let walker = automation.get_control_view_walker().ok()?;
        let mut node = element.clone();
        for _ in 0..8 {
            let Ok(parent) = walker.get_parent(&node) else {
                return None;
            };
            if let Ok(pattern) = parent.get_pattern::<UITextPattern>() {
                return Some(pattern);
            }
            node = parent;
        }
        None
    }

    /// Decode the line copied by `EM_GETLINE`.
    ///
    /// Before the message, the first word of the buffer carries the capacity.
    /// `EM_GETLINE` overwrites that word with the first copied character and
    /// returns how many characters it copied, so the text starts at index 0 and
    /// must never skip the first element.
    pub(super) fn getline_text(buffer: &[u16], copied: usize) -> String {
        let length = copied.min(buffer.len());
        String::from_utf16_lossy(&buffer[..length])
    }

    /// The classic edit control under `x,y` plus the global character range of
    /// the word there. Capture and re-selection share it so both agree on the
    /// word and on where it sits.
    ///
    /// `EM_CHARFROMPOS` expects the coordinates PACKED into lParam through
    /// MAKELPARAM, not a pointer to POINTL. Passing a pointer silently
    /// returns -1 for every point; this was verified against a self-hosted
    /// EDIT control before being used here.
    fn edit_word_range(x: i32, y: i32) -> Option<(HWND, i32, i32, String)> {
        unsafe {
            let hwnd = WindowFromPoint(POINT { x, y });
            if hwnd.0.is_null() {
                return None;
            }
            let mut name_buf = [0u16; 256];
            let name_len = GetClassNameW(hwnd, &mut name_buf);
            let class = String::from_utf16_lossy(&name_buf[..name_len.max(0) as usize]);
            if !class.eq_ignore_ascii_case("Edit") && !class.contains("RichEdit") {
                return None;
            }

            let text_len = SendMessageW(hwnd, WM_GETTEXTLENGTH, None, None).0;
            if text_len <= 0 {
                return None;
            }

            let mut client = POINT { x, y };
            if !ScreenToClient(hwnd, &mut client).as_bool() {
                return None;
            }
            let packed = (((client.y as u32) & 0xFFFF) << 16) | ((client.x as u32) & 0xFFFF);
            let index = SendMessageW(
                hwnd,
                EM_CHARFROMPOS,
                Some(WPARAM(0)),
                Some(LPARAM(packed as isize)),
            )
            .0;
            if index < 0 {
                return None;
            }

            let line_index =
                SendMessageW(hwnd, EM_LINEFROMCHAR, Some(WPARAM(index as usize)), None).0;
            let line_start =
                SendMessageW(hwnd, EM_LINEINDEX, Some(WPARAM(line_index as usize)), None).0;

            // EM_GETLINE wants the buffer capacity in its first element and
            // overwrites it with the copied text; the copied line starts at
            // index 0 and has no terminating null character.
            let mut buffer = vec![0u16; 8192];
            buffer[0] = 8192;
            let copied = SendMessageW(
                hwnd,
                EM_GETLINE,
                Some(WPARAM(line_index as usize)),
                Some(LPARAM(buffer.as_mut_ptr() as isize)),
            )
            .0 as usize;
            if copied == 0 {
                return None;
            }
            let line = getline_text(&buffer, copied);

            let offset = (index - line_start).max(0) as usize;
            let (start, end) = word_span_at_offset(&line, offset)?;
            let chars: Vec<char> = line.chars().collect();
            let word = clean_word(&chars[start..end].iter().collect::<String>());
            if word.is_empty() {
                return None;
            }
            // The edit control indexes in UTF-16 units, so convert the prefix
            // instead of assuming one unit per character.
            let start_units: usize = chars[..start].iter().map(|c| c.len_utf16()).sum();
            let end_units: usize = chars[..end].iter().map(|c| c.len_utf16()).sum();
            Some((
                hwnd,
                line_start as i32 + start_units as i32,
                line_start as i32 + end_units as i32,
                word,
            ))
        }
    }

    /// Route 2: classic Win32 edit controls, which expose no UIA TextPattern.
    pub fn via_edit_control(x: i32, y: i32) -> Option<Capture> {
        let started = Instant::now();
        let (_, _, _, word) = edit_word_range(x, y)?;
        Some(Capture {
            word,
            source: CaptureSource::Edit,
            elapsed_ms: started.elapsed().as_millis(),
            process: String::new(),
            // The range is known, so `EM_SETSEL` can re-select it later.
            point: Some((x, y)),
        })
    }

    /// Re-select the word in a classic edit control with `EM_SETSEL`.
    pub fn select_edit_word_at(x: i32, y: i32) -> bool {
        let Some((hwnd, start, end, _)) = edit_word_range(x, y) else {
            return false;
        };
        unsafe {
            SendMessageW(
                hwnd,
                EM_SETSEL,
                Some(WPARAM(start as usize)),
                Some(LPARAM(end as isize)),
            );
        }
        true
    }

    /// Route 3: MSAA value or name. Last resort.
    pub fn via_msaa(x: i32, y: i32) -> Option<Capture> {
        use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
        use windows::Win32::System::Variant::VARIANT;
        use windows::Win32::UI::Accessibility::{AccessibleObjectFromPoint, IAccessible};

        let started = Instant::now();
        unsafe {
            // COM may already be initialised on this thread with a different
            // apartment model. Only an init this call performed can be
            // balanced by CoUninitialize, so record the answer instead of
            // uninitialising someone else's COM.
            let initialised = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let mut accessible: Option<IAccessible> = None;
            let mut child = VARIANT::default();
            let mut result = None;
            if AccessibleObjectFromPoint(POINT { x, y }, &mut accessible, &mut child).is_ok() {
                if let Some(acc) = accessible {
                    let mut text = String::new();
                    if let Ok(value) = acc.get_accValue(&child) {
                        text.push_str(&value.to_string());
                    }
                    if text.trim().is_empty() {
                        if let Ok(name) = acc.get_accName(&child) {
                            text.push_str(&name.to_string());
                        }
                    }
                    // MSAA reports the whole name or value of an object, so a
                    // value with whitespace is a link label or a field, not
                    // the word under the pointer, and is not used.
                    if let Some(word) = one_word(&text) {
                        result = Some(Capture {
                            word,
                            source: CaptureSource::Msaa,
                            elapsed_ms: started.elapsed().as_millis(),
                            process: String::new(),
                            point: None,
                        });
                    }
                }
            }
            if initialised {
                CoUninitialize();
            }
            result
        }
    }
}

/// Pick the first route that produced a capture and stamp the foreground
/// process on it.
///
/// Keeping the cascade in a small helper lets tests prove the order and that
/// later routes are never consulted once an earlier one succeeds. The real
/// Windows routes stay behind the closures, so they remain lazy.
#[cfg(target_os = "windows")]
fn choose_capture<U, E, M>(uia: U, edit: E, msaa: M, process: String) -> Capture
where
    U: FnOnce() -> Option<Capture>,
    E: FnOnce() -> Option<Capture>,
    M: FnOnce() -> Option<Capture>,
{
    let attempt = uia().or_else(edit).or_else(msaa);

    match attempt {
        Some(mut capture) => {
            capture.process = process;
            capture
        }
        None => Capture {
            word: String::new(),
            source: CaptureSource::None,
            elapsed_ms: 0,
            process,
            point: None,
        },
    }
}

/// Resolve the word under the given screen point, trying each route in order.
#[cfg(target_os = "windows")]
pub fn capture_at(x: i32, y: i32) -> Capture {
    let process = foreground_process();
    choose_capture(
        || win::via_uia(x, y),
        || win::via_edit_control(x, y),
        || win::via_msaa(x, y),
        process,
    )
}

#[cfg(not(target_os = "windows"))]
pub fn capture_at(_x: i32, _y: i32) -> Capture {
    Capture {
        word: String::new(),
        source: CaptureSource::None,
        elapsed_ms: 0,
        process: String::new(),
        point: None,
    }
}

/// Re-select the word at `x,y` in the application it came from.
///
/// This is the Babylon touch: the source text stays highlighted while the
/// panel is open, so the user sees exactly what was picked up.
///
/// It only works where the application supports UIA text selection. Measured
/// against real windows, which is why the return value is deliberately soft:
///
/// - Chromium and Edge: `select()` succeeds and the word is painted with the
///   normal blue selection, confirmed on screen. Chromium does not report that
///   selection back through its own `TextPattern`, so a read-back check would
///   wrongly call it a failure; the highlight is still there, which is what the
///   user sees.
/// - Firefox: many text nodes expose no usable `TextPattern`, so nothing
///   happens.
/// - Classic Win32 edit controls: no UIA range; the word is re-selected with
///   `EM_SETSEL`, the control's own selection message.
///
/// A `false` return means "the platform refused", not "the app broke", and the
/// caller must treat it as normal.
#[cfg(target_os = "windows")]
fn select_uia_word_at(x: i32, y: i32) -> bool {
    use uiautomation::types::{Point as UiaPoint, TextUnit};
    use uiautomation::UIAutomation;

    let Ok(automation) = UIAutomation::new() else {
        return false;
    };
    let point = UiaPoint::new(x, y);
    let Ok(element) = automation.element_from_point(point) else {
        return false;
    };
    let Some(pattern) = win::text_pattern_at(&automation, &element) else {
        return false;
    };
    let Ok(range) = pattern.get_range_from_point(point) else {
        return false;
    };
    if range.expand_to_enclosing_unit(TextUnit::Word).is_err() {
        return false;
    }
    range.select().is_ok()
}

#[cfg(target_os = "windows")]
pub fn select_word_at(x: i32, y: i32) -> bool {
    // UIA-capable applications expose a selectable text range.
    if select_uia_word_at(x, y) {
        return true;
    }
    // Classic edit controls expose no range, so fall back to their own way.
    win::select_edit_word_at(x, y)
}

#[cfg(not(target_os = "windows"))]
pub fn select_word_at(_x: i32, _y: i32) -> bool {
    false
}

/// Current cursor position in physical screen pixels.
#[cfg(target_os = "windows")]
pub fn cursor_position() -> (i32, i32) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut point);
    }
    (point.x, point.y)
}

#[cfg(not(target_os = "windows"))]
pub fn cursor_position() -> (i32, i32) {
    (0, 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_word_strips_surrounding_punctuation() {
        assert_eq!(clean_word(" (serendipity), "), "serendipity");
        assert_eq!(clean_word("\"quoted\""), "quoted");
        assert_eq!(clean_word("..."), "");
    }

    #[test]
    fn clean_word_keeps_internal_apostrophe_and_hyphen() {
        assert_eq!(clean_word("don't"), "don't");
        assert_eq!(clean_word("well-known"), "well-known");
        assert_eq!(clean_word("don\u{2019}t"), "don\u{2019}t");
    }

    #[test]
    fn one_word_rejects_whole_titles_and_fields() {
        // A provider that cannot point at the word returns the whole label;
        // that must never become the query.
        assert_eq!(one_word("Rick Astley - Never Gonna Give You Up"), None);
        assert_eq!(one_word("first\nsecond"), None);
        assert_eq!(one_word("serendipity,"), Some("serendipity".into()));
        assert_eq!(one_word("don't"), Some("don't".into()));
        assert_eq!(one_word("   "), None);
    }

    #[test]
    fn word_at_offset_finds_the_containing_word() {
        let line = "The serendipity of discovery";
        assert_eq!(word_at_offset(line, 0), "The");
        assert_eq!(word_at_offset(line, 6), "serendipity");
        assert_eq!(word_at_offset(line, 12), "serendipity");
        assert_eq!(word_at_offset(line, 23), "discovery");
    }

    #[test]
    fn word_at_offset_walks_out_of_whitespace() {
        let line = "The serendipity of discovery";
        // Offset 15 is the space after "serendipity".
        assert_eq!(word_at_offset(line, 15), "serendipity");
    }

    #[test]
    fn word_span_is_the_range_the_edit_route_selects() {
        let line = "The serendipity of discovery";
        assert_eq!(word_span_at_offset(line, 6), Some((4, 15)));
        assert_eq!(word_span_at_offset(line, 15), Some((4, 15)));
        assert_eq!(word_span_at_offset("", 0), None);
    }

    #[test]
    fn word_at_offset_handles_empty_and_out_of_range() {
        assert_eq!(word_at_offset("", 0), "");
        assert_eq!(word_at_offset("hello", 999), "hello");
    }

    #[cfg(target_os = "windows")]
    fn fake_capture(source: CaptureSource, word: &str) -> Capture {
        Capture {
            word: word.into(),
            source,
            elapsed_ms: 1,
            process: String::new(),
            point: None,
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn capture_cascade_prefers_uia_and_never_runs_later_routes() {
        use std::cell::Cell;

        let edit_calls = Cell::new(0);
        let msaa_calls = Cell::new(0);
        let capture = choose_capture(
            || Some(fake_capture(CaptureSource::Uia, "uia")),
            || {
                edit_calls.set(edit_calls.get() + 1);
                Some(fake_capture(CaptureSource::Edit, "edit"))
            },
            || {
                msaa_calls.set(msaa_calls.get() + 1);
                Some(fake_capture(CaptureSource::Msaa, "msaa"))
            },
            "app.exe".into(),
        );
        assert_eq!(capture.source, CaptureSource::Uia);
        assert_eq!(capture.word, "uia");
        assert_eq!(capture.process, "app.exe");
        assert_eq!(edit_calls.get(), 0, "edit route ran after UIA succeeded");
        assert_eq!(msaa_calls.get(), 0, "MSAA route ran after UIA succeeded");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn capture_cascade_falls_through_to_edit_then_msaa_and_none() {
        use std::cell::Cell;

        let msaa_calls = Cell::new(0);
        let edit = choose_capture(
            || None,
            || Some(fake_capture(CaptureSource::Edit, "edit")),
            || {
                msaa_calls.set(msaa_calls.get() + 1);
                Some(fake_capture(CaptureSource::Msaa, "msaa"))
            },
            "app.exe".into(),
        );
        assert_eq!(edit.source, CaptureSource::Edit);
        assert_eq!(edit.word, "edit");
        assert_eq!(edit.process, "app.exe");
        assert_eq!(msaa_calls.get(), 0, "MSAA route ran after Edit succeeded");

        let msaa = choose_capture(
            || None,
            || None,
            || Some(fake_capture(CaptureSource::Msaa, "msaa")),
            "app.exe".into(),
        );
        assert_eq!(msaa.source, CaptureSource::Msaa);
        assert_eq!(msaa.word, "msaa");
        assert_eq!(msaa.process, "app.exe");

        let none = choose_capture(|| None, || None, || None, "app.exe".into());
        assert_eq!(none.source, CaptureSource::None);
        assert_eq!(none.word, "");
        assert_eq!(none.process, "app.exe");
        assert_eq!(none.point, None);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn getline_text_keeps_the_first_character_and_stops_at_copied() {
        // EM_GETLINE overwrites the capacity word with the first copied
        // character, so the line starts at buffer[0].
        let units: Vec<u16> = "ñandú".encode_utf16().collect();
        assert_eq!(win::getline_text(&units, units.len()), "ñandú");
        assert_eq!(win::getline_text(&units, 1), "ñ");
        assert_eq!(win::getline_text(&units, 0), "");
        assert_eq!(
            win::getline_text(&[b'T' as u16, b'h' as u16, b'e' as u16], 3),
            "The"
        );
    }
}
