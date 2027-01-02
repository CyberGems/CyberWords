#!/usr/bin/env node
/**
 * Wiki context captures for CyberWords.
 *
 * Drives the real debug build over the WebView2 debugging port against a
 * throwaway profile, seeds real lookups through the backend, and writes one
 * EN/ES pair per scene into `CyberWords.wiki/images/`.
 *
 *   npm run build
 *   node scripts/capture-wiki.mjs [--out <dir>] [--lang en|es|all]
 *
 * `--out` defaults to `../CyberWords.wiki/images`. `--lang` runs a single
 * language; the default is both, each in its own fresh profile.
 *
 * The seed runs before the scenes do, in two launches: the first writes
 * settings and lookups to the throwaway `cyberwords.db`, then the app restarts
 * so the renderer reads the language and target from disk instead of racing
 * the first-launch navigator guess. Every scene then enters through the real
 * tray menu, the header buttons or the documented shortcuts.
 *
 * Scenes (each asserted before saving; a scene that cannot prove its
 * content refuses instead of shipping an empty window):
 *   main               The serendipity card (the shipped Home pair)
 *   wiki-history       History with real seeded lookups, one saved
 *   wiki-settings-general  Settings, General section, theme cards visible
 *   wiki-settings-search   Settings search filtered, matches still visible
 *   wiki-about         Dedicated About view with suite strip and footer
 *   wiki-shortcuts-sheet   Keyboard shortcuts sheet over the search view
 *   wiki-onboarding    First-run guide, welcome step (Help menu replay)
 *   wiki-tray-menu     Tray menu with the suite flyout open, card left
 *
 * Seeds are ordinary lookups through `lookup_word`, which is what records
 * history and fills the cache. The network is real: if a provider is down
 * the card still has to carry senses and a translation, or the scene
 * refuses. The profile is deleted on exit unless --keep-profile is given.
 */

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'CyberWords.exe');
const DB_FILE = 'cyberwords.db';
const PORT = 9222;
const PROFILE_PREFIX = 'cyberwords-wiki-capture-';

// EN looks up serendipity into Spanish, ES looks up curiosidad into English.
// Definitions come from the Free Dictionary API, which is English-only, so
// the Spanish pair uses a word whose English gloss carries senses; looking
// up a Spanish word into English yields the translation alone and would
// ship a bare card next to a rich one.
const EXPECTED = {
  en: {
    query: 'serendipity',
    seeds: ['serendipity', 'ephemeral', 'curiosity', 'wanderlust', 'quixotic'],
    target: 'es',
    translation: /casualidad/i,
    savedWord: 'ephemeral',
    header: 'Settings',
    history: 'History',
    historyAria: 'History',
    settingsAria: 'Settings',
    helpAria: 'Help',
    // The header back button takes `common.back`, not `history.back`.
    backAria: 'Back',
    generalLabel: 'Interface language',
    searchTerm: 'click',
  },
  es: {
    query: 'curiosidad',
    seeds: ['curiosidad', 'efímero', 'vagar', 'quijotesco', 'serendipia'],
    target: 'en',
    translation: /curiosity/i,
    savedWord: 'efímero',
    header: 'Ajustes',
    history: 'Historial',
    historyAria: 'Historial',
    settingsAria: 'Ajustes',
    helpAria: 'Ayuda',
    // `common.back` is "Volver" in Spanish; "Atrás" is the history section's.
    backAria: 'Volver',
    generalLabel: 'Idioma de la interfaz',
    searchTerm: 'clic',
  },
};

const args = process.argv.slice(2);
const flagValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = path.resolve(flagValue('--out') ?? path.join(root, '..', 'CyberWords.wiki', 'images'));
const langArg = flagValue('--lang') ?? 'all';
const keepProfile = args.includes('--keep-profile');
const langs = langArg === 'all' ? ['en', 'es'] : [langArg];
if (!langs.every((l) => ['en', 'es'].includes(l))) {
  throw new Error(`--lang must be en, es or all, got ${langArg}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, message, timeoutMs = 30000, intervalMs = 200) {
  const started = Date.now();
  for (;;) {
    let value = null;
    try {
      value = await check();
    } catch {
      /* keep polling */
    }
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${message}`);
    await sleep(intervalMs);
  }
}

