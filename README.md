<p align="center">
  English · <a href="./README.es.md">Español</a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords">
    <img src="https://cybergems.org/banners/cyberwords.png" alt="Instant dictionary and translator under your cursor" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords/releases"><img src="https://img.shields.io/badge/Download%20latest%20pre--release-0891B2?style=for-the-badge" alt="Download latest CyberWords pre-release" /></a>
  <a href="https://github.com/CyberGems/CyberWords/releases"><img src="https://img.shields.io/badge/All%20releases-30363D?style=for-the-badge&logo=github&logoColor=white" alt="All releases" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-2563EB?style=flat-square" alt="Windows 10 and 11" />
  <img src="https://img.shields.io/badge/Framework-Tauri%202.x-334155?style=flat-square&logo=tauri&logoColor=white" alt="Framework: Tauri 2" />
  <img src="https://img.shields.io/badge/License-GPL--3.0--only-334155?style=flat-square" alt="License: GPL-3.0-only" />
  <a href="https://github.com/CyberGems/CyberWords/wiki"><img src="https://img.shields.io/badge/Wiki-Documentation-334155?style=flat-square&logo=gitbook&logoColor=white" alt="Wiki" /></a>
  <a href="https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md"><img src="https://img.shields.io/badge/Changelog-475569?style=flat-square" alt="Changelog" /></a>
  <a href="https://github.com/CyberGems/CyberWords/actions/workflows/live-providers.yml"><img src="https://img.shields.io/github/actions/workflow/status/CyberGems/CyberWords/live-providers.yml?branch=master&style=flat-square&label=Live%20providers" alt="Live provider checks status" /></a>
</p>

---

<div align="center">

### Look up the word under your cursor or a selected phrase, anywhere in Windows.

</div>

---

## 📑 Table of Contents

