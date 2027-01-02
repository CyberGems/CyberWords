# Privacy

CyberWords runs locally and has no backend of its own. It does not create accounts, does not collect telemetry and does not send analytics anywhere.

## What leaves your machine

Only the word or phrase you look up, and only to the services that answer it:

- Google Translate (`translate.googleapis.com`) for translation and word cards
- MyMemory (`api.mymemory.translated.net`) as a translation fallback
- Free Dictionary API (`api.dictionaryapi.dev`) for English definitions
- Wiktionary (`*.wiktionary.org`) for other languages
- Datamuse (`api.datamuse.com`) for synonyms and antonyms

Those requests carry the query text and the app's own User-Agent. Each service applies its own privacy policy. Google Translate, MyMemory, Datamuse and Wiktionary can be disabled in Settings, and nothing is requested from a disabled source. Free Dictionary API stays on for English definitions.

When you select a phrase in another application and press the lookup shortcut, the selection is sent whole, up to 500 characters. It is read through UI Automation or the control's own selection message. If you turn on the clipboard fallback in Settings and those routes find nothing, CyberWords sends Ctrl+C to the focused application, reads the copied text and puts your clipboard back. The selection may still appear in Windows clipboard history, and known terminals are never sent Ctrl+C.

If you enter an email address to raise the MyMemory quota, that address is sent to MyMemory with each fallback translation, as the `de` parameter. Leave the field empty and no address is sent.

### Pronunciation

The speaker button requests an MP3 from `translate.googleapis.com/translate_tts`. It happens only when you press it, and it follows the Google Translate switch: with that source off, pronunciation uses an installed Windows voice and no request is made.

## Update checks

About three seconds after startup, CyberWords reads a signed update manifest from `raw.githubusercontent.com/CyberGems/CyberWords/updater/latest.json`. The request carries no lookup text and no identifier of yours; GitHub sees your IP address and the app's User-Agent. Turn it off in Settings → About. Portable builds never check for updates in the app.

## What stays on your machine

Everything else, in the profile folder:

- `cyberwords.db`: SQLite database with your settings, the lookup cache (30 days) and your history
- WebView2 data for the panel window

The profile lives in `%APPDATA%\CyberWords` for installed builds, and in a `data` folder beside the executable for portable builds. Uninstalling removes the application; delete that folder to remove the data too.

## Clipboard

The panel reads the clipboard when you open a text field's context menu, to decide whether Paste can apply, when you paste, and during the optional clipboard selection fallback described above. It writes the clipboard only when you ask it to, and the fallback restores your previous clipboard after reading the selection.

## Nothing is synced

There is no cloud sync, no backup service and no remote logging. The database never leaves the computer unless you copy it yourself.
