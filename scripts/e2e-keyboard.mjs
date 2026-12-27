// Keyboard-only end-to-end test for CyberWords (Tauri + WebView2).
//
// Drives the real built debug app over a throwaway profile with trusted CDP
// key events and asserts final state: the welcome wizard walked by keyboard
// (Space on the Light theme card, Enter through Next/Get started) with
// onboarding_done proven in cyberwords.db, a search lookup run with Enter,
// the Alt+H / Alt+B / Alt+S titlebar chords, layered Escape (settings back
// to search; confirmation dialog cancels without leaving history), and the
// clear-history confirmation accepted with Enter on its autofocused button.
// Focus positioning is setup only; every asserted action is a key event.
// The lookup may land on a loading or error state without network; the
// assertion is the view transition, not a specific definition.
//
// Usage: node scripts/e2e-keyboard.mjs [--keep-profile]
// Requires a built app: npm run build and cargo build --manifest-path src-tauri/Cargo.toml (debug build).
// Usage: node scripts/e2e-desktop.mjs [--keep-profile]
// Requires a built app: npm run build in the repo root and cargo build in
// src-tauri (the desktop-e2e CI job does both).
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'CyberWords.exe');
const DB_FILE = 'cyberwords.db';
const PROFILE_PREFIX = 'cyberwords-desktop-e2e-';
const keepProfile = process.argv.includes('--keep-profile');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(check, message, timeoutMs = 30000, intervalMs = 250) {
  const started = Date.now();
  for (;;) {
    const value = await Promise.resolve()
      .then(() => check())
      .catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${message}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** One CDP session over the page websocket (mirrors CyberClock's E2E). */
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
        clearTimeout(pending.timer);
        pending.reject(new Error('the DevTools session closed'));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  /** Evaluates an expression in the page and returns its value. */
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'the page threw');
    }
    return result.result?.value;
  }

  /** Evaluates `expression` until it is truthy, so the page has finished loading. */
  async waitFor(expression, timeoutMs = 20000) {
    const started = Date.now();
    for (;;) {
      const value = await this.evaluate(expression).catch(() => null);
      if (value) return value;
      if (Date.now() - started > timeoutMs) {
        throw new Error(`Timed out in the page: ${expression}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  close() {
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }
}

async function endpoint(port, route) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`);
  if (!response.ok) throw new Error(`CDP ${route} -> ${response.status}`);
  return response.json();
}

/**
 * Reserves a free TCP port, then releases it for the app to bind.
 *
 * A fixed port would collide with a dev session the maintainer already has
 * open, and the app would then talk to that instance instead of this run's.
 */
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

function createProfile() {
  return fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
}

/** Reads the settings row straight from the database on disk. */
function readSettings(profile) {
  const file = path.join(profile, DB_FILE);
  if (!fs.existsSync(file)) return null;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const row = db.prepare("SELECT value FROM settings WHERE key = 'main'").get();
    return row ? JSON.parse(row.value) : null;
  } catch {
    // The file may be mid-write when SQLite is busy; the polling caller retries.
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      /* already closed */
    }
  }
}

