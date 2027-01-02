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
//!
//! A selection is a different question from "the word here", so it has its
//! own routes (`selection_at`): they ask the control that has keyboard focus,
//! not the point under the pointer, and only a selection of more than one word
//! counts. The lookup hotkey tries it before the pointer routes. UI Automation
//! and classic edit controls answer without touching the clipboard; an opt-in
//! clipboard route covers applications that expose neither.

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
    /// Text selected in the focused control: a phrase or a sentence.
    Selection,
    /// Nothing usable was under the cursor.
    None,
}

#[derive(Debug, Clone, Serialize)]
pub struct Capture {
    /// The resolved text, already trimmed: a word, or a phrase for a selection.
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

/// Longest selection a lookup accepts: the same line the lookup draws, so a
/// captured selection is never refused for its length.
pub const MAX_SELECTION_CHARS: usize = crate::lookup::MAX_QUERY_CHARS;

/// Characters that end a sentence, Western and CJK alike.
const SENTENCE_ENDS: [char; 7] = ['.', '!', '?', '。', '！', '？', '…'];

/// Punctuation that may follow a sentence end before the next word starts.
const SENTENCE_CLOSERS: [char; 4] = ['"', '\u{201D}', ')', ']'];

/// Turn a selection into text a lookup accepts, or `None`.
///
/// Only a selection of more than one word is used. A single selected word is
/// passed over on purpose: the lookup hotkey has always meant "the word under
/// the pointer", and a word selected earlier (a double click) must not steal
/// it. Line breaks and runs of spaces become single spaces, and a selection
/// longer than a lookup accepts is cut after a sentence.
pub fn selected_text(raw: &str) -> Option<String> {
    let words: Vec<&str> = raw.split_whitespace().collect();
    if words.len() < 2 {
        return None;
    }
    Some(cut_at_sentence(&words.join(" "), MAX_SELECTION_CHARS))
}

/// Cut `text` to at most `limit` characters without breaking a sentence.
///
/// The cut goes right after the last sentence end that fits, so a selection
/// longer than a lookup accepts still translates whole sentences; failing
/// that, at the last word boundary. Either way the first half is kept: cutting
/// down to one short sentence and discarding the rest would lose more than it
/// saves. Sentence ends are matched on the character alone, so a script that
/// writes no spaces (Japanese, Chinese) is cut as well as one that does.
pub fn cut_at_sentence(text: &str, limit: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= limit {
        return text.to_string();
    }
    let head = &chars[..limit];
    let floor = limit / 2;

    // After the last sentence end that fits, past any closing quote.
    if let Some(end) = (floor..head.len()).rev().find(|&i| SENTENCE_ENDS.contains(&head[i])) {
        let mut cut = end + 1;
        while cut < head.len() && SENTENCE_CLOSERS.contains(&head[cut]) {
            cut += 1;
        }
        return head[..cut].iter().collect();
    }

    // No sentence end in range: the last word boundary that fits, else a hard cut.
    match head.iter().rposition(|c| c.is_whitespace()) {
        Some(boundary) if boundary >= floor => {
            head[..boundary].iter().collect::<String>().trim_end().to_string()
        }
        _ => head.iter().collect(),
    }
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
    use super::{
        clean_word, one_word, selected_text, word_span_at_offset, Capture, CaptureSource,
        MAX_SELECTION_CHARS,
    };
    use std::time::{Duration, Instant};

    use uiautomation::patterns::UITextPattern;
    use uiautomation::types::{
        ControlType, Point as UiaPoint, TextPatternRangeEndpoint, TextUnit,
    };
    use uiautomation::{UIAutomation, UIElement};
    use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND, LPARAM, POINT, WPARAM};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData,
        GetClipboardSequenceNumber, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows::Win32::System::Ole::CF_UNICODETEXT;
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::Controls::{
        EM_CHARFROMPOS, EM_GETLINE, EM_GETSEL, EM_LINEINDEX, EM_LINEFROMCHAR, EM_SETSEL,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, GetAsyncKeyState, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_C, VK_CONTROL,
        VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
        SendMessageTimeoutW, SendMessageW, SMTO_ABORTIFHUNG, WindowFromPoint, GUITHREADINFO,
        WM_GETTEXT, WM_GETTEXTLENGTH,
    };