- [👋 Introduction](#-introduction)
- [🖼️ Screenshots](#️-screenshots)
- [📖 Why CyberWords?](#-why-cyberwords)
- [✨ Key Features](#-key-features)
- [⬇️ Installation](#️-installation)
- [🧭 Using the App](#-using-the-app)
- [🛠️ Tech Stack & Architecture](#️-tech-stack--architecture)
- [⌨️ Keyboard Shortcuts](#️-keyboard-shortcuts)
- [⭐ Give CyberWords a Star](#-give-cyberwords-a-star)
- [❤️ Donate](#️-donate)
- [📄 License](#-license)
- [❓ FAQ](#-faq)
- [🔗 See also](#-see-also)

<details>
<summary><strong>🔗 Related links (outside this README)</strong></summary>

- 🌐 [CyberWords on GitHub](https://github.com/CyberGems/CyberWords) — source code, issues and release notes
- 📚 [Documentation & FAQ — Wiki](https://github.com/CyberGems/CyberWords/wiki) — troubleshooting and deep dives
- 💾 [Releases](https://github.com/CyberGems/CyberWords/releases) — installers, portable build and changelog
- 🟣 [CyberGems suite](https://github.com/CyberGems) — all open-source apps

</details>

---

## 👋 Introduction

Point at a word in any Windows application, press a shortcut, and get its definition, translation, synonyms and antonyms in a small panel next to the pointer. CyberWords is a lightweight desktop dictionary and translator with no account, no telemetry and no bundled word lists to update: it asks free public services and caches the answers locally. Built with **Tauri 2** and **React**.

*Free and open source (GPL-3.0-only): no ads, no analytics and no cloud collection. Automatic update checks only contact GitHub, and lookups go only to the source that answers them.*

- **Privacy:** see [PRIVACY.md](PRIVACY.md). Only the word you look up leaves your machine, and only to the service chosen for that answer. The automatic update check and the pronunciation request are described there too.

> 🌐 The interface supports multiple languages. See [Languages and localization](https://github.com/CyberGems/CyberWords/wiki/Languages-and-Localization) for the current list and how to switch.

---

<!-- Screenshots: pending the bilingual EN/ES gallery in the capture plan at https://github.com/CyberGems/CyberGems.github.io/blob/main/docs/screenshots.md — replace the blockquote, keep this heading and the TOC entry. -->

## 🖼️ Screenshots

Screenshots are not published yet. Until they are, the [wiki](https://github.com/CyberGems/CyberWords/wiki) describes the panel and the dictionary card in detail.

---

## 📖 Why CyberWords?

Babylon had the right idea: definitions and translations available from any window, without switching apps. It died, and its local dictionary model died with it. CyberWords keeps the interaction and changes the backend — free services behind a local cache, so a word you looked up once is instant afterwards and still readable when a provider is down.

| Need | Solution |
|---|---|
| Look up a word without leaving your app | Global shortcut reads the word under the pointer, or the phrase you selected, and opens a panel beside it |
| Read a real answer, not just a translation | One card with part of speech, definitions, examples, synonyms and antonyms |
| Work in more than one language | Translation in both directions across 21 languages |
| Stay offline when a provider fails | 30-day local cache and a searchable history |
| Keep control of your data | No account, no telemetry, and switches for Google Translate, MyMemory, Datamuse and Wiktionary; Free Dictionary API stays on for English definitions |

---

## ✨ Key Features

### Capture

Windows exposes text through several unrelated mechanisms, and no single one covers every application. CyberWords tries them in order: **UI Automation `TextPattern`** for browsers, Office, WinUI and Electron apps (5–40 ms), **classic Win32 edit controls** through `EM_CHARFROMPOS` for Notepad and older dialogs (1 ms), and **MSAA `accValue` / `accName`** as a last resort for legacy providers. If all three fail, the panel still opens with the search field and explains what happened.

The panel is borderless, always on top, placed next to the cursor on the monitor it is on, and flipped when it would overflow that monitor's work area. It takes keyboard focus when it opens so you can type or use its shortcuts immediately. When the source app supports accessible text ranges, the captured word stays highlighted there while the panel is open.

Holding Ctrl, Alt or Shift and clicking a word looks it up the way Babylon did. The gesture is off by default; once you enable it, **Alt** is the default modifier, because Ctrl+Click and Shift+Click already mean something in browsers and editors. With Ctrl selected, Ctrl+Click no longer opens a link in a new tab. Unmodified clicks are never touched, and a drag is ignored.

### Answers

- Dictionary card with part of speech, candidate translations, reverse translations, definitions and examples.
- Synonyms and antonyms as clickable chips; with **Copy a term when clicking it** enabled (the default), a click copies the term instead of starting a new lookup.
- Honest cards: a missing translation says so and names the services that answered, and a provider's problems are grouped into one line per service.
- Phonetic transcription and pronunciation, with Google Translate TTS first and Windows system voices as the offline fallback.
- Search field for words that cannot be captured from the source app.
- Settings search that filters every section in place with `Ctrl+F`, and a searchable keyboard shortcuts sheet opened with `Alt+K` or from the **Help** menu.
- Interface in six languages (English, Spanish, German, French, Italian and Brazilian Portuguese), with 3 themes (CyberWords, Gray and Light) plus System.
- Ten accent tints (cyan, blue, violet, pink, rose, red, coral, amber, green and silver) across all themes, including Gray, chosen from theme cards that preview each face with the live tint.
- A three-step quick setup for the interface language, theme, tint, languages, shortcuts and click capture, reopenable from About.

### About

Open **About** from the panel's **Help** menu, the tray card header, the tray's **Help** flyout or **Settings → About**. It shows the adaptive brand, the installed version, the GPL-3.0-only license and, in the portable build, a portable badge.

The view checks for updates, links five featured CyberGems apps, reopens the quick setup and offers a footer with the website, wiki, repository, issues, releases, GitHub star, donate and copy diagnostics. Diagnostics report the app and Tauri versions, WebView engine, Windows version, locale, theme and portable status.

### Sources

All of them are free and keyless, so the app works the moment it is installed. Google Translate, MyMemory, Datamuse and Wiktionary can be switched off in Settings → Sources; Free Dictionary API stays on for English definitions.

| Purpose | Service | Notes |
|---|---|---|
| Translation and word cards | Google Translate (`client=gtx`) | Unofficial, undocumented endpoint. Richest word card. Can be disabled. |
| Translation fallback | MyMemory | 5,000 characters/day, 50,000 with an email |
| Definitions (English) | Free Dictionary API | `dictionaryapi.dev` |
| Definitions (other languages) | Wiktionary REST | Content is CC BY-SA |
| Synonyms and antonyms | Datamuse | English |

### History and data

Every lookup is stored in a local SQLite cache for 30 days and in a searchable history you can prune and filter, with saved words that survive history trims. You can set the number of entries to keep and clear the cache from Settings, and clear the history from the History view. Nothing is sent anywhere except the word you asked about, and only to the service that answers it.

See [How Do You Use CyberWords?](https://github.com/CyberGems/CyberWords/wiki/How-Do-You-Use) for everyday examples, and the [wiki](https://github.com/CyberGems/CyberWords/wiki) for the full guides.

---

## ⬇️ Installation

### 📥 Download

Download `CyberWords_{version}_x64-setup.exe` from the [release list](https://github.com/CyberGems/CyberWords/releases). CyberWords is 0.x, so releases are marked as **pre-release** and the release list is the reliable place to find the newest build. SHA-256 checksums are published as `SHA256SUMS.txt` alongside the installer. Only the x64 NSIS setup and the portable ZIP are published.

### Install

1. Download and run the installer.
2. Start CyberWords from the Start menu; it stays in the system tray.
3. Complete the three-step quick setup, or reopen it later from About.
4. Point at a word in any application and press `Alt+Shift+D`, or select a phrase first to translate the whole thing.

This release targets **Windows 10 and Windows 11, 64-bit**, with the WebView2 runtime (included in both by default).

### 💼 Portable Edition

Download the portable ZIP, unpack it into any folder and run `CyberWords.exe`. Its profile lives in a `data` folder beside the executable, so the whole setup travels on a USB stick. The portable build never changes Windows autostart and does not check for or install updates in the app; download the new ZIP from [Releases](https://github.com/CyberGems/CyberWords/releases).

### 🛡️ Windows SmartScreen

The installer is not Authenticode-signed, so Windows may show a SmartScreen warning the first time you run it. That is expected for an unsigned executable, and the source is public so you can inspect exactly what it does.

<details>
<summary><strong>See how to run the installer (step by step)</strong></summary>

1. Run the setup file you downloaded, for example `CyberWords_<version>_x64-setup.exe`. Windows may show the blue "Windows protected your PC" dialog.
2. Click the small **More info** link; the expanded dialog shows the installer name.
3. Click **Run anyway**. The installer starts normally.

You can verify the file independently: compare its SHA-256 with the release, scan it on VirusTotal, or build it from source. More details: [SmartScreen guide on the website](https://cybergems.org/download#smartscreen).

</details>

---

## 🧭 Using the App

CyberWords starts in the system tray; no main window opens on launch. Left-clicking the tray icon opens the search panel directly, and right-clicking opens the themed tray card with search, history, settings, Help and CyberGems suite flyouts, a pin toggle, a row and a header notice when a new version is waiting (checking on demand lives in Help) and an About header. The CyberGems suite flyout can be hidden in Settings → About. The tray tooltip shows the lookup shortcut, and the first-run pin tip opens in its own passive window without taking focus.

1. Point at a word in the app you are reading and press `Alt+Shift+D` to open the panel beside the pointer. Select a phrase or a sentence first and the same shortcut translates the selection, up to 500 characters.
2. Type a word or a phrase in the panel's search field when capture is not available, and choose the target language there.
3. Open **History** to revisit or save a lookup, or **Settings** to change languages, sources, shortcuts and the theme; inside Settings, `Ctrl+F` focuses the search field.

Capture depends on the source app exposing text through accessibility; terminals, games and canvas-drawn text have no such tree, so the panel opens with the search field instead. An elevated app cannot be read unless CyberWords also runs elevated. When another app exposes no selection through accessibility, **Settings → Capture → Clipboard fallback for selections** lets the lookup shortcut copy the selection with Ctrl+C, read it and put your clipboard back; known terminals are always skipped. See [How Do You Use CyberWords?](https://github.com/CyberGems/CyberWords/wiki/How-Do-You-Use) for everyday examples and the full guide.

---

## 🛠️ Tech Stack & Architecture

### System Requirements

| Requirement | Minimum |
|---|---|
| **Operating system** | Windows 10 or Windows 11, 64-bit |
| **Architecture** | x64 |
| **Processor** | Dual-core 1 GHz or equivalent |
| **Memory** | 2 GB |
| **Disk space** | ~100 MB |
| **Runtime** | WebView2 Evergreen Runtime (included by default in Windows 10 and 11) |
| **Privileges** | Standard user |

For building from source: Node.js 20 LTS or newer with npm, and Rust 1.80 or newer.

### Install and run

```bash
npm install
npm run tauri dev        # develop with hot reload
npm run tauri build      # NSIS installer plus updater artifacts
```

The release build signs the updater artifacts, so it needs the minisign key: set `TAURI_SIGNING_PRIVATE_KEY` to the contents of `~/.tauri/cyberwords.key`, or the build stops on purpose. The installer lands in `src-tauri/target/release/bundle/nsis/` with its `.sig` beside it, and it carries the six NSIS language tables declared in `src-tauri/tauri.conf.json`.

### Checks

| Command | Purpose |
|---|---|
| `npm run format:check` | Prettier formatting |
| `npm run i18n:check` | Key parity across the six locales, plural families, dead keys and the generated Rust tray labels |
| `node scripts/smoke.mjs` | Fast invariants, no app needed |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust unit tests |
| `cargo test --manifest-path src-tauri/Cargo.toml --test providers_live -- --ignored` | Live provider checks |

The live provider tests hit real services and are ignored by default so the normal suite stays offline and fast. A [daily GitHub Actions workflow](https://github.com/CyberGems/CyberWords/actions/workflows/live-providers.yml) runs them on a schedule and can also be started manually, so upstream changes surface without blocking regular CI.

### Inspecting a running dev build

`npm run tauri dev` opens a WebView2 debugging port on loopback, in development builds only. `npm run inspect` drives it, which is how to see what the panel really renders without clicking the window:

```bash
npm run inspect -- state                    # settings and tray menu state
npm run inspect -- menu                     # open the tray menu, print its rows
npm run inspect -- shot panel.png --theme=light
npm run inspect -- shot panel.png --menu --themes   # panel-cyberwords/gray/light.png
npm run inspect -- eval "document.title"
```

A screenshot caught a header icon that read as a smudge at 16 px, a defect that reading the DOM had missed. The port is compiled out of release builds, so this exists only while developing.

### 🏗️ Architecture

```text
CyberWords/
├── src-tauri/src/
│   ├── capture.rs          UI Automation, Win32 and MSAA text capture
│   ├── click_capture.rs    Optional modifier+click gesture
│   ├── database.rs         SQLite settings, cache and history
│   ├── languages.rs        Generated language table and tray menu labels
│   ├── lookup.rs           Lookup orchestration and word cards
│   ├── pronounce.rs        TTS and Windows voice fallback
│   ├── providers.rs        Free dictionary and translation sources
│   ├── shortcuts.rs        Global hotkeys
│   └── updater.rs          Update check, download and install
├── frontend/src/
│   ├── components/         Panel, result card, history and settings UI
│   ├── data/languages.ts   Language definitions
│   ├── hooks/              Shared UI behaviour
│   ├── i18n/               Six locale catalogs and the language registry
│   └── utils/              Small helpers
├── scripts/                Smoke, i18n guard and language sync
└── .github/workflows/      CI checks, release build, signing and manifest publishing
```

The React renderer talks to the Rust core through Tauri commands. Updater artifacts are signed with minisign, and the public key is compiled into the app.

### 🌍 Help translate

Found a wording issue or a better translation? Open a pull request against one language catalog in this repository. Change only the translated value, keep one language per pull request, and run the localization check before submitting. See the [translation guide](https://cybergems.org/translations/) or the [catalog path and check command](https://github.com/CyberGems/CyberWords/wiki/Languages-and-Localization).

English and Spanish are maintained by the author. German, French, Italian and Brazilian Portuguese have no native reviewer on record yet, so treat their wording as unverified until a speaker revises it.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Alt+Shift+D` | Look up the word under the cursor, or the selected text |
| `Alt+Shift+F` | Open the search panel |
| `Ctrl` / `Alt` / `Shift` + click | Look up a word on click (off by default, Alt as the default modifier) |
| `Alt+P` / `Alt+H` / `Alt+S` | Pin the panel, open history, open settings |
| `Alt+B` / `Alt+W` | Back to search, close the panel |
| `Alt+K` | Open the keyboard shortcuts sheet |
| `Ctrl+F` | Focus the Settings search field (in Settings) |

Both global shortcuts are configurable in Settings. If Windows refuses a combination because another application already holds it, the app keeps running, but that shortcut will not fire until you choose a different one. The `Alt` chords work while the panel has focus, and each header tooltip shows its own. Press `Alt+K` for the searchable shortcuts sheet with every chord in one place, or see [Keyboard Shortcuts](https://github.com/CyberGems/CyberWords/wiki/Keyboard-Shortcuts) for the complete reference.

---

## ⭐ Give CyberWords a Star

Enjoying **CyberWords**? Leave a ⭐ on GitHub to support development and help others find it.

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords">
    <img src="https://cybergems.org/media/star/cyberwords-star-en.gif" alt="Give CyberWords a Star on GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donate

**CyberWords** is 100% free and open source. If it helps you, please consider [donating](https://cybergems.org/donate) or [starring the repo on GitHub](https://github.com/CyberGems/CyberWords) to support continued development. [Read the full story](https://cybergems.org/about/) behind the project. Thank you! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor CyberGems on GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donate-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donate via PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Support_me_on_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee" /></a>
</p>

<div align="center">

<details>
<summary><b>Crypto donations (BTC, ETH, USDT, LTC, DOGE): click to view addresses</b></summary>

| Asset | Address | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="BTC QR" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="ETH QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="USDT QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="USDT TRC20 QR" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="LTC QR" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="DOGE QR" /> |

> ⚠️ Send only the selected asset on the indicated network. Using the wrong network will result in permanent loss of funds.

</details>

</div>

---

## 📄 License

CyberWords is distributed under the terms of the GNU General Public License v3.0 only (GPL-3.0-only). See [LICENSE](LICENSE) for the full license text.

This project uses AI coding assistants. See [AI disclosure](AI-DISCLOSURE.md).

Copyright (C) 2026 CyberGems

---

## ❓ FAQ

For frequently asked questions, troubleshooting and detailed configuration, visit the [FAQ](https://github.com/CyberGems/CyberWords/wiki/FAQ) or the [wiki home](https://github.com/CyberGems/CyberWords/wiki).

> Documentation source of truth: the [GitHub Wiki](https://github.com/CyberGems/CyberWords/wiki) is canonical, edited through the `CyberWords.wiki` checkout. The website does not publish CyberWords yet.

---

<div align="center">

### Thanks for using CyberWords! 🎉

Made by [**CyberGems**](https://cybergems.org)

</div>

---

## 🔗 See also

More free, open-source, privacy-first apps from [**CyberGems**](https://github.com/CyberGems):

| App | Description |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Clock, calendar, timer, stopwatch, relaxation and compact floating time tools for Windows. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | Follow websites, YouTube and Reddit in one calm, private reading space. |
| 🔒&nbsp;[**CyberGo**](https://github.com/CyberGems/CyberGo#readme) | A private, local-first agenda for tasks, events and reminders on Windows. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Find apps and files, launch favorites and get back to work in seconds. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | See what is slowing your PC down and take action without losing your place. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | Catch ideas, organize your thoughts and keep useful notes close, all on your PC. |
| ⚡&nbsp;[**CyberPaste**](https://github.com/CyberGems/CyberPaste#readme) | Recall anything you have copied — text, code, images and files — 100% local. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Capture, annotate and share screenshots, recordings, text and color with speed. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | Your favorite apps, files and links, one gesture away without a crowded taskbar. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Open images and videos quickly, explore whole folders and make the edits you need. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | Choose which apps can connect. Review new connections and keep the rules that work for you. |

➡️ **[Browse all apps at cybergems.org](https://cybergems.org)**