/** Launches the real app over `profile`, isolated from the user's own copy. */
function launchApp(profile, port) {
  const env = { ...process.env };
  env.CYBERWORDS_USER_DATA_DIR = profile;
  env.CYBERWORDS_TEST_WEBVIEW2_ARGS = `--remote-debugging-port=${port}`;
  delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  const child = spawn(exePath, [], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = { out: '', err: '' };
  child.stdout.on('data', (chunk) => {
    log.out += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    log.err += chunk.toString();
  });
  child.log = log;
  child.exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  return child;
}

/**
 * Waits for the app to create its database inside the throwaway profile.
 *
 * That file only exists there if the app really opened the overridden profile,
 * so it doubles as the isolation proof. A child that exits first is reported
 * immediately with its output, which is what another copy holding the
 * single-instance lock looks like.
 */
async function waitForProfileDatabase(app, profile, timeoutMs = 30000) {
  const started = Date.now();
  const file = path.join(profile, DB_FILE);
  for (;;) {
    if (fs.existsSync(file)) return;
    if (app.exitCode !== null) {
      throw new Error(
        `the app exited with code ${app.exitCode} before creating its profile database\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `Timed out: the app to create ${file}\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Opens a CDP session on the panel and waits for the Tauri bridge. */
async function openPanel(port) {
  const target = await waitFor(
    async () => {
      const list = await endpoint(port, '/json/list');
      return (
        list.find(
          (item) =>
            item.type === 'page' &&
            String(item.url).includes('tauri.localhost') &&
            !String(item.url).includes('tray-pin.html'),
        ) ?? null
      );
    },
    'the panel DevTools target',
    45000,
    200,
  );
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
  );
  return session;
}

async function waitForExit(child, timeoutMs = 20000) {
  const code = await Promise.race([
    child.exited,
    new Promise((resolve) => setTimeout(() => resolve('timeout'), timeoutMs)),
  ]);
  if (code === 'timeout') throw new Error('the app did not exit after the quit command');
  return code;
}

/** Quits through the app's own command instead of killing the process. */
async function quitApp(session, child) {
  await session.evaluate("window.__TAURI__.core.invoke('quit_app')").catch(() => {
    // The command exits the process, so the response may never arrive.
  });
  await waitForExit(child);
}

async function removeProfile(profile) {
  if (keepProfile) {
    console.log(`Profile kept at ${profile}`);
    return;
  }
  const started = Date.now();
  for (;;) {
    try {
      fs.rmSync(profile, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() - started > 15000) {
        console.warn(`Could not remove the test profile at ${profile}: ${error.message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

/** Stops a run that is still alive so it cannot hold the single-instance lock. */
async function stopIfRunning(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([child.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

const KEY = {
  Enter: { key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  Space: { key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 },
  AltH: { key: 'h', code: 'KeyH', text: 'h', windowsVirtualKeyCode: 72, nativeVirtualKeyCode: 72, modifiers: 1 },
  AltS: { key: 's', code: 'KeyS', text: 's', windowsVirtualKeyCode: 83, nativeVirtualKeyCode: 83, modifiers: 1 },
  AltB: { key: 'b', code: 'KeyB', text: 'b', windowsVirtualKeyCode: 66, nativeVirtualKeyCode: 66, modifiers: 1 },
  ControlF: { key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 2 },
};

async function press(session, spec) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
}

async function typeText(session, text) {
  for (const ch of text) {
    const vk = ch.charCodeAt(0);
    await press(session, { key: ch, code: `Key${ch.toUpperCase()}`, text: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
}

/** Focuses the first visible button matching `predicateSource` (setup only). */
async function focusByPredicate(session, predicateSource, label) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const ok = await session.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(${predicateSource});
      if (!btn) return false;
      btn.focus();
      return document.activeElement === btn;
    })()`).catch(() => false);
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`setup focus never landed: ${label}`);
}

const clickButton = (label) => `(() => {
  const button = [...document.querySelectorAll('button')]
    .find((candidate) => candidate.textContent.trim() === ${JSON.stringify(label)});
  if (!button) return false;
  button.focus();
  return document.activeElement === button;
})()`;

async function keyboardWalkWizard(session) {
  await session.waitFor("document.body.innerText.includes('Welcome to CyberWords')");
  // Theme step: focus the Light card and activate it with Space.
  await focusByPredicate(session, `(b) => b.querySelector('span')?.textContent.trim() === 'Light'`, 'Light theme card');
  await press(session, KEY.Space);
  await session.waitFor("document.documentElement.classList.contains('light')");
  console.log('[keyboard-e2e] wizard theme chosen by keyboard (Space on the Light card)');

  for (const label of ['Next', 'Next', 'Get started']) {
    await focusByPredicate(session, `(b) => b.textContent.trim() === ${JSON.stringify(label)}`, `${label} button`);
    await press(session, KEY.Enter);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

async function main() {
  assert(
    fs.existsSync(exePath),
    `CyberWords.exe is missing at ${exePath}. Build first: npm run build and cargo build --manifest-path src-tauri/Cargo.toml`,
  );

  const port = await pickFreePort();
  const profile = createProfile();
  let app = null;
  let session = null;
  try {
    // First launch: create the schema, pin English, keep onboarding pending.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    const initial = await session.evaluate("window.__TAURI__.core.invoke('get_settings')");
    assert(initial && typeof initial === 'object', 'the app did not return its settings');
    const seeded = {
      ...initial,
      ui_language: 'en',
      onboarding_done: false,
      has_seen_tray_pin_tip: true,
      theme: 'cyberwords',
    };
    await session.evaluate(
      `window.__TAURI__.core.invoke('save_settings', { settings: ${JSON.stringify(seeded)} })`,
    );
    await waitFor(
      () => readSettings(profile)?.ui_language === 'en',
      'the seeded settings to reach cyberwords.db',
      15000,
    );
    await quitApp(session, app);
    session.close();
    session = null;
    app = null;

    // Second launch: wizard, search, chords, settings, confirm layers.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    try {
      await keyboardWalkWizard(session);
      await waitFor(
        () => readSettings(profile)?.onboarding_done === true,
        'onboarding_done to reach cyberwords.db',
        15000,
      );
      await session.waitFor("!!document.querySelector('.search-input')");
      console.log('[keyboard-e2e] welcome wizard completed by keyboard and persisted');

      // Search + lookup: type a word, Enter runs the lookup.
      await session.evaluate("document.querySelector('.search-input')?.focus()");
      await typeText(session, 'serendipity');
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`
          Boolean(document.querySelector('.scroll-area.fade-in')) &&
          document.body.innerText.length > 40
        `).catch(() => false),
        'lookup view to render after Enter',
        30000,
      );
      console.log('[keyboard-e2e] Enter in search ran the lookup');

      // History chord, then back with Alt+B.
      await press(session, KEY.AltH);
      await waitFor(
        async () => session.evaluate(
          `Boolean(document.querySelector('button[aria-label="Clear history"]'))`,
        ).catch(() => false),
        'history view to open with Alt+H',
      );
      console.log('[keyboard-e2e] Alt+H opened history');
      await press(session, KEY.AltB);
      await session.waitFor("!!document.querySelector('.search-input')");
      console.log('[keyboard-e2e] Alt+B returned to search');

      // Settings chord, search focus, Ctrl+F, cross-section filtering,
      // layered Escape and clear before closing back to search.
      await press(session, KEY.AltS);
      const settingsSearch = `input[type="search"][aria-keyshortcuts="Control+F"]`;
      await waitFor(
        async () => session.evaluate(
          `Boolean(document.querySelector('${settingsSearch}'))`,
        ).catch(() => false),
        'settings view to open with Alt+S',
      );
      await waitFor(
        async () => session.evaluate(
          `document.activeElement === document.querySelector('${settingsSearch}')`,
        ).catch(() => false),
        'the settings search field to take focus on open',
      );
      await focusByPredicate(
        session,
        `(b) => b.closest('[data-settings-search-unit="general.theme"]') !== null && b.textContent.trim() === 'CyberWords'`,
        'theme card button',
      );
      await press(session, KEY.ControlF);
      await waitFor(
        async () => session.evaluate(
          `document.activeElement === document.querySelector('${settingsSearch}')`,
        ).catch(() => false),
        'Ctrl+F to focus the settings search field',
      );
      await typeText(session, 'language');
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const status = document.querySelector('.settings-search-status');
            const input = document.querySelector('${settingsSearch}');
            return Boolean(status)
              && status.textContent.trim() === '3 settings found'
              && input?.value === 'language'
              && Boolean(document.querySelector('[data-settings-search-unit="general.language"] select'))
              && Boolean(document.querySelector('[data-settings-search-unit="providers.wiktionary"]'))
              && !document.querySelector('[data-settings-search-unit="general.theme"]')
              && !document.querySelector('[data-settings-search-unit="shortcuts.lookup"]');
          })()
        `).catch(() => false),
        'settings search to filter across General and Sources and keep controls editable',
      );
      const headings = await session.evaluate(`
        [...document.querySelectorAll('.scroll-area h3')].map((heading) => heading.textContent.trim())
      `);
      assert(
        JSON.stringify(headings) === JSON.stringify(['General', 'Sources']),
        `settings search should show only matching section headings, got ${JSON.stringify(headings)}`,
      );
      await press(session, KEY.Escape);
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const input = document.querySelector('${settingsSearch}');
            return Boolean(input)
              && input.value === ''
              && document.activeElement === input;
          })()
        `).catch(() => false),
        'Escape to clear the settings search query and keep Settings open',
      );

      await typeText(session, 'zzzz');
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const status = document.querySelector('.settings-search-status');
            return Boolean(status)
              && status.textContent.trim() === 'No settings match your search.'
              && document.querySelectorAll('[data-settings-search-unit]').length === 0;
          })()
        `).catch(() => false),
        'the settings search no-results state',
      );
      await focusByPredicate(
        session,
        `(b) => b.getAttribute('aria-label') === 'Clear search'`,
        'Clear search button',
      );
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const input = document.querySelector('${settingsSearch}');
            return Boolean(input)
              && input.value === ''
              && document.activeElement === input
              && Boolean(document.querySelector('[data-settings-search-unit="general.language"]'))
              && Boolean(document.querySelector('[data-settings-search-unit="general.showOnboarding"]'))
              && Boolean(document.querySelector('[data-settings-search-unit="about.info"]'))
              && Boolean(document.querySelector('[data-settings-search-unit="about.open"]'));
          })()
        `).catch(() => false),
        'the clear button to restore the full settings view',
      );

      // The About entry moves to the dedicated view and Escape returns to the
      // Settings view that opened it, then a second Escape closes Settings.
      await focusByPredicate(
        session,
        `(b) => b.textContent.trim() === 'About CyberWords…'`,
        'About CyberWords button',
      );
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const footer = document.querySelector('.about-footer');
            return Boolean(footer)
              && document.querySelectorAll('.about-suite-app').length === 5
              && Boolean(document.querySelector('.about-description'));
          })()
        `).catch(() => false),
        'About view with its suite app strip to render',
      );
      await press(session, KEY.Escape);
      await waitFor(
        async () => session.evaluate(`
          Boolean(document.querySelector('${settingsSearch}'))
            && document.activeElement === document.querySelector('${settingsSearch}')
        `).catch(() => false),
        'Escape to return from About to the Settings view',
      );
      await press(session, KEY.Escape);
      await session.waitFor("!!document.querySelector('.search-input') && !document.querySelector('input[type=\"search\"]')");
      console.log(
        '[keyboard-e2e] Alt+S opened settings, Ctrl+F focused search, cross-section filter, layered Escape and the About view verified',
      );

      // Confirm dialog layering: open History, ask to clear, Escape cancels
      // the dialog only (view stays on history), then confirm for real.
      await press(session, KEY.AltH);
      await waitFor(
        async () => session.evaluate(
          `Boolean(document.querySelector('button[aria-label="Clear history"]'))`,
        ).catch(() => false),
        'history view to reopen',
      );

      // Context menu layering: open the text field menu on the history filter,
      // press Escape, and require only the menu to close. A panel handler that
      // treats Escape as "return to search" would swap the view underneath it.
      const filterFocused = await session.evaluate(`(() => {
        const field = document.querySelector('input.search-input');
        if (!field) return null;
        field.focus();
        return document.activeElement === field;
      })()`);
      assert(filterFocused, 'the history filter field was not found');
      const filterPoint = await session.evaluate(`(() => {
        const field = document.querySelector('input.search-input');
        if (!field) return null;
        const rect = field.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
      assert(filterPoint, 'the history filter field has no visible box');
      const rightClick = {
        x: filterPoint.x,
        y: filterPoint.y,
        button: 'right',
        buttons: 2,
        clickCount: 1,
      };
      await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...rightClick });
      await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...rightClick });
      await waitFor(
        async () => session.evaluate(`Boolean(document.querySelector('.context-menu[role="menu"]'))`).catch(() => false),
        'the history filter context menu to open',
      );
      await press(session, KEY.Escape);
      await waitFor(
        async () => session.evaluate(`!document.querySelector('.context-menu')`).catch(() => false),
        'Escape to close the context menu',
      );
      const historyAfterMenuEscape = await session.evaluate(`
        Boolean(document.querySelector('button[aria-label="Clear history"]'))
          && Boolean(document.querySelector('input.search-input'))
      `);
      assert(
        historyAfterMenuEscape,
        'Escape with the context menu open must close only the menu and keep the history view',
      );
      console.log('[keyboard-e2e] context menu Escape closed only the menu');

      await focusByPredicate(session, `(b) => b.getAttribute('aria-label') === 'Clear history'`, 'Clear history button');
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`Boolean(document.querySelector('.confirm-backdrop'))`).catch(() => false),
        'clear-history confirmation to open',
      );
      const confirmFocused = await session.evaluate(`
        document.activeElement?.textContent?.trim() ?? ''
      `);
      assert(confirmFocused.length > 0, 'confirmation dialog should take focus');
      await press(session, KEY.Escape);
      await waitFor(
        async () => session.evaluate(`!document.querySelector('.confirm-backdrop')`).catch(() => false),
        'Escape to cancel the confirmation',
      );
      const stillHistory = await session.evaluate(
        `Boolean(document.querySelector('button[aria-label="Clear history"]'))`,
      );
      assert(stillHistory, 'Escape on the confirmation must cancel only the dialog, keeping the history view');
      console.log('[keyboard-e2e] confirmation Escape cancelled only the dialog');

      await focusByPredicate(session, `(b) => b.getAttribute('aria-label') === 'Clear history'`, 'Clear history button');
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`Boolean(document.querySelector('.confirm-backdrop'))`).catch(() => false),
        'clear-history confirmation to reopen',
      );
      // The confirm button autofocuses: Enter activates it natively.
      await press(session, KEY.Enter);
      await waitFor(
        async () => session.evaluate(`!document.querySelector('.confirm-backdrop')`).catch(() => false),
        'Enter on the focused confirm button to clear history',
      );
      console.log('[keyboard-e2e] confirmation Enter cleared history');

      await quitApp(session, app);
      session.close();
      session = null;
      app = null;
    } catch (error) {
      try {
        const shot = await session.send('Page.captureScreenshot', { format: 'png' });
        if (shot?.data) {
          const dir = path.join(root, 'test-results');
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `keyboard-failure-${Date.now()}.png`);
          fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
          console.error(`Failure screenshot: ${file}`);
        }
      } catch {}
      throw error;
    }

    console.log(
      'KEYBOARD PASS: wizard by keyboard, search lookup, Alt+H/Alt+B/Alt+S chords, layered Escape, confirm cancel and clear',
    );
  } finally {
    if (session) session.close();
    await stopIfRunning(app);
    await removeProfile(profile);
  }
}

main().catch((error) => {
  console.error('KEYBOARD FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