/**
 * Parks the pointer in the middle of the tray's primary display.
 *
 * `position_panel` mirrors horizontally and vertically when the panel would
 * leave the work area, so a pointer near the right or bottom edge flips the
 * window and the capture no longer shows the shipped layout. The metrics come
 * from the first display the session reports as primary-aware: the Win32
 * screen with the smallest origin, which is the primary one on this desk.
 */
function parkCursorOnPrimaryDisplay() {
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$s = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea',
    'Add-Type -Namespace W -Name P -MemberDefinition \'[DllImport("user32.dll")]public static extern bool SetCursorPos(int X, int Y);\'',
    '[W.P]::SetCursorPos(($s.X + [int]($s.Width / 2)), ($s.Y + [int]($s.Height / 2))) | Out-Null',
  ].join('; ');
  try {
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: 'ignore',
    });
  } catch {
    /* a headless or restricted session keeps the pointer where it is */
  }
}

async function pickFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Launches the real app over `profile`, isolated from the user's copy. */
function launchApp(profile, port) {
  const env = { ...process.env };
  env.CYBERWORDS_USER_DATA_DIR = profile;
  // The debug build reads the test hook through the window config, which
  // is the reliable path on this machine (see e2e-desktop.mjs).
  env.CYBERWORDS_TEST_WEBVIEW2_ARGS = `--remote-debugging-port=${port}`;
  delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  const child = spawn(exePath, [], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = { out: '', err: '' };
  child.stdout.on('data', (c) => {
    log.out += c.toString();
  });
  child.stderr.on('data', (c) => {
    log.err += c.toString();
  });
  child.log = log;
  child.exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  return child;
}

async function stopApp(app) {
  if (app.exitCode === null) {
    try {
      process.kill(app.pid);
    } catch {
      /* already gone */
    }
  }
  await app.exited.catch(() => {});
}

async function waitForProfileDatabase(app, profile) {
  await waitFor(async () => {
    if (fs.existsSync(path.join(profile, DB_FILE))) return true;
    if (app.exitCode !== null) {
      throw new Error(
        `app exited ${app.exitCode} before creating its profile\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    return null;
  }, 'the app to create its profile database', 30000);
}

/** One CDP session over the page websocket (mirrors inspect.mjs). */
class Session {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        pending.reject(new Error('the DevTools session closed'));
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`${method} timed out`));
      }, 20000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, awaitPromise = true) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`page error: ${result.result?.description ?? result.exceptionDetails.text}`);
    }
    return result.result?.value;
  }

  invoke(name, args = {}) {
    return this.evaluate(
      `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(name)}, ${JSON.stringify(args)})`,
      true,
    );
  }

  async waitFor(expression, message, timeoutMs = 30000) {
    return waitFor(async () => this.evaluate(expression, false), message, timeoutMs);
  }
}

async function openTarget(port) {
  const target = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return (
      list.find(
        (t) => t.type === 'page' && t.webSocketDebuggerUrl && !t.url.includes('tray-pin.html'),
      ) ?? null
    );
  }, 'CyberWords panel target', 45000);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`cannot open ${target.webSocketDebuggerUrl}`)), {
      once: true,
    });
  });
  const session = new Session(socket);
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.waitFor(
    "document.readyState === 'complete' && !!window.__TAURI__?.core?.invoke",
    'the JS bridge',
  );
  await session.waitFor(
    "window.__TAURI__.core.invoke('get_settings').then(() => true).catch(() => false)",
    'the backend to answer get_settings',
  );
  return session;
}

/** Reads the IHDR dimensions without decoding the PNG. */
function pngSize(file) {
  const header = fs.readFileSync(file).subarray(0, 24);
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/**
 * The panel is placed on the monitor under the cursor, and this desk mixes a
 * 125% display with a 150% one, so the same scene would publish at a different
 * size depending on which screen the pointer was on. Every capture is taken at
 * CSS pixel scale so a pair always lands at identical dimensions.
 */
/** The panel presets the scenes land on (mirrors PANEL_SIZE in App.tsx). */
const SCENE_VIEWPORT = {
  main: { width: 430, height: 460 },
  'wiki-history': { width: 430, height: 520 },
  'wiki-settings-general': { width: 430, height: 620 },
  'wiki-settings-search': { width: 430, height: 620 },
  'wiki-about': { width: 430, height: 560 },
  'wiki-shortcuts-sheet': { width: 430, height: 460 },
  'wiki-onboarding': { width: 460, height: 540 },
  'wiki-tray-menu': { width: 640, height: 640 },
};

async function screenshot(session, name) {
  const scene = name.replace(/-(en|es)\.png$/, '');
  const preset = SCENE_VIEWPORT[scene];
  assert(preset, `no viewport preset for scene "${scene}"`);
  // WebView2 bakes the monitor scale factor into the PNG and the panel lands
  // on whichever display holds the cursor (this desk mixes 125% and 150%), so
  // the same scene would publish at two different sizes. The override pins the
  // scene to its real panel preset at 1x, which also drops the 1 px swing the
  // host's own rounding introduces (430 vs 431 for the same layout).
  const { width: clientWidth, height: clientHeight } = preset;
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: clientWidth,
    height: clientHeight,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await session.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const shot = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: clientWidth, height: clientHeight, scale: 1 },
  });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  const size = pngSize(file);
  await session.send('Emulation.clearDeviceMetricsOverride');
  assert(
    size.width === clientWidth && size.height === clientHeight,
    `${name} wrote ${size.width}x${size.height} for a ${clientWidth}x${clientHeight} viewport`,
  );
  console.log(`capture-wiki: wrote ${file} (${size.width}x${size.height})`);
  return file;
}

/** Fails the run when an EN/ES pair did not publish at the same size. */
function assertPairParity() {
  const scenes = [
    'main',
    'wiki-history',
    'wiki-settings-general',
    'wiki-settings-search',
    'wiki-about',
    'wiki-shortcuts-sheet',
    'wiki-onboarding',
    'wiki-tray-menu',
  ];
  const problems = [];
  for (const scene of scenes) {
    const files = { en: path.join(outDir, `${scene}-en.png`), es: path.join(outDir, `${scene}-es.png`) };
    if (!fs.existsSync(files.en) || !fs.existsSync(files.es)) {
      problems.push(`${scene}: missing ${!fs.existsSync(files.en) ? 'EN' : 'ES'} capture`);
      continue;
    }
    const en = pngSize(files.en);
    const es = pngSize(files.es);
    if (en.width !== es.width || en.height !== es.height) {
      problems.push(
        `${scene}: EN ${en.width}x${en.height} vs ES ${es.width}x${es.height}`,
      );
    }
  }
  assert(problems.length === 0, `EN/ES capture parity broken\n${problems.join('\n')}`);
}

/** Writes settings and lookups to the throwaway profile, then exits. */
async function seedLanguage(lang, profile) {
  const expected = EXPECTED[lang];
  const port = await pickFreePort();
  const app = launchApp(profile, port);
  try {
    await waitForProfileDatabase(app, profile);
    const session = await openTarget(port);
    try {
      const settings = await session.invoke('save_settings', {
        settings: {
          ui_language: lang,
          source_language: 'auto',
          target_language: expected.target,
          theme: 'cyberwords',
          accent_tint: 'cyan',
          onboarding_done: true,
          hide_on_blur: false,
          show_suite_recommendations: true,
          pin_by_default: false,
        },
      });
      assert(
        settings?.settings?.ui_language === lang,
        `language did not apply, got ${settings?.settings?.ui_language}`,
      );
      for (const word of expected.seeds) {
        await session.invoke('lookup_word', { word, source: 'auto', target: expected.target });
      }
      const history = await session.invoke('get_history', { query: '', limit: 50 });
      assert(history.length >= 4, `history seeded only ${history.length} rows`);
      const cardWord = history.find((row) => row.word.toLowerCase() === expected.query);
      assert(cardWord, `seeded history has no ${expected.query} row`);
      assert(
        expected.translation.test(cardWord.translation),
        `seeded translation for ${expected.query} is "${cardWord.translation}"`,
      );
      const saved = history.find((row) => row.word.toLowerCase() === expected.savedWord);
      if (saved) await session.invoke('set_history_saved', { id: saved.id, saved: true });
    } finally {
      session.socket.close();
    }
  } finally {
    await stopApp(app);
  }
}

async function runLanguage(lang, profile) {
  const expected = EXPECTED[lang];
  const port = await pickFreePort();
  const app = launchApp(profile, port);
  try {
    await waitForProfileDatabase(app, profile);
    const session = await openTarget(port);
    try {
      // The stored language reaches the catalog from disk on this launch.
      await session.waitFor(
        `document.documentElement.lang === ${JSON.stringify(lang)}`,
        `document language to be ${lang}`,
        15000,
      );

      const clickByAria = async (label, why) => {
        const ok = await session.evaluate(`(() => {
          const el = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(label)});
          if (!el) return false;
          el.click();
          return true;
        })()`, false);
        assert(ok, `no button with aria-label "${label}" (${why})`);
      };
      const typeInInput = async (selector, value, why) => {
        const ok = await session.evaluate(`(() => {
          const input = document.querySelector(${JSON.stringify(selector)});
          if (!input) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(value)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`, false);
        assert(ok, `${why}: no input matching ${selector}`);
      };
      const openSearchFromTray = async () => {
        await session.invoke('show_tray_menu');
        await session.waitFor(`!!document.querySelector('.tray-card')`, 'tray card to render', 15000);
        // The Search row is the card's first row and carries no flyout; the
        // History and Settings rows follow it, Help and Suite carry flyouts.
        const clicked = await session.evaluate(`(() => {
          const rows = [...document.querySelectorAll('.tray-card .tray-menu-row')];
          const row = rows.find((r) => !r.getAttribute('data-flyout'));
          if (!row) return false;
          row.click();
          return true;
        })()`, false);
        assert(clicked, 'search row not found in the tray card');
        await session.waitFor(`!!document.querySelector('.search-input')`, 'search view', 15000);
      };

      await openSearchFromTray();

      // -- lookup: the shipped main pair, from the same seed --
      await typeInInput('.search-input', expected.query, 'search field');
      await sleep(250);
      await session.evaluate(`(() => { const input = document.querySelector('.search-input'); input?.focus(); input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`, false);
      await session.waitFor(
        `document.querySelector('.word-heading')?.textContent?.trim() === ${JSON.stringify(expected.query)}`,
        `lookup card for ${expected.query}`,
        30000,
      );
      // The heading appears before the request resolves, so wait for the
      // entry itself: the spinner text disappears only once the result
      // lands, and the cache hit returns in one frame while a live
      // provider takes a few seconds.
      await session.waitFor(
        `!document.body.innerText.includes(${JSON.stringify(lang === 'en' ? 'Looking up…' : 'Buscando…')})`,
        'lookup entry to render',
        30000,
      );
      await sleep(400);
      const cardText = await session.evaluate('document.body.innerText', false);
      assert(expected.translation.test(cardText), 'lookup card does not carry the translation');
      await screenshot(session, `main-${lang}.png`);

      // -- history: seeded rows, one saved --
      await clickByAria(expected.historyAria, 'history header button');
      await session.waitFor(
        `[...document.querySelectorAll('.row-item')].length >= 4`,
        'history rows to render',
        15000,
      );
      const historyText = await session.evaluate('document.body.innerText', false);
      assert(historyText.includes(expected.query), 'history view does not show the seeded word');
      await screenshot(session, `wiki-history-${lang}.png`);

      // -- settings: General section with the theme cards --
      await clickByAria(expected.settingsAria, 'settings header button');
      await session.waitFor(
        `document.querySelector('.panel-header h1')?.textContent?.trim() === ${JSON.stringify(expected.header)}`,
        `settings header "${expected.header}"`,
        10000,
      );
      await session.waitFor(
        `document.body.innerText.includes(${JSON.stringify(expected.generalLabel)})`,
        'General section to render',
        10000,
      );
      await sleep(400);
      await screenshot(session, `wiki-settings-general-${lang}.png`);

      // -- settings search: filter, matches stay visible and editable --
      await typeInInput('input[type="search"]', expected.searchTerm, 'settings search field');
      await session.waitFor(
        `document.querySelector('.settings-search-status')?.textContent?.trim().length > 0`,
        'settings search status to appear',
        10000,
      );
      await sleep(400);
      await screenshot(session, `wiki-settings-search-${lang}.png`);

      // -- about: dedicated view opened from the Help menu while in Settings --
      const aboutHelpOpened = await session.evaluate(`(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(expected.helpAria)});
        if (!b) return false;
        b.click();
        return true;
      })()`, false);
      assert(aboutHelpOpened, 'Help menu button not found for About');
      await session.waitFor(
        `[...document.querySelectorAll('.help-menu button, .help-menu [role="menuitem"]')].length > 0`,
        'help menu to open for About',
        10000,
      );
      const aboutPicked = await session.evaluate(`(() => {
        const item = [...document.querySelectorAll('.help-menu button, .help-menu [role="menuitem"]')].find((el) => /about cyberwords|acerca de cyberwords/i.test(el.textContent ?? ''));
        if (!item) return false;
        item.click();
        return true;
      })()`, false);
      assert(aboutPicked, 'About row not found in the help menu');
      await session.waitFor(
        `!!document.querySelector('.about-footer') && document.querySelectorAll('.about-suite-app').length === 10 && !!document.querySelector('.about-description')`,
        'About view with suite strip and footer to render',
        15000,
      );
      await session.waitFor(
        `document.querySelector('.about-version')?.textContent?.trim().length > 0`,
        'About version row to render',
        10000,
      );
      await sleep(400);
      await screenshot(session, `wiki-about-${lang}.png`);

      // -- shortcuts sheet: Alt+K over the search view --
      await clickByAria(expected.historyAria, 'history header button');
      await session.waitFor(
        `document.querySelector('.panel-header h1')?.textContent?.trim() === ${JSON.stringify(expected.history)}`,
        'history header',
        10000,
      );
      // The header back button is labelled from `common.back` ("Back" / "Volver"),
      // which differs from the history section's own `history.back` ("Atrás"),
      // so the label comes from EXPECTED instead of being guessed.
      const backClicked = await session.evaluate(`(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(expected.backAria)});
        if (!b) return false;
        b.click();
        return true;
      })()`, false);
      assert(backClicked, `no back button labelled "${expected.backAria}"`);
      await session.waitFor(`!!document.querySelector('.search-input')`, 'search view to be restored', 10000);
      await session.evaluate(
        `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', altKey: true, bubbles: true, cancelable: true }))`,
        false,
      );
      await session.waitFor(
        `!!document.querySelector('[data-shortcuts-sheet="true"]')`,
        'shortcuts sheet to open',
        10000,
      );
      await session.waitFor(
        `document.querySelectorAll('[data-shortcuts-sheet="true"] kbd').length >= 4`,
        'shortcuts sheet to list chords',
        10000,
      );
      await sleep(300);
      await screenshot(session, `wiki-shortcuts-sheet-${lang}.png`);
      await session.evaluate(
        `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`,
        false,
      );
      await session.waitFor(`!document.querySelector('[data-shortcuts-sheet="true"]')`, 'shortcuts sheet to close', 10000);

      // -- onboarding: replay the welcome step via the Help menu --
      const helpOpened = await session.evaluate(`(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(expected.helpAria)});
        if (!b) return false;
        b.click();
        return true;
      })()`, false);
      assert(helpOpened, 'Help menu button not found for onboarding replay');
      await session.waitFor(
        `[...document.querySelectorAll('.help-menu button, .help-menu [role="menuitem"]')].length > 0`,
        'help menu to open',
        10000,
      );
      const onboardingPicked = await session.evaluate(`(() => {
        const item = [...document.querySelectorAll('.help-menu button, .help-menu [role="menuitem"]')].find((el) => /quick setup|configuración rápida/i.test(el.textContent ?? ''));
        if (!item) return false;
        item.click();
        return true;
      })()`, false);
      assert(onboardingPicked, 'quick setup row not found in the help menu');
      await session.waitFor(
        `document.body.innerText.includes(${JSON.stringify(lang === 'en' ? 'Welcome to CyberWords' : 'Te damos la bienvenida a CyberWords')})`,
        'onboarding welcome step to render',
        15000,
      );
      await sleep(400);
      await screenshot(session, `wiki-onboarding-${lang}.png`);

      // -- tray menu: suite flyout open --
      await session.invoke('show_tray_menu');
      await session.waitFor(`!!document.querySelector('.tray-card')`, 'tray card to render', 15000);
      // The side is decided by the tray icon's real position on this screen
      // (the window only knows where the shell put it), so assert whichever
      // side the app chose and that the flyout sits beside the card, never
      // that a headless run opens right. The orientation contract is for
      // real tray positions, which this harness cannot fake.
      await session.waitFor(
        `document.querySelector('.tray-stage')?.classList.contains('is-right') || document.querySelector('.tray-stage')?.classList.contains('is-left')`,
        'tray stage to settle on a side',
        15000,
      );
      // The flyout opens on hover through the card body's delegated
      // mouseover; a click on the row toggles it directly.
      const flyoutClicked = await session.evaluate(`(() => {
        const row = [...document.querySelectorAll('.tray-card .tray-menu-row[data-flyout="suite"]')][0];
        if (!row) return false;
        row.click();
        return true;
      })()`, false);
      assert(flyoutClicked, 'suite flyout row not found in the tray card');
      await session.waitFor(
        `document.querySelector('.tray-menu-submenu-suite')?.getAttribute('data-open') === 'true'`,
        'suite flyout to open',
        10000,
      );
      await sleep(400);
      const flyoutText = await session.evaluate(
        `document.querySelector('.tray-menu-submenu-suite')?.innerText ?? ''`,
        false,
      );
      assert(/CyberGems/.test(flyoutText), 'suite flyout does not list the suite brand');
      await screenshot(session, `wiki-tray-menu-${lang}.png`);
      await session.invoke('close_tray_menu', { hide: true });
    } finally {
      session.socket.close();
    }
  } finally {
    await stopApp(app);
  }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  assert(fs.existsSync(exePath), `debug build not found at ${exePath}; build src-tauri first`);
  parkCursorOnPrimaryDisplay();

  for (const lang of langs) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
    try {
      await seedLanguage(lang, profile);
      await runLanguage(lang, profile);
    } finally {
      if (!keepProfile) fs.rmSync(profile, { recursive: true, force: true });
      else console.log(`capture-wiki: kept profile ${profile}`);
    }
  }
  if (langs.length > 1) assertPairParity();
  console.log('capture-wiki: done');
}

main().catch((error) => {
  console.error(`capture-wiki: ${error.message}`);
  process.exit(1);
});