    /// Route 1: UI Automation text range at the cursor.
    pub fn via_uia(x: i32, y: i32) -> Option<Capture> {
        let started = Instant::now();
        let automation = UIAutomation::new().ok()?;
        let point = UiaPoint::new(x, y);
        let element = automation.element_from_point(point).ok()?;
        let pattern = text_pattern_for_point(&automation, &element)?;
        let word = word_under_point(&pattern, x, y)
            .or_else(|| {
                word_range_in_element(&pattern, &element, x, y)
                    .and_then(|(text, _)| one_word(&text))
            })
            .or_else(|| {
                word_range_in_document_at_point(&pattern, x, y)
                    .and_then(|(text, _)| one_word(&text))
            })?;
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

    /// How far above the element the text pattern may live.
    ///
    /// Firefox reports a link as a `Hyperlink` that exposes no text pattern;
    /// the document's pattern is the nearest ancestor, and the depth depends on
    /// how the page nests its elements. Measured on real Firefox windows: a
    /// link on the add-ons site sat nine control-view levels below it, and a
    /// YouTube title sits under the site's own custom elements as well. Eight
    /// was too low for both.
    const TEXT_PATTERN_ANCESTOR_LIMIT: usize = 32;

    /// The pointer may land in the gap between two words, a few pixels outside
    /// the rectangle of the word it expands to. That word is still the answer.
    const WORD_RECT_TOLERANCE_PX: f64 = 8.0;

    /// The selection that governs `element`, walking up the control view when
    /// the element itself exposes none.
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
        for _ in 0..TEXT_PATTERN_ANCESTOR_LIMIT {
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

    /// Nodes inspected while looking for a text pattern below the hit element.
    const TEXT_PATTERN_DESCENDANT_BUDGET: usize = 512;

    /// Depth limit for the descendant text-pattern search.
    const TEXT_PATTERN_DESCENDANT_DEPTH: usize = 8;

    /// First text pattern at or below `element`, breadth first.
    ///
    /// Chromium-based windows answer `ElementFromPoint` with a coarse `Pane`
    /// while their accessibility tree is cold, and that pane exposes no text
    /// pattern through its ancestors. The document pattern sits a couple of
    /// levels below it; querying it also wakes the provider's accessibility
    /// tree, so a click after idle still captures text.
    fn text_pattern_in_subtree(
        automation: &UIAutomation,
        element: &UIElement,
    ) -> Option<UITextPattern> {
        let walker = automation.get_control_view_walker().ok()?;
        let mut queue = std::collections::VecDeque::from([(element.clone(), 0usize)]);
        let mut inspected = 0usize;
        while let Some((node, depth)) = queue.pop_front() {
            if inspected >= TEXT_PATTERN_DESCENDANT_BUDGET {
                return None;
            }
            inspected += 1;
            if let Ok(pattern) = node.get_pattern::<UITextPattern>() {
                return Some(pattern);
            }
            if depth >= TEXT_PATTERN_DESCENDANT_DEPTH {
                continue;
            }
            let Ok(mut child) = walker.get_first_child(&node) else {
                continue;
            };
            loop {
                queue.push_back((child.clone(), depth + 1));
                match walker.get_next_sibling(&child) {
                    Ok(next) => child = next,
                    Err(_) => break,
                }
            }
        }
        None
    }

    /// Text pattern that governs the element at the pointer: first on the
    /// element or its ancestors, then below it for cold Chromium hit tests
    /// that return a coarse pane without a text pattern.
    pub(super) fn text_pattern_for_point(
        automation: &UIAutomation,
        element: &UIElement,
    ) -> Option<UITextPattern> {
        text_pattern_at(automation, element)
            .or_else(|| text_pattern_in_subtree(automation, element))
    }

    /// One rectangle of a text range: `left, top, width, height`.
    type RangeRect = (f64, f64, f64, f64);

    /// The word read at one point, with the range's rectangles when the
    /// provider reports any.
    type WordAtPoint = (String, Option<Vec<RangeRect>>);

    /// The word at `x,y`, expanding the range the pattern reports at the point.
    fn word_at_point(pattern: &UITextPattern, point: UiaPoint) -> Option<WordAtPoint> {
        let range = pattern.get_range_from_point(point).ok()?;
        range.expand_to_enclosing_unit(TextUnit::Word).ok()?;
        let text = range.get_text(-1).ok()?;
        let rects = range_rects(&range);
        Some((text, rects))
    }

    /// The word under the pointer, with a workaround for Firefox's high-DPI
    /// range lookup.
    ///
    /// Software renders `RangeFromPoint` with the point scaled by the screen's
    /// DPI factor (measured on Firefox 162 at 125 %: passing the physical screen
    /// point returned the last word of the document instead of the word under
    /// the pointer, while the point multiplied by 1.25 returned the right
    /// word). The range is accepted only when one of its rectangles lands at
    /// the pointer, so a provider that follows the specification (Chromium,
    /// Edge, WebView2) keeps using the physical point untouched, and the
    /// scaled point is tried only when the first answer is somewhere else.
    fn word_under_point(pattern: &UITextPattern, x: i32, y: i32) -> Option<String> {
        let (text, rects) = word_at_point(pattern, UiaPoint::new(x, y))?;
        if rects
            .as_deref()
            .is_none_or(|rects| rects_near_point(rects, x, y))
        {
            return one_word(&text);
        }

        // The range is not at the pointer: retry with the point compensated
        // for the window's DPI scale, and accept it only if its rectangle
        // covers the real pointer position.
        let scale = dpi_scale_at(x, y);
        if (scale - 1.0).abs() > 0.001 {
            let scaled = UiaPoint::new(
                (f64::from(x) * scale).round() as i32,
                (f64::from(y) * scale).round() as i32,
            );
            if let Some((scaled_text, scaled_rects)) = word_at_point(pattern, scaled) {
                if scaled_rects
                    .as_deref()
                    .is_some_and(|rects| rects_near_point(rects, x, y))
                {
                    if let Some(word) = one_word(&scaled_text) {
                        return Some(word);
                    }
                }
            }
        }
        // The provider reported a range somewhere else for both points. Its
        // hit test is broken (WorkBuddy's Chromium bridge answers every point
        // with the first word of the frame), so hand back nothing instead of
        // a distant word and let the document-line fallback try.
        None
    }

    /// Longest element name (in characters) used to locate a paragraph by text.
    const FALLBACK_NAME_MAX_CHARS: usize = 2048;

    /// How many occurrences of the same paragraph text may be tried.
    const FALLBACK_MAX_OCCURRENCES: usize = 4;

    /// Upper bound on words walked inside one element while locating a point.
    const FALLBACK_MAX_WORDS: usize = 120;

    /// Collapse runs of whitespace so an accessible name and the document
    /// text compare equal even when one uses line breaks or double spaces.
    fn normalized_spaces(text: &str) -> String {
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    /// Locate the word that contains `(x,y)` inside the element under the
    /// pointer without relying on `RangeFromPoint`.
    ///
    /// WorkBuddy's chat column exposes each message as a `Text` element whose
    /// `Name` is the message text. Its `RangeFromPoint` is broken and its
    /// document rectangles group whole paragraphs, so the line fallback below
    /// cannot map the pointer to a line there. `FindText` still finds the
    /// element's own text in the document, and walking that range by word
    /// supplies the rectangles that identify the clicked word.
    pub(super) fn word_range_in_element(
        pattern: &UITextPattern,
        element: &UIElement,
        x: i32,
        y: i32,
    ) -> Option<(String, uiautomation::patterns::UITextRange)> {
        if let Ok(control) = element.get_control_type() {
            if matches!(
                control,
                ControlType::Document | ControlType::Pane | ControlType::Window
            ) {
                return None;
            }
        }
        let name = element.get_name().ok()?;
        if name.trim().is_empty() || name.chars().count() > FALLBACK_NAME_MAX_CHARS {
            return None;
        }
        let wanted = normalized_spaces(&name);
        let element_rect = element.get_bounding_rectangle().ok();
        let search = pattern.get_document_range().ok()?;
        for attempt in 0..FALLBACK_MAX_OCCURRENCES {
            let found = search.find_text(&name, false, false).ok()?;
            let found_text = found.get_text(-1).unwrap_or_default();
            // Chromium's FindText can return an unrelated non-empty range
            // when the exact text is missing (truncated button labels). Only
            // accept an occurrence whose text matches the element's name.
            if normalized_spaces(&found_text) != wanted {
                return None;
            }
            let range_boxes = range_rects(&found);
            if let (Some(boxes), Some(rect)) = (range_boxes.as_deref(), element_rect.as_ref()) {
                if !rects_intersect_element(boxes, rect) {
                    // The same text exists elsewhere (another column, the
                    // other side of a split view); continue after this match.
                    if search
                        .move_endpoint_by_range(
                            TextPatternRangeEndpoint::Start,
                            &found,
                            TextPatternRangeEndpoint::End,
                        )
                        .is_err()
                    {
                        return None;
                    }
                    continue;
                }
            }
            // Keep `search` after this occurrence before walking `found` in place.
            let _ = search.move_endpoint_by_range(
                TextPatternRangeEndpoint::Start,
                &found,
                TextPatternRangeEndpoint::End,
            );
            if let Some(result) = word_in_range_at_point(found, &name, x, y) {
                return Some(result);
            }
            if attempt + 1 == FALLBACK_MAX_OCCURRENCES {
                break;
            }
        }
        None
    }

    /// Walk the words of a paragraph range and return the one whose rectangle
    /// holds the pointer, together with the range positioned on that word.
    fn word_in_range_at_point(
        range: uiautomation::patterns::UITextRange,
        name: &str,
        x: i32,
        y: i32,
    ) -> Option<(String, uiautomation::patterns::UITextRange)> {
        range.move_text(TextUnit::Word, 0).ok()?;
        let limit = (name.chars().count() + 2).min(FALLBACK_MAX_WORDS * 2);
        for _ in 0..limit {
            let text = range.get_text(-1).ok()?;
            let word_rects = range_rects(&range);
            if let Some(rects) = word_rects.as_deref() {
                if rects_near_point(rects, x, y) && one_word(&text).is_some() {
                    return Some((text, range));
                }
                // Reading order inside a paragraph runs top to bottom; once
                // the current word starts below the pointer, no later word
                // can cover it.
                if rects
                    .iter()
                    .all(|&(_, top, _, _)| top > f64::from(y) + WORD_RECT_TOLERANCE_PX)
                {
                    break;
                }
            }
            if range.move_text(TextUnit::Word, 1).ok()? == 0 {
                break;
            }
        }
        None
    }

    /// Whether any rectangle overlaps the element's bounding rectangle.
    pub(super) fn rects_intersect_element(
        rects: &[RangeRect],
        rect: &uiautomation::types::Rect,
    ) -> bool {
        let element_left = f64::from(rect.get_left());
        let element_top = f64::from(rect.get_top());
        let element_right = f64::from(rect.get_right());
        let element_bottom = f64::from(rect.get_bottom());
        rects.iter().any(|&(left, top, width, height)| {
            left < element_right
                && left + width > element_left
                && top < element_bottom
                && top + height > element_top
        })
    }

    /// Upper bound on words walked inside one line while locating a point.
    const FALLBACK_MAX_WORDS_PER_LINE: usize = 120;

    /// Maximum number of line-index corrections when a provider's line
    /// rectangles and line units do not start at the same offset.
    const FALLBACK_LINE_ADJUSTMENTS: usize = 6;

    /// Vertical distance from `y` to a rectangle (`0` when the row covers it).
    fn rect_vertical_distance(rect: RangeRect, y: i32) -> f64 {
        let (_, top, _, height) = rect;
        let py = f64::from(y);
        if py < top {
            top - py
        } else if py > top + height {
            py - (top + height)
        } else {
            0.0
        }
    }

    /// Horizontal distance from `x` to a rectangle (`0` when the column
    /// covers it).
    fn rect_horizontal_distance(rect: RangeRect, x: i32) -> f64 {
        let (left, _, width, _) = rect;
        let px = f64::from(x);
        if px < left {
            left - px
        } else if px > left + width {
            px - (left + width)
        } else {
            0.0
        }
    }

    /// Pick the line rectangle that most likely covers `(x,y)`.
    ///
    /// Rows within the click tolerance are compared by horizontal proximity
    /// first: a line in another column on the same row must not beat the line
    /// whose text is under the pointer just because one ends a couple of
    /// pixels above it. Only when no row is close does vertical proximity win.
    pub(super) fn closest_line_index(rects: &[RangeRect], x: i32, y: i32) -> Option<usize> {
        let on_pointer_row = rects
            .iter()
            .enumerate()
            .filter(|(_, rect)| rect_vertical_distance(**rect, y) <= WORD_RECT_TOLERANCE_PX)
            .min_by(|(_, left), (_, right)| {
                rect_horizontal_distance(**left, x)
                    .partial_cmp(&rect_horizontal_distance(**right, x))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(index, _)| index);
        if on_pointer_row.is_some() {
            return on_pointer_row;
        }
        rects
            .iter()
            .enumerate()
            .min_by(|(_, left), (_, right)| {
                let key = |rect: &RangeRect| {
                    rect_vertical_distance(*rect, y) * 1000.0
                        + rect_horizontal_distance(*rect, x)
                };
                key(left).partial_cmp(&key(right)).unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(index, _)| index)
    }

    /// Independent copy of a text range.
    fn clone_text_range(
        range: &uiautomation::patterns::UITextRange,
    ) -> Option<uiautomation::patterns::UITextRange> {
        unsafe { range.as_ref().Clone().ok().map(Into::into) }
    }

    /// Locate the word under `(x,y)` through the document's line and word
    /// ranges without calling `RangeFromPoint`.
    ///
    /// Some Chromium/Electron builds (observed in WorkBuddy 5.13, Electron 37)
    /// expose a working `TextPattern` for selection, `FindText` and range
    /// movement, but their `RangeFromPoint` answers with an empty range or the
    /// first word of the frame. The document range still reports one rectangle
    /// per line and supports `Move(Line, n)` and `Move(Word, n)`, so the line
    /// covering the pointer is moved to by index and its words are checked by
    /// their rectangles. This is the generic fallback for any UIA text
    /// provider whose hit test is unreliable.
    pub(super) fn word_range_in_document_at_point(
        pattern: &UITextPattern,
        x: i32,
        y: i32,
    ) -> Option<(String, uiautomation::patterns::UITextRange)> {
        let document = pattern.get_document_range().ok()?;
        let line_boxes = range_rects(&document)?;
        let mut guess = closest_line_index(&line_boxes, x, y)? as i32;
        let mut tried = Vec::with_capacity(FALLBACK_LINE_ADJUSTMENTS + 1);
        for _ in 0..=FALLBACK_LINE_ADJUSTMENTS {
            if guess < 0 || tried.contains(&guess) {
                return None;
            }
            tried.push(guess);
            let range = clone_text_range(&document)?;
            range.move_text(TextUnit::Line, guess).ok()?;
            let line_rects = range_rects(&range)?;
            if line_rects.iter().any(|&(_, top, _, height)| {
                let py = f64::from(y);
                py >= top - WORD_RECT_TOLERANCE_PX && py <= top + height + WORD_RECT_TOLERANCE_PX
            }) {
                return word_range_in_line_at_point(range, x, y);
            }
            let &(_, top, _, height) = line_rects.first()?;
            let center = top + height / 2.0;
            let delta = f64::from(y) - center;
            let step = if height > 1.0 {
                (delta / height).round() as i32
            } else if delta > 0.0 {
                1
            } else {
                -1
            };
            let next = guess + if step == 0 { if delta > 0.0 { 1 } else { -1 } } else { step };
            if next == guess {
                break;
            }
            guess = next;
        }
        None
    }

    /// Walk the words of one line range and return the one whose rectangles
    /// cover the pointer, together with the range positioned on that word.
    fn word_range_in_line_at_point(
        range: uiautomation::patterns::UITextRange,
        x: i32,
        y: i32,
    ) -> Option<(String, uiautomation::patterns::UITextRange)> {
        range.move_text(TextUnit::Word, 0).ok()?;
        for _ in 0..FALLBACK_MAX_WORDS_PER_LINE {
            let text = range.get_text(-1).ok()?;
            let word_rects = range_rects(&range);
            if let Some(rects) = word_rects.as_deref() {
                if rects_near_point(rects, x, y) && one_word(&text).is_some() {
                    return Some((text, range));
                }
                // Reading order inside a line runs top to bottom; once the
                // current word starts below the pointer, no later word can
                // cover it.
                if rects
                    .iter()
                    .all(|&(_, top, _, _)| top > f64::from(y) + WORD_RECT_TOLERANCE_PX)
                {
                    break;
                }
            }
            if range.move_text(TextUnit::Word, 1).ok()? == 0 {
                break;
            }
        }
        None
    }

    /// Whether any rectangle covers the pointer, with a small tolerance for a
    /// click in the gap between two words. Rectangles are `[left, top, width,
    /// height]` in the provider's screen coordinates.
    pub(super) fn rects_near_point(rects: &[(f64, f64, f64, f64)], x: i32, y: i32) -> bool {
        let (px, py) = (f64::from(x), f64::from(y));
        rects.iter().any(|&(left, top, width, height)| {
            px >= left - WORD_RECT_TOLERANCE_PX
                && px <= left + width + WORD_RECT_TOLERANCE_PX
                && py >= top - WORD_RECT_TOLERANCE_PX
                && py <= top + height + WORD_RECT_TOLERANCE_PX
        })
    }

    /// The screen rectangles of a text range. The provider allocates a
    /// `SAFEARRAY` of doubles (`left, top, width, height` per rectangle); it is
    /// released here. `None` when the provider reports none.
    pub(super) fn range_rects(range: &uiautomation::patterns::UITextRange) -> Option<Vec<RangeRect>> {
        unsafe {
            let array = range.as_ref().GetBoundingRectangles().ok()?;
            if array.is_null() {
                return None;
            }
            let count = (*array).rgsabound[0].cElements as usize;
            let data = (*array).pvData as *const f64;
            let mut rects = Vec::with_capacity(count / 4);
            for index in 0..count / 4 {
                let base = index * 4;
                rects.push((
                    *data.add(base),
                    *data.add(base + 1),
                    *data.add(base + 2),
                    *data.add(base + 3),
                ));
            }
            let _ = windows::Win32::System::Ole::SafeArrayDestroy(array);
            if rects.is_empty() {
                None
            } else {
                Some(rects)
            }
        }
    }

    /// Screen scale factor of the window under the pointer (1.0 at 100 %).
    fn dpi_scale_at(x: i32, y: i32) -> f64 {
        use windows::Win32::UI::HiDpi::GetDpiForWindow;

        unsafe {
            let hwnd = WindowFromPoint(POINT { x, y });
            if hwnd.0.is_null() {
                return 1.0;
            }
            let dpi = GetDpiForWindow(hwnd);
            if dpi == 0 {
                1.0
            } else {
                f64::from(dpi) / 96.0
            }
        }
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

    /// Text selected in the focused control through UI Automation.
    ///
    /// The focused element owns the selection the user just made, and its text
    /// pattern reports it as exact ranges: browsers, Office, WinUI and Electron
    /// answer here without touching the clipboard.
    pub fn selection_via_uia() -> Option<Capture> {
        let started = Instant::now();
        let automation = UIAutomation::new().ok()?;
        let element = automation.get_focused_element().ok()?;
        selection_in_element(&automation, &element, started)
    }

    /// The selection of one element, read through its text pattern. Split
    /// from finding the focused element, so a test can hand in its own control.
    ///
    /// A selection of several fragments (Ctrl+drag) arrives as several ranges
    /// and is joined with a space.
    pub fn selection_in_element(
        automation: &UIAutomation,
        element: &UIElement,
        started: Instant,
    ) -> Option<Capture> {
        let pattern = text_pattern_at(automation, element)?;
        let ranges = pattern.get_selection().ok()?;
        let mut parts = Vec::new();
        for range in ranges {
            // One character over the cap, so the cut can see the text is long.
            let text = range.get_text((MAX_SELECTION_CHARS + 1) as i32).ok()?;
            if !text.trim().is_empty() {
                parts.push(text);
            }
        }
        let word = selected_text(&parts.join(" "))?;
        Some(Capture {
            word,
            source: CaptureSource::Selection,
            elapsed_ms: started.elapsed().as_millis(),
            process: String::new(),
            // The text is already selected; there is nothing to highlight.
            point: None,
        })
    }

    /// Text selected in a classic edit control, read from the control itself
    /// since it reports no usable text pattern. Notepad and older dialogs
    /// answer here.
    pub fn selection_via_edit_control() -> Option<Capture> {
        let started = Instant::now();
        let word = selected_text(&edit_selection_text(focused_control()?)?)?;
        Some(Capture {
            word,
            source: CaptureSource::Selection,
            elapsed_ms: started.elapsed().as_millis(),
            process: String::new(),
            point: None,
        })
    }

    /// Console hosts and common terminal emulators. Ctrl+C in a terminal is an
    /// interrupt, not a copy, so the clipboard route never sends it there.
    const TERMINAL_PROCESSES: [&str; 13] = [
        "windowsterminal.exe",
        "wt.exe",
        "openconsole.exe",
        "conhost.exe",
        "cmd.exe",
        "powershell.exe",
        "pwsh.exe",
        "mintty.exe",
        "alacritty.exe",
        "wezterm-gui.exe",
        "kitty.exe",
        "hyper.exe",
        "tabby.exe",
    ];

    /// How long the route waits for the shortcut modifiers to be released.
    const MODIFIER_RELEASE_TIMEOUT_MS: u64 = 800;

    /// How long the source application gets to put the text on the clipboard.
    const CLIPBOARD_COPY_TIMEOUT_MS: u64 = 600;

    /// Poll interval while waiting for the clipboard to change.
    const CLIPBOARD_POLL_MS: u64 = 20;

    /// Longest clipboard text, in UTF-16 units, read for a selection. Enough
    /// for more than `MAX_SELECTION_CHARS` characters even with surrogate pairs.
    const MAX_CLIPBOARD_READ_UNITS: usize = (MAX_SELECTION_CHARS + 1) * 2;

    /// Whether the clipboard route may send Ctrl+C to `process`.
    ///
    /// An unknown process name is refused too: without knowing what the
    /// foreground app is, there is no way to rule out a terminal.
    pub(super) fn clipboard_copy_allowed(process: &str) -> bool {
        let name = process.trim().to_ascii_lowercase();
        !name.is_empty()
            && name != "cyberwords.exe"
            && !TERMINAL_PROCESSES.contains(&name.as_str())
    }

    /// Whether the current foreground window belongs to this process.
    fn foreground_is_own() -> bool {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null() {
                return true;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            pid != 0 && pid == GetCurrentProcessId()
        }
    }

    /// Wait until no modifier is physically held.
    ///
    /// The lookup shortcut itself uses modifiers (Ctrl, Alt or Shift). Sending
    /// Ctrl+C while one is still held would reach the application as
    /// Ctrl+Shift+C or Ctrl+Alt+C, never as a copy. Returns false on timeout.
    fn wait_for_modifiers_released(timeout: Duration) -> bool {
        let modifiers = [VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN];
        let started = Instant::now();
        loop {
            let held = modifiers
                .iter()
                .any(|vk| unsafe { GetAsyncKeyState(i32::from(vk.0)) } < 0);
            if !held {
                return true;
            }
            if started.elapsed() >= timeout {
                return false;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
    }

    /// Send a clean Ctrl+C to the foreground window.
    fn send_ctrl_c() {
        unsafe {
            keybd_event(VK_CONTROL.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
            keybd_event(VK_C.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
            keybd_event(VK_C.0 as u8, 0, KEYEVENTF_KEYUP, 0);
            keybd_event(VK_CONTROL.0 as u8, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    /// One clipboard format and its bytes, copied before Ctrl+C replaces the
    /// clipboard.
    pub(super) struct ClipboardFormat {
        format: u32,
        bytes: Vec<u8>,
    }

    /// Formats whose clipboard handle is not an HGLOBAL and therefore cannot
    /// be copied as bytes: GDI bitmaps, palettes, metafiles, owner-drawn
    /// formats and the private/GDI-object ranges. Text, files, DIB/PNG images,
    /// HTML and RTF are all HGLOBAL.
    pub(super) fn is_global_memory_format(format: u32) -> bool {
        !matches!(
            format,
            2 // CF_BITMAP
                | 3 // CF_METAFILEPICT
                | 9 // CF_PALETTE
                | 14 // CF_ENHMETAFILE
                | 0x0080 // CF_OWNERDISPLAY
                | 0x0082 // CF_DSPBITMAP
                | 0x0083 // CF_DSPMETAFILEPICT
                | 0x008E // CF_DSPENHMETAFILE
        ) && !(0x0200..=0x03FF).contains(&format) // CF_PRIVATEFIRST..CF_GDIOBJLAST
    }

    /// Copy every HGLOBAL clipboard format into owned memory while the
    /// clipboard is open. Taking the bytes rather than an OLE clipboard
    /// pointer is what lets the copy survive Ctrl+C replacing the clipboard.
    unsafe fn collect_clipboard_formats() -> Vec<ClipboardFormat> {
        let mut formats = Vec::new();
        let mut format = EnumClipboardFormats(0);
        while format != 0 {
            if is_global_memory_format(format) {
                if let Some(bytes) = clipboard_format_bytes(format) {
                    formats.push(ClipboardFormat { format, bytes });
                }
            }
            format = EnumClipboardFormats(format);
        }
        formats
    }

    unsafe fn clipboard_format_bytes(format: u32) -> Option<Vec<u8>> {
        let handle = GetClipboardData(format).ok()?;
        let global = HGLOBAL(handle.0);
        let pointer = GlobalLock(global) as *const u8;
        if pointer.is_null() {
            return None;
        }
        let size = GlobalSize(global);
        let bytes = if size == 0 {
            Vec::new()
        } else {
            std::slice::from_raw_parts(pointer, size).to_vec()
        };
        let _ = GlobalUnlock(global);
        Some(bytes)
    }

    /// Snapshot the clipboard, retrying briefly while another application
    /// holds it open. `None` means the clipboard could not be read and the
    /// route must not overwrite it.
    pub(super) fn snapshot_clipboard() -> Option<Vec<ClipboardFormat>> {
        for _ in 0..10 {
            unsafe {
                if OpenClipboard(None).is_ok() {
                    let snapshot = collect_clipboard_formats();
                    let _ = CloseClipboard();
                    return Some(snapshot);
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        None
    }

    /// Put `snapshot` back on the clipboard as static data owned by Windows.
    pub(super) fn restore_clipboard(snapshot: &[ClipboardFormat]) -> Result<(), String> {
        for _ in 0..10 {
            unsafe {
                if OpenClipboard(None).is_ok() {
                    let result = restore_clipboard_formats(snapshot);
                    let _ = CloseClipboard();
                    return result;
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Err("the clipboard stayed busy".into())
    }

    unsafe fn restore_clipboard_formats(snapshot: &[ClipboardFormat]) -> Result<(), String> {
        EmptyClipboard().map_err(|error| format!("EmptyClipboard: {error}"))?;
        for entry in snapshot {
            let size = entry.bytes.len().max(1);
            let global = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, size)
                .map_err(|error| format!("GlobalAlloc: {error}"))?;
            let pointer = GlobalLock(global) as *mut u8;
            if pointer.is_null() {
                return Err("GlobalLock returned null".into());
            }
            if !entry.bytes.is_empty() {
                std::ptr::copy_nonoverlapping(entry.bytes.as_ptr(), pointer, entry.bytes.len());
            }
            let _ = GlobalUnlock(global);
            SetClipboardData(entry.format, Some(HANDLE(global.0)))
                .map_err(|error| format!("SetClipboardData({}): {error}", entry.format))?;
        }
        Ok(())
    }

    /// Read the Unicode text on the clipboard, retrying briefly while another
    /// application still holds it open.
    pub(super) fn read_unicode_clipboard() -> Option<String> {
        for _ in 0..10 {
            unsafe {
                if OpenClipboard(None).is_ok() {
                    let text = GetClipboardData(u32::from(CF_UNICODETEXT.0))
                        .ok()
                        .and_then(|handle| read_clipboard_handle(handle));
                    let _ = CloseClipboard();
                    return text;
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        None
    }

    /// Copy the text behind a clipboard handle while the clipboard is open.
    unsafe fn read_clipboard_handle(handle: HANDLE) -> Option<String> {
        let global = HGLOBAL(handle.0);
        let pointer = GlobalLock(global) as *const u16;
        if pointer.is_null() {
            return None;
        }
        let mut units = Vec::new();
        for index in 0..MAX_CLIPBOARD_READ_UNITS {
            let unit = *pointer.add(index);
            if unit == 0 {
                break;
            }
            units.push(unit);
        }
        let _ = GlobalUnlock(global);
        if units.is_empty() {
            None
        } else {
            Some(String::from_utf16_lossy(&units))
        }
    }

    /// Wait until Ctrl+C changed the clipboard and read the copied text.
    fn wait_for_copied_text(sequence_before: u32) -> Option<String> {
        let deadline = Instant::now() + Duration::from_millis(CLIPBOARD_COPY_TIMEOUT_MS);
        let mut changed_at: Option<Instant> = None;
        loop {
            if unsafe { GetClipboardSequenceNumber() } != sequence_before {
                if let Some(text) = read_unicode_clipboard() {
                    return Some(text);
                }
                // Changed to something without text (an image, files). Give it
                // a moment in case formats arrive separately, then stop.
                if changed_at.get_or_insert_with(Instant::now).elapsed()
                    >= Duration::from_millis(150)
                {
                    return None;
                }
            }
            if Instant::now() >= deadline {
                return None;
            }
            std::thread::sleep(Duration::from_millis(CLIPBOARD_POLL_MS));
        }
    }

    /// Route 4: copy the selection with Ctrl+C when no accessibility route can
    /// read it, then restore the previous clipboard.
    ///
    /// Runs on its own thread so the clipboard waits never block the caller.
    /// The route refuses to run when it cannot snapshot the current clipboard,
    /// because losing what the user had copied is worse than a missing lookup.
    pub fn selection_via_clipboard(process: &str) -> Option<Capture> {
        if foreground_is_own() || !clipboard_copy_allowed(process) {
            return None;
        }
        let worker = std::thread::Builder::new()
            .name("cyberwords-clipboard".into())
            .spawn(clipboard_selection_worker)
            .ok()?;
        worker.join().ok()?
    }

    fn clipboard_selection_worker() -> Option<Capture> {
        let started = Instant::now();
        let foreground = unsafe { GetForegroundWindow() };
        if foreground.0.is_null() {
            return None;
        }
        // Snapshot before touching the clipboard. If the existing contents
        // cannot be captured, refuse rather than lose them.
        let snapshot = snapshot_clipboard()?;
        let sequence_before = unsafe { GetClipboardSequenceNumber() };

        // The hotkey is still held when this route starts. Sending Ctrl+C
        // while a modifier is physically down would reach the app as
        // Ctrl+Shift+C or Ctrl+Alt+C, so wait for every modifier to come up.
        if !wait_for_modifiers_released(Duration::from_millis(MODIFIER_RELEASE_TIMEOUT_MS)) {
            return None;
        }
        // Focus may have moved while waiting: copy only from the window the
        // user had focused when the shortcut was pressed, and never ourselves.
        if unsafe { GetForegroundWindow() } != foreground || foreground_is_own() {
            return None;
        }

        send_ctrl_c();
        let copied = wait_for_copied_text(sequence_before);
        if unsafe { GetClipboardSequenceNumber() } != sequence_before {
            if let Err(error) = restore_clipboard(&snapshot) {
                log::warn!("clipboard restore failed: {error}");
            }
        }
        let word = selected_text(copied.as_deref()?)?;
        Some(Capture {
            word,
            source: CaptureSource::Selection,
            elapsed_ms: started.elapsed().as_millis(),
            process: String::new(),
            point: None,
        })
    }

    /// Write `text` as the clipboard's Unicode text. Test-only helper for the
    /// ignored snapshot round-trip check.
    #[cfg(test)]
    pub(super) fn write_clipboard_text(text: &str) -> bool {
        use windows::Win32::System::DataExchange::{EmptyClipboard, SetClipboardData};
        use windows::Win32::System::Memory::{GlobalAlloc, GMEM_MOVEABLE};

        unsafe {
            if OpenClipboard(None).is_err() {
                return false;
            }
            let mut written = false;
            if EmptyClipboard().is_ok() {
                let units: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
                if let Ok(global) = GlobalAlloc(GMEM_MOVEABLE, units.len() * 2) {
                    let pointer = GlobalLock(global) as *mut u16;
                    if !pointer.is_null() {
                        std::ptr::copy_nonoverlapping(units.as_ptr(), pointer, units.len());
                        let _ = GlobalUnlock(global);
                        written = SetClipboardData(
                            u32::from(CF_UNICODETEXT.0),
                            Some(HANDLE(global.0)),
                        )
                        .is_ok();
                    }
                }
            }
            let _ = CloseClipboard();
            written
        }
    }

    /// Milliseconds a classic control gets to answer before it is given up on.
    const EDIT_TIMEOUT_MS: u32 = 500;

    /// Longest control text, in UTF-16 units, that is read to reach a selection.
    /// A selection further into a document is simply not captured.
    const MAX_EDIT_READ_UNITS: usize = 1 << 20;

    /// `SendMessageTimeoutW` behind one signature. The control gets
    /// `EDIT_TIMEOUT_MS` to answer and a hung one is given up on at once,
    /// instead of parking the capture thread. A zero result is ambiguous (a
    /// timeout reports zero too, and so does a successful `EM_GETSEL`), so
    /// every caller validates its own output rather than the return value.
    fn send_message(hwnd: HWND, message: u32, wparam: usize, lparam: isize) -> isize {
        let mut result = 0_isize;
        unsafe {
            let _ = SendMessageTimeoutW(
                hwnd,
                message,
                WPARAM(wparam),
                LPARAM(lparam),
                SMTO_ABORTIFHUNG,
                EDIT_TIMEOUT_MS,
                Some(&mut result as *mut isize as *mut usize),
            );
        }
        result
    }

    /// The control that has keyboard focus in the foreground window.
    ///
    /// `GetFocus` only answers for the calling thread, so the foreground
    /// window's thread is asked through `GetGUIThreadInfo` instead.
    fn focused_control() -> Option<HWND> {
        unsafe {
            let foreground = GetForegroundWindow();
            if foreground.0.is_null() {
                return None;
            }
            focused_control_of(GetWindowThreadProcessId(foreground, None))
        }
    }

    /// The control that has keyboard focus in `thread`'s input queue.
    pub fn focused_control_of(thread: u32) -> Option<HWND> {
        unsafe {
            let mut info = GUITHREADINFO {
                cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            GetGUIThreadInfo(thread, &mut info).ok()?;
            let focus = info.hwndFocus;
            if focus.0.is_null() {
                None
            } else {
                Some(focus)
            }
        }
    }

    /// The selected text of a classic edit control.
    pub fn edit_selection_text(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut name_buf = [0u16; 256];
            let name_len = GetClassNameW(hwnd, &mut name_buf);
            let class = String::from_utf16_lossy(&name_buf[..name_len.max(0) as usize]);
            if !class.eq_ignore_ascii_case("Edit") && !class.contains("RichEdit") {
                return None;
            }

            // EM_GETSEL writes both ends through its parameters. They start
            // out of range so a message that was never delivered is told apart
            // from an empty selection, which also reports equal ends.
            let mut start = u32::MAX;
            let mut end = u32::MAX;
            send_message(
                hwnd,
                EM_GETSEL,
                &mut start as *mut u32 as usize,
                &mut end as *mut u32 as isize,
            );
            if start == u32::MAX || end == u32::MAX || end <= start {
                return None;
            }

            // The ends index the control's own UTF-16 text. Only the text up
            // to the end of the selection is read, so a long document is not
            // copied whole, and the buffer is never larger than the cap below.
            let end = end as usize;
            if end > MAX_EDIT_READ_UNITS {
                return None;
            }
            let mut buffer = vec![0u16; end + 1];
            let copied = send_message(
                hwnd,
                WM_GETTEXT,
                buffer.len(),
                buffer.as_mut_ptr() as isize,
            ) as usize;
            let copied = copied.min(buffer.len());
            let start = (start as usize).min(copied);
            let end = end.min(copied);
            if end <= start {
                return None;
            }
            Some(String::from_utf16_lossy(&buffer[start..end]))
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

/// Text selected in the control that has keyboard focus, when the selection
/// says more than one word. UI Automation first, classic edit controls second,
/// and, only when `allow_clipboard` is on, a Ctrl+C round trip through the
/// clipboard as the last resort. The result is empty
/// (`CaptureSource::None`) when nothing is selected, and the caller then falls
/// back to the word under the pointer.
#[cfg(target_os = "windows")]
pub fn selection_at(allow_clipboard: bool) -> Capture {
    let process = foreground_process();
    let mut selected = win::selection_via_uia().or_else(win::selection_via_edit_control);
    if selected.is_none() && allow_clipboard {
        selected = win::selection_via_clipboard(&process);
    }
    match selected {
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

#[cfg(not(target_os = "windows"))]
pub fn selection_at(_allow_clipboard: bool) -> Capture {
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
    let Some(pattern) = win::text_pattern_for_point(&automation, &element) else {
        return false;
    };
    if let Ok(range) = pattern.get_range_from_point(point) {
        if range.expand_to_enclosing_unit(TextUnit::Word).is_ok() {
            let text = range.get_text(-1).unwrap_or_default();
            let rects = win::range_rects(&range);
            let hits_pointer = rects
                .as_deref()
                .is_none_or(|list| win::rects_near_point(list, x, y));
            if !text.trim().is_empty() && hits_pointer && range.select().is_ok() {
                return true;
            }
        }
    }
    // WorkBuddy and similar Chromium builds answer RangeFromPoint with an
    // empty range; try the hit element's own text first (the chat column),
    // then locate the same word through the document's line ranges so the
    // highlight still lands on the captured word.
    win::word_range_in_element(&pattern, &element, x, y)
        .or_else(|| win::word_range_in_document_at_point(&pattern, x, y))
        .is_some_and(|(_, range)| range.select().is_ok())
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

    /// A single selected word is passed over: the hotkey keeps meaning "the
    /// word under the pointer", and a word selected earlier must not steal it.
    #[test]
    fn a_selection_needs_more_than_one_word() {
        assert_eq!(selected_text(""), None);
        assert_eq!(selected_text("   "), None);
        assert_eq!(selected_text("word"), None);
        assert_eq!(selected_text("  word  "), None);
        assert_eq!(selected_text("give up").as_deref(), Some("give up"));
    }

    /// Line breaks and runs of spaces collapse, so a selection made across
    /// lines is looked up as one line of text.
    #[test]
    fn a_selection_becomes_one_line() {
        assert_eq!(
            selected_text("  hello \n\t world  again ").as_deref(),
            Some("hello world again")
        );
    }

    #[test]
    fn a_short_selection_is_kept_whole() {
        let text = "The quick brown fox jumps over the lazy dog.";
        assert_eq!(cut_at_sentence(text, 100), text);
    }

    /// A long selection is cut after the last sentence that fits, never in
    /// the middle of one, and a closing quote stays with its sentence. The
    /// sentences are built long enough to reach the second half of the limit,
    /// which is the only place the rule applies.
    #[test]
    fn a_long_selection_is_cut_after_a_sentence() {
        let first = format!("{}.", "a".repeat(70));
        let run_on = format!("{first} Second sentence here. {}", "t".repeat(600));
        assert_eq!(
            cut_at_sentence(&run_on, 100),
            format!("{first} Second sentence here.")
        );

        let lead = "x".repeat(80);
        let quoted = format!("{lead} He said \"hello.\" Then {}", "t".repeat(600));
        assert_eq!(cut_at_sentence(&quoted, 100), format!("{lead} He said \"hello.\""));
    }

    /// A script that writes no spaces is cut at its own sentence marks.
    #[test]
    fn a_selection_without_spaces_is_cut_at_its_sentence_mark() {
        let text = format!("今日はいい天気ですね。散歩に行きましょう。{}", "晴".repeat(300));
        // 19 characters would stop inside the second sentence; the first mark
        // sits at character 11.
        assert_eq!(cut_at_sentence(&text, 19), "今日はいい天気ですね。");
    }

    /// With no sentence end in the second half, the cut falls back to a word
    /// boundary, and it never shrinks below half of the limit.
    #[test]
    fn without_a_sentence_the_cut_goes_to_a_word_boundary() {
        let words = "abcde ".repeat(200);
        assert_eq!(cut_at_sentence(&words, 100), "abcde ".repeat(16).trim_end());

        // A sentence end in the first half alone is not worth cutting down to.
        let early = format!("A. {}", "b".repeat(500));
        assert_eq!(cut_at_sentence(&early, 100).chars().count(), 100);
    }

    /// The cap is the lookup's own, so a captured selection is never refused.
    #[test]
    fn a_selection_over_the_cap_is_shortened_to_fit_a_lookup() {
        let long = "word ".repeat(200);
        let selected = selected_text(&long).expect("a long selection is still used");
        assert!(selected.chars().count() <= MAX_SELECTION_CHARS);
        assert!(
            selected.ends_with("word") && !selected.ends_with(' '),
            "the cut is not at a word boundary: {selected}"
        );
    }

    /// A repeated paragraph string is only accepted when its range overlaps
    /// the element under the pointer; the same text in another column must not
    /// supply the word rectangles.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_fallback_paragraph_must_overlap_the_element() {
        use super::win::rects_intersect_element;
        use uiautomation::types::Rect;

        let element = Rect::new(100, 200, 400, 260);
        assert!(rects_intersect_element(&[(120.0, 210.0, 80.0, 20.0)], &element));
        assert!(rects_intersect_element(
            &[(50.0, 180.0, 70.0, 30.0)],
            &element
        ));
        assert!(!rects_intersect_element(
            &[(500.0, 210.0, 80.0, 20.0)],
            &element
        ));
        assert!(!rects_intersect_element(
            &[(120.0, 300.0, 80.0, 20.0)],
            &element
        ));
    }

    /// A line hint from the same row is chosen before a line in another
    /// column: WorkBuddy's document rectangles include lines from the whole
    /// window, and the click can land a couple of pixels below the text row.
    #[cfg(target_os = "windows")]
    #[test]
    fn the_closest_line_prefers_the_same_row_then_proximity() {
        let rows = [
            (-1776.0, 431.0, 448.0, 29.0),
            (-1776.0, 481.0, 443.0, 28.0),
            (-1776.0, 530.0, 439.0, 29.0),
            (-1329.0, 548.0, 115.0, 68.0),
        ];
        assert_eq!(super::win::closest_line_index(&rows, -1650, 550), Some(2));
        assert_eq!(super::win::closest_line_index(&rows, -1300, 550), Some(3));
        // Two pixels below the text row still belongs to that row.
        assert_eq!(super::win::closest_line_index(&rows, -1650, 561), Some(2));
        // Far below all rows, vertical proximity decides.
        assert_eq!(super::win::closest_line_index(&rows, -1650, 700), Some(3));
    }

    #[test]
    fn word_at_offset_finds_the_containing_word() {        let line = "The serendipity of discovery";
        assert_eq!(word_at_offset(line, 0), "The");
        assert_eq!(word_at_offset(line, 6), "serendipity");
        assert_eq!(word_at_offset(line, 12), "serendipity");
        assert_eq!(word_at_offset(line, 23), "discovery");
    }

    /// The clipboard route sends Ctrl+C, which is an interrupt in a console
    /// and must never reach one, nor our own panel.
    #[cfg(target_os = "windows")]
    #[test]
    fn known_terminals_and_ourselves_are_not_sent_ctrl_c() {
        for process in [
            "WindowsTerminal.exe",
            "cmd.exe",
            "powershell.exe",
            "pwsh.exe",
            "conhost.exe",
            "mintty.exe",
        ] {
            assert!(
                !win::clipboard_copy_allowed(process),
                "{process} must not receive Ctrl+C"
            );
        }
        assert!(win::clipboard_copy_allowed("notepad.exe"));
        assert!(win::clipboard_copy_allowed("WINWORD.EXE"));
        assert!(!win::clipboard_copy_allowed("CyberWords.exe"));
        assert!(!win::clipboard_copy_allowed(""));
    }

    /// Only HGLOBAL formats can be copied as bytes; GDI handles and the
    /// private ranges are passed over instead of being read as memory.
    #[cfg(target_os = "windows")]
    #[test]
    fn non_global_clipboard_handles_are_not_copied_as_bytes() {
        assert!(win::is_global_memory_format(13), "CF_UNICODETEXT is HGLOBAL");
        assert!(win::is_global_memory_format(8), "CF_DIB is HGLOBAL");
        assert!(win::is_global_memory_format(15), "CF_HDROP is HGLOBAL");
        assert!(win::is_global_memory_format(0xC000), "registered formats are HGLOBAL");
        assert!(!win::is_global_memory_format(2), "CF_BITMAP is a GDI handle");
        assert!(!win::is_global_memory_format(0x0082), "CF_DSPBITMAP is a GDI handle");
        assert!(!win::is_global_memory_format(0x0200), "private formats are owner handles");
        assert!(!win::is_global_memory_format(0x0300), "GDI-object formats are handles");
    }

    /// The clipboard snapshot must survive writing new text and restore the
    /// previous clipboard in full. Touches the real clipboard, so it is opt-in:
    /// `cargo test -- --ignored clipboard_snapshot`.
    #[cfg(target_os = "windows")]
    #[test]
    #[ignore = "replaces the real clipboard for a moment"]
    fn clipboard_snapshot_restores_the_real_clipboard() {
        let snapshot = win::snapshot_clipboard().expect("clipboard should be readable");
        let before = win::read_unicode_clipboard();
        assert!(
            win::write_clipboard_text("cyberwords clipboard test"),
            "the test writer failed"
        );
        assert_eq!(
            win::read_unicode_clipboard().as_deref(),
            Some("cyberwords clipboard test")
        );
        win::restore_clipboard(&snapshot).expect("the clipboard restore should succeed");
        assert_eq!(
            win::read_unicode_clipboard(),
            before,
            "the previous clipboard text was not restored"
        );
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

    /// The UIA word range is accepted only when a rectangle of it holds the
    /// pointer, with a small tolerance for a click in the gap between words.
    /// Firefox's high-DPI range lookup returns a word at the end of the
    /// document instead, far from the pointer.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_word_rectangle_must_hold_the_pointer() {
        use super::win::rects_near_point;

        let word = (170.0, 397.0, 52.0, 20.0);
        assert!(rects_near_point(&[word], 198, 406), "a point inside the word");
        // A click in the gap just after the word is still that word.
        assert!(rects_near_point(&[word], 228, 406), "a point in the next gap");
        // The bogus end-of-document word sits far from the pointer.
        assert!(!rects_near_point(&[word], 263, 406), "a word far along the line");
        assert!(!rects_near_point(&[word], 198, 300), "a word on another line");
        // A wrapped word reports one rectangle per line; any of them counts.
        let second = (300.0, 500.0, 40.0, 20.0);
        assert!(rects_near_point(&[word, second], 310, 505));
    }

    /// A classic Win32 edit control on this thread holding `text`, the same
    /// class Notepad uses.
    #[cfg(target_os = "windows")]
    fn hosted_edit(text: &str) -> windows::Win32::Foundation::HWND {
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, SendMessageW, WINDOW_EX_STYLE, WM_SETTEXT, WS_OVERLAPPED,
        };
        use windows::core::w;

        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("EDIT"),
                None,
                WS_OVERLAPPED,
                0,
                0,
                400,
                100,
                None,
                None,
                None,
                None,
            )
            .expect("the EDIT class is registered by the system");
            // The text is set after creation rather than through the creation
            // parameters: the control did not take it from there.
            SendMessageW(
                hwnd,
                WM_SETTEXT,
                None,
                Some(windows::Win32::Foundation::LPARAM(wide.as_ptr() as isize)),
            );
            hwnd
        }
    }

    /// The edit route against a real control: the focused control of a thread
    /// is found, the selection ends are read, and only the text up to the end
    /// of the selection is copied.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_classic_edit_control_reports_its_selection() {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::System::Threading::GetCurrentThreadId;
        use windows::Win32::UI::Controls::EM_SETSEL;
        use windows::Win32::UI::Input::KeyboardAndMouse::SetFocus;
        use windows::Win32::UI::WindowsAndMessaging::{DestroyWindow, SendMessageW};

        let phrase = "quick brown fox jumps over the lazy dog";
        let text = format!("The {phrase}. A second sentence follows.");
        let start = text.find(phrase).unwrap();
        let end = start + phrase.len();
        let hwnd = hosted_edit(&text);
        unsafe {
            let _ = SetFocus(Some(hwnd));
            assert_eq!(
                win::focused_control_of(GetCurrentThreadId()),
                Some(hwnd),
                "the focused control of this thread was not found"
            );

            SendMessageW(hwnd, EM_SETSEL, Some(WPARAM(start)), Some(LPARAM(end as isize)));
            assert_eq!(
                win::edit_selection_text(hwnd).as_deref(),
                Some(phrase),
                "the selection was not read from the control"
            );
            assert_eq!(selected_text(&win::edit_selection_text(hwnd).unwrap()).as_deref(), Some(phrase));

            // One selected word is not a phrase, so nothing is looked up.
            SendMessageW(hwnd, EM_SETSEL, Some(WPARAM(start)), Some(LPARAM(start as isize + 5)));
            assert!(selected_text(&win::edit_selection_text(hwnd).unwrap()).is_none());

            // An empty selection is not a selection.
            SendMessageW(hwnd, EM_SETSEL, Some(WPARAM(0)), Some(LPARAM(0)));
            assert_eq!(win::edit_selection_text(hwnd), None);

            let _ = DestroyWindow(hwnd);
        }
    }

    /// A classic edit control exposes no text pattern, which is why the
    /// selection cascade has an edit route to fall back to. UI Automation is
    /// needed to prove it, so this is not part of the default run:
    /// `cargo test -- --ignored uia_finds_no_text_pattern`.
    #[cfg(target_os = "windows")]
    #[test]
    #[ignore = "needs UI Automation on the host desktop"]
    fn uia_finds_no_text_pattern_in_a_classic_edit_control() {
        use std::time::Instant;
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::Controls::EM_SETSEL;
        use windows::Win32::UI::WindowsAndMessaging::{DestroyWindow, SendMessageW};
        use uiautomation::UIAutomation;

        let phrase = "quick brown fox jumps over the lazy dog";
        let text = format!("The {phrase}. A second sentence follows.");
        let start = text.find(phrase).unwrap();
        let hwnd = hosted_edit(&text);
        let automation = UIAutomation::new().expect("UI Automation is available");
        let element = automation
            .element_from_handle(hwnd.into())
            .expect("the control is exposed to UI Automation");
        unsafe {
            SendMessageW(
                hwnd,
                EM_SETSEL,
                Some(WPARAM(start)),
                Some(LPARAM((start + phrase.len()) as isize)),
            );
            // The selection exists, as the edit route reads it, and UI
            // Automation still has nothing to say about it.
            assert!(win::edit_selection_text(hwnd).is_some());
            assert!(
                win::selection_in_element(&automation, &element, Instant::now()).is_none(),
                "a classic edit control must not answer through a text pattern, or the edit route is dead code"
            );

            let _ = DestroyWindow(hwnd);
        }
    }
}
