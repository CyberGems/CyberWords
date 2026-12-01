# CyberWords

**Look up the word under your cursor, anywhere in Windows.**

CyberWords is a lightweight desktop dictionary and translator. Point at a word in any application, press a shortcut, and get its definition, translation, synonyms and antonyms in a small panel next to the pointer. No account, no telemetry, no bundled word lists to update: it queries free public services and caches the answers locally.

Part of the [CyberGems](https://cybergems.org) suite.

## Why it exists

Babylon had the right idea: translation and definitions available from any window, without switching apps. It died, and its local dictionary model died with it. CyberWords keeps the interaction and changes the backend: free online services behind a cached layer, so a word you looked up once is instant afterwards and still readable when a provider is down.

## How capture works

Windows exposes text through several unrelated mechanisms, and no single one covers every application. CyberWords tries them in order:

1. **UI Automation `TextPattern`**: browsers, Office, WinUI, Electron and Chromium-based apps. Returns the exact word with its text range. Measured at 5 to 40 ms.
2. **Classic Win32 edit controls** through `EM_CHARFROMPOS`: Notepad, older dialogs, anything on raw common controls. These expose no UIA text pattern at all, so this route is not optional. Measured at 1 ms.
3. **MSAA `accValue` / `accName`**: last resort for legacy providers. May return a whole field instead of a word, so it is treated as low confidence.

If all three fail, the panel still opens with the search field and says what happened, instead of appearing to do nothing.

The panel is a borderless, always-on-top window placed next to the cursor, on the monitor the cursor is on, and flipped when it would overflow that monitor's work area. Multi-monitor desks with mixed scale factors are handled per monitor. It never steals focus from the app you were reading.

## Pronunciation

Press the speaker button to hear the word. Two routes, in order:

1. **Google Translate TTS**, the same keyless endpoint the web translator uses. It returns a real MP3 in the target accent, which is what a learner wants.
2. **Windows system voices** when the network is down or the endpoint refuses, so pronunciation still works offline.

WebView2's own `speechSynthesis` is deliberately avoided: on Windows it speaks an utterance twice once a voice is assigned.

## Visual reference

When a word is captured from another application, CyberWords selects it there
through UI Automation, so the word stays highlighted while the panel is open.
That is the Babylon behaviour: you always see what was picked up.

The highlight depends on the source application supporting accessible text
ranges. It works in Chromium and Edge (verified on screen). Firefox often
exposes its text without a selectable range, and classic Win32 controls have no
range at all, so those simply keep no highlight. Nothing fails or reports an
error in that case.

## Click to capture (opt-in)

Hold Ctrl, Alt or Shift and click a word to look it up, the way Babylon did it. **Alt is the default** because Ctrl+Click and Shift+Click already mean something in browsers and editors; Ctrl, Alt and Shift, plus left or right button, are all selectable.

This is opt-in because the gesture has a real cost, verified on Windows 11: a click that triggers a lookup is a click the application behind it never receives. With Ctrl selected, Ctrl+Click on a link no longer opens it in a new tab, because the hook consumes the click. Unmodified clicks are never touched, and a press-release pair that moved more than a few pixels is treated as a drag and ignored, so selections keep working.

If that trade is not worth it, the global shortcut reaches the same result with no interference.

## Sources

All of them are free and keyless, so the app works the moment it is installed.

| Purpose | Service | Notes |
|---|---|---|
| Translation and word cards | Google Translate (`client=gtx`) | Unofficial, undocumented endpoint. Richest word card. Can be disabled. |
| Translation fallback | MyMemory | 5,000 characters/day, 50,000 with an email |
| Definitions (English) | Free Dictionary API | `dictionaryapi.dev` |
| Definitions (other languages) | Wiktionary REST | Content is CC BY-SA |
| Synonyms and antonyms | Datamuse | English |

Every lookup is stored in a local SQLite cache for 30 days and in a searchable history you can prune. Nothing is sent anywhere except the word you asked about, and only to the service that answers it. CyberWords has no backend of its own.

## Features

- Global shortcut to capture the word under the pointer, and a second one to open a search field
- Shortcuts are configurable, and the app refuses to save a combination another app already holds
- Dictionary card with part of speech, candidate translations, reverse translations, definitions and examples
- Synonyms and antonyms as clickable chips
- Phonetic transcription when the source provides it
- Compact panel UI modelled on CyberPaste's Compact mode: one header, one search line, dense result list
- Searchable history with saved words that survive history trims
- Three themes: CyberWords (default), Gray and Light, plus System
- Interface in English and Spanish
- Tray icon with quick actions; singleton instance
- Portable build through the `portable` Cargo feature

## Keyboard

| Action | Default |
|---|---|
| Look up the word under the cursor | `Ctrl+Shift+D` |
| Open the search panel | `Ctrl+Shift+F` |

Local actions stay on one modifier plus a key by suite convention; the two defaults are global hotkeys because they must work while another app has focus. Both are configurable in Settings.

## Install

Download the setup from [GitHub Releases](https://github.com/CyberGems/CyberWords/releases): `CyberWords_{version}_x64-setup.exe`. Only the x64 NSIS setup and the portable ZIP are published. Releases are marked as pre-release while the app is 0.x, so the release list is the reliable place to find the newest build.

The portable build keeps its profile in a `data` folder beside the executable and never changes Windows autostart.

## Build

Requirements: Node 20+, Rust 1.80+, and the WebView2 runtime (present on Windows 10 and 11 by default).

```bash
npm install
npm run tauri dev        # develop with hot reload
npm run tauri build      # NSIS installer + updater artifacts
```

Checks:

```bash
npm run format:check     # Prettier
npm run i18n:check       # translation key parity
node scripts/smoke.mjs   # fast invariants, no app needed
cargo test --manifest-path src-tauri/Cargo.toml                 # unit tests
cargo test --manifest-path src-tauri/Cargo.toml --test providers_live -- --ignored  # live providers
```

The live provider tests hit the real services; they are ignored by default so the normal suite stays offline and fast. Run them when you need to know whether an upstream payload still matches the parsers.

## Notes and limits

- Windows only. The capture cascade is Win32, UIA and MSAA.
- Windows protects elevated windows from lower-integrity processes: CyberWords cannot read text from an app running as Administrator unless it also runs elevated, which it does not do by default.
- Terminals, games and canvas-drawn text expose no accessibility tree; capture there is unreliable by design of the platform, not a bug.
- MyMemory's anonymous quota is 5,000 characters per day, which is ample for words and short phrases and not meant for paragraphs.
- The Google endpoint is unofficial. It is labelled as such in Settings and can be turned off; MyMemory then handles translation alone.

## License

GPLv3. See [LICENSE](LICENSE). Wiktionary content is CC BY-SA and attributed in the panel.
