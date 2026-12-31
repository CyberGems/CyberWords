// Desktop end-to-end test for CyberWords (Tauri + WebView2).
//
// It launches the real built debug app over a throwaway profile, drives the
// first-run wizard over the WebView2 DevTools protocol with real clicks, and
// proves the choices reach `cyberwords.db` on disk. Then it restarts the app
// over the same profile: the onboarding must not return and the chosen theme
// must still be applied, which can only happen if the settings were read back
// from the database. The next phases exercise the panel pin persistence and
// the standalone tray pin tip window: its automatic show with the dismissal
// checkbox, persistence of that dismissal across a restart, and the manual
// Help menu entry without it.
//
// Why the database is the assertion: CyberWords keeps settings in
// `userData/cyberwords.db`, and that row is what the user's preferences
// actually are. Checking only the DOM would pass even if the write failed.
//
// Why the DevTools port is not left to the environment: a hosted GitHub runner
// starts WebView2 without `--remote-debugging-port` even when
// `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` reaches the process.
// `CYBERWORDS_TEST_WEBVIEW2_ARGS` passes the flags through the window config,
// which the hosted runner does honour. Debug builds only.
//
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

// A CDP socket can close while a request is pending when the app exits during
// teardown. Report it instead of letting it mask the real assertion failure.
process.on('unhandledRejection', (reason) => {
  console.warn(`Unhandled rejection: ${reason?.message ?? reason}`);
});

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
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
    // A socket closing during teardown rejects every pending promise; without
    // a handler that surfaces as an unhandled rejection instead of the real
    // failure that caused the app to exit.
    promise.catch(() => {});
    return promise;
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

/** Opens a CDP session on one of the app's webviews and waits for the bridge. */
async function openTarget(port, predicate, label) {
  const target = await waitFor(
    async () => {
      const list = await endpoint(port, '/json/list');
      return list.find(predicate) ?? null;
    },
    label,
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
  // The JS bridge appears before the Rust state is managed; wait until the
  // backend can actually answer, or the first command races setup.
  await session.waitFor(
    "window.__TAURI__.core.invoke('get_settings').then(() => true).catch(() => false)",
  );
  // WebView2 can expose the bridge before the React bundle finishes loading.
  // A reload recovers that case without relaxing any assertion below.
  await session
    .waitFor("!!document.querySelector('.panel-surface, .tray-pin-window')", 10000)
    .catch(async () => {
      await session.send('Page.reload', { ignoreCache: true });
      await session.waitFor(
        "document.readyState === 'complete' && !!window.__TAURI__?.core?.invoke && !!document.querySelector('.panel-surface, .tray-pin-window')",
        15000,
      );
    });
  return session;
}

/** Opens the main panel page, ignoring the standalone tray pin tip webview. */
async function openPanel(port) {
  return openTarget(
    port,
    (item) =>
      item.type === 'page' &&
      String(item.url).includes('tauri.localhost') &&
      !String(item.url).includes('tray-pin.html'),
    'the panel DevTools target',
  );
}

/** Opens the standalone tray pin tip page. */
async function openTip(port) {
  return openTarget(
    port,
    (item) =>
      item.type === 'page' &&
      String(item.url).includes('tauri.localhost') &&
      String(item.url).includes('tray-pin.html'),
    'the tray pin tip DevTools target',
  );
}

/** True Win32 visibility of the popup, not Tauri's stale VISIBLE flag. */
function tipVisible(session) {
  return session.evaluate("window.__TAURI__.core.invoke('tray_pin_tip_is_visible')");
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
async function quitApp(session, child, port) {
  await session.evaluate("window.__TAURI__.core.invoke('quit_app')").catch(() => {
    // The command exits the process, so the response may never arrive.
  });
  await waitForExit(child);
  // All launches share one WebView2 data folder and one debugging port. A
  // lingering browser process can keep stale targets on that port briefly, so
  // wait for them to clear before the next launch attaches to a page.
  await waitFor(
    async () => {
      const list = await endpoint(port, '/json/list').catch(() => []);
      return list.length === 0 ? true : null;
    },
    'the previous WebView2 targets to clear',
    15000,
    200,
  );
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

/** Clicks the first button whose trimmed text equals `label`. */
function clickButton(label) {
  return `(() => {
    const button = [...document.querySelectorAll('button')]
      .find((candidate) => candidate.textContent.trim() === ${JSON.stringify(label)});
    if (!button) return false;
    button.click();
    return true;
  })()`;
}

/** Clicks the onboarding theme card whose title span equals `label`. */
function clickThemeCard(label) {
  return `(() => {
    const button = [...document.querySelectorAll('button')]
      .find((candidate) => candidate.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)});
    if (!button) return false;
    button.click();
    return true;
  })()`;
}

/** Moves the real pointer over the page, so hover uses the trusted path. */
function movePointer(session, x, y) {
  return session.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
    pointerType: 'mouse',
  });
}

/** Center of the first element matching `selector` in viewport coordinates. */
function pointOf(session, selector) {
  return session.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
}

/**
 * Snapshots the tray menu window geometry, card and flyout boxes, and every
 * clipped text node. Clipped means the element overflows its own box by more
 * than a pixel, which is how a truncated label or description shows up.
 */
function trayGeometry(session) {
  return session
    .evaluate(`(async () => {
      const win = window.__TAURI__.window.getCurrentWindow();
      const pos = await win.outerPosition();
      const size = await win.outerSize();
      const rectOf = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 10) / 10);
      };
      const clipped = (selector) => [...document.querySelectorAll(selector)]
        .filter((element) => element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)
        .map((element) => element.textContent.trim());
      const help = document.querySelector('.tray-menu-submenu:not(.tray-menu-submenu-suite)');
      const suite = document.querySelector('.tray-menu-submenu-suite');
      return JSON.stringify({
        pos: [pos.x, pos.y],
        size: [size.width, size.height],
        inner: [innerWidth, innerHeight],
        card: rectOf('.tray-card'),
        help: rectOf('.tray-menu-submenu:not(.tray-menu-submenu-suite)'),
        suite: rectOf('.tray-menu-submenu-suite'),
        openHelp: help?.dataset.open ?? null,
        openSuite: suite?.dataset.open ?? null,
        clippedCard: clipped('.tray-card .tray-menu-row-text, .tray-card .tray-menu-row-desc'),
        clippedHelp: clipped('.tray-menu-submenu:not(.tray-menu-submenu-suite) .tray-menu-row-text'),
        clippedSuite: clipped('.tray-menu-submenu-suite .tray-menu-row-text, .tray-menu-submenu-suite .tray-menu-row-desc'),
      });
    })()`)
    .then(JSON.parse);
}

function assertSameTrayGeometry(actual, expected, context) {
  assert(
    JSON.stringify(actual.pos) === JSON.stringify(expected.pos),
    `${context}: the window moved from ${JSON.stringify(expected.pos)} to ${JSON.stringify(actual.pos)}`,
  );
  assert(
    JSON.stringify(actual.size) === JSON.stringify(expected.size),
    `${context}: the window resized from ${JSON.stringify(expected.size)} to ${JSON.stringify(actual.size)}`,
  );
  assert(
    JSON.stringify(actual.card) === JSON.stringify(expected.card),
    `${context}: the card moved from ${JSON.stringify(expected.card)} to ${JSON.stringify(actual.card)}`,
  );
}

function assertFlyoutInsideWindow(rect, inner, context) {
  assert(
    rect && rect[0] >= -1 && rect[1] >= -1 && rect[0] + rect[2] <= inner[0] + 1 && rect[1] + rect[3] <= inner[1] + 1,
    `${context}: flyout ${JSON.stringify(rect)} is clipped by window ${JSON.stringify(inner)}`,
  );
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
  let tip = null;
  try {
    // First launch: the app creates the schema and defaults. Pin the language
    // and keep the wizard pending so the second launch speaks English and
    // opens on the onboarding view regardless of the machine's Windows locale.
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
    await quitApp(session, app, port);
    session.close();
    session = null;
    app = null;

    // Second launch: the onboarding opens in English. Choose the Light theme
    // with a real click and finish the wizard.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    await session.waitFor("document.body.innerText.includes('Welcome to CyberWords')");
    const clicked = await session.evaluate(clickThemeCard('Light'));
    assert(clicked, 'the Light theme card was not found in the onboarding');

    // The click must apply the theme in the running UI and persist it.
    await session.waitFor("document.documentElement.classList.contains('light')");
    const stored = await waitFor(
      () => {
        const settings = readSettings(profile);
        return settings?.theme === 'light' ? settings : null;
      },
      'the Light theme to reach cyberwords.db',
      15000,
    );
    assert(stored.onboarding_done === false, 'onboarding should still be pending before finishing');

    assert(await session.evaluate(clickButton('Next')), 'the Next button was not found');
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert(await session.evaluate(clickButton('Next')), 'the second Next button was not found');
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert(await session.evaluate(clickButton('Get started')), 'the Get started button was not found');
    await waitFor(
      () => readSettings(profile)?.onboarding_done === true,
      'onboarding_done to reach cyberwords.db',
      15000,
    );
    await quitApp(session, app, port);
    session.close();
    session = null;
    app = null;

    // Third launch over the same profile: the wizard must not return, and the
    // Light theme can only still be applied if it was read from the database.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    await session.waitFor(
      "document.documentElement.classList.contains('light') && !!document.querySelector('.search-input')",
      30000,
    );
    const stillOnboarding = await session.evaluate(
      "document.body.innerText.includes('Welcome to CyberWords')",
    );
    assert(!stillOnboarding, 'the onboarding returned after it was already completed');
    const restored = readSettings(profile);
    assert(
      restored?.theme === 'light' && restored?.onboarding_done === true,
      `the stored settings should keep theme=light and onboarding_done=true, got ${JSON.stringify(restored)}`,
    );

    // The panel pin chosen through the titlebar button must also persist. It is
    // stored as a tri-state (`pinned`), distinct from the default preference,
    // and the next launch proves it was read back from the database.
    assert(
      await session.evaluate(`(() => {
        const button = document.querySelector('button[aria-label="Keep open"]');
        if (!button) return false;
        button.click();
        return true;
      })()`),
      'the panel pin button was not found',
    );
    await session.waitFor(`(() => {
      const button = document.querySelector('button[aria-label="Allow closing"]');
      return button?.getAttribute('aria-pressed') === 'true';
    })()`, 5000);
    await waitFor(
      () => readSettings(profile)?.pinned === true,
      'the panel pin to reach cyberwords.db',
      15000,
    );

    // Clear the seen flag so the next launch schedules the automatic tip.
    const beforeTip = await session.evaluate("window.__TAURI__.core.invoke('get_settings')");
    await session.evaluate(
      `window.__TAURI__.core.invoke('save_settings', { settings: ${JSON.stringify({ ...beforeTip, has_seen_tray_pin_tip: false })} })`,
    );
    await waitFor(
      () => readSettings(profile)?.has_seen_tray_pin_tip === false,
      'has_seen_tray_pin_tip=false to reach cyberwords.db',
      15000,
    );
    await quitApp(session, app, port);
    session.close();
    session = null;
    app = null;

    // Fourth launch: the automatic tip appears in its own passive window after
    // onboarding, with the dismissal checkbox offered and checked.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    // The saved pin is restored after the restart; unpin it so the rest of the
    // session exercises the normal hide-on-blur path.
    assert(
      readSettings(profile)?.pinned === true,
      'the panel pin did not remain stored across the restart',
    );
    await session.waitFor(`(() => {
      const button = document.querySelector('button[aria-label="Allow closing"]');
      return button?.getAttribute('aria-pressed') === 'true';
    })()`, 15000);
    assert(
      await session.evaluate(`(() => {
        const button = document.querySelector('button[aria-label="Allow closing"]');
        if (!button) return false;
        button.click();
        return true;
      })()`),
      'the pinned panel button was not found after the restart',
    );
    await session.waitFor(`(() => {
      const button = document.querySelector('button[aria-label="Keep open"]');
      return button?.getAttribute('aria-pressed') === 'false';
    })()`, 5000);
    await waitFor(
      () => readSettings(profile)?.pinned === false,
      'the panel unpin to reach cyberwords.db',
      15000,
    );
    tip = await openTip(port);
    await waitFor(
      () => tipVisible(session),
      'the automatic tray pin tip window to become visible',
      15000,
    );
    const autoState = await tip.evaluate(`(async () => ({
      automatic: await window.__TAURI__.core.invoke('tray_pin_tip_automatic'),
      checkbox: document.querySelector('input[type=checkbox]')?.checked ?? null,
      title: document.querySelector('h2')?.textContent?.trim(),
      width: window.innerWidth,
    }))()`);
    assert(autoState.automatic === true, 'the automatic tip did not report automatic mode');
    assert(autoState.checkbox === true, 'the automatic tip did not offer the checked dismissal checkbox');
    assert(
      autoState.title === 'Keep CyberWords visible in the tray',
      'the automatic tip title did not render',
    );
    assert(autoState.width === 456, 'the tip is not in its own 456 px window');

    // Dismissing with the checkbox checked persists the flag and hides it.
    assert(await tip.evaluate(clickButton('Got it')), 'the Got it button was not found');
    await waitFor(
      async () =>
        (await tipVisible(session)) === false &&
        readSettings(profile)?.has_seen_tray_pin_tip === true,
      'the automatic tip to hide and its dismissal to persist',
      15000,
    );
    await quitApp(session, app, port);
    session.close();
    tip.close();
    session = null;
    tip = null;
    app = null;

    // Fifth launch: the automatic tip must stay hidden once seen.
    app = launchApp(profile, port);
    await waitForProfileDatabase(app, profile);
    session = await openPanel(port);
    tip = await openTip(port);
    // Longer than the 2 s startup delay so a regression would have shown up.
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert((await tipVisible(session)) === false, 'the automatic tip reappeared after dismissal');

    // Manual entry from the Help menu opens the same standalone window without
    // the dismissal checkbox and leaves the persisted flag untouched.
    assert(
      await session.evaluate(`(() => {
        const trigger = document.querySelector('[aria-haspopup="menu"][aria-label="Help"]');
        if (!trigger) return false;
        trigger.click();
        return true;
      })()`),
      'the Help menu trigger was not found',
    );
    await session.waitFor("!!document.querySelector('.help-menu[role=menu]')");
    assert(
      await session.evaluate(clickButton('Keep visible in tray...')),
      'the tray pin Help menu item was not found',
    );
    await waitFor(() => tipVisible(session), 'the manual tray pin tip window to become visible', 15000);
    const manualState = await tip.evaluate(`(async () => ({
      automatic: await window.__TAURI__.core.invoke('tray_pin_tip_automatic'),
      checkbox: document.querySelector('input[type=checkbox]') !== null,
      title: document.querySelector('h2')?.textContent?.trim(),
    }))()`);
    assert(manualState.automatic === false, 'the manual tip reported automatic mode');
    assert(manualState.checkbox === false, 'the manual tip still offered the dismissal checkbox');
    assert(
      manualState.title === 'Keep CyberWords visible in the tray',
      'the manual tip title did not render',
    );
    assert(await tip.evaluate(clickButton('Got it')), 'the manual tip Got it button was not found');
    await waitFor(
      async () => (await tipVisible(session)) === false,
      'the manual tip to hide',
      15000,
    );
    assert(
      readSettings(profile)?.has_seen_tray_pin_tip === true,
      'the manual tip altered the persisted dismissal flag',
    );

    // Tray menu geometry: open the real menu, hover the submenu triggers with
    // trusted mouse events, and prove the window and card stay put through the
    // hover swaps. Then switch every shipped language and require wrapped,
    // unclipped labels and both flyouts inside the window.
    await session.evaluate("window.__TAURI__.core.invoke('show_tray_menu')");
    await waitFor(
      async () =>
        (await session.evaluate(
          "(async () => { const w = window.__TAURI__.window.getCurrentWindow(); return (await w.isVisible()) && !!document.querySelector('.tray-card'); })()",
        )) === true,
      'the tray menu to become visible',
      15000,
    );
    const openedTray = await trayGeometry(session);
    assert(
      openedTray.clippedCard.length === 0,
      `English card labels clipped: ${JSON.stringify(openedTray.clippedCard)}`,
    );
    assert(
      openedTray.openHelp === 'false' && openedTray.openSuite === 'false',
      'a flyout opened before any hover',
    );
    const searchPoint = await pointOf(session, '.tray-card-body .tray-menu-row');
    const helpPoint = await pointOf(session, '[data-flyout=help]');
    await movePointer(session, searchPoint.x, searchPoint.y);
    await new Promise((resolve) => setTimeout(resolve, 80));
    await movePointer(session, helpPoint.x, helpPoint.y);
    await waitFor(
      async () => (await trayGeometry(session)).openHelp === 'true',
      'the Help flyout to open on hover',
      5000,
    );
    const helpTray = await trayGeometry(session);
    assertSameTrayGeometry(helpTray, openedTray, 'Help flyout hover');
    assert(
      helpTray.clippedHelp.length === 0,
      `Help labels clipped: ${JSON.stringify(helpTray.clippedHelp)}`,
    );
    assertFlyoutInsideWindow(helpTray.help, helpTray.inner, 'Help flyout');
    const suitePoint = await pointOf(session, '[data-flyout=suite]');
    await movePointer(session, suitePoint.x, suitePoint.y);
    await waitFor(
      async () => {
        const geometry = await trayGeometry(session);
        return geometry.openSuite === 'true' && geometry.openHelp === 'false';
      },
      'the Suite flyout to replace Help on hover',
      5000,
    );
    const suiteTray = await trayGeometry(session);
    assertSameTrayGeometry(suiteTray, openedTray, 'Suite flyout swap');
    assert(
      suiteTray.clippedSuite.length === 0,
      `Suite labels clipped: ${JSON.stringify(suiteTray.clippedSuite)}`,
    );
    assertFlyoutInsideWindow(suiteTray.suite, suiteTray.inner, 'Suite flyout');
    await movePointer(session, 1, 1);
    await waitFor(
      async () => {
        const geometry = await trayGeometry(session);
        return geometry.openHelp === 'false' && geometry.openSuite === 'false';
      },
      'the tray flyouts to close when the pointer leaves',
      5000,
    );
    assertSameTrayGeometry(await trayGeometry(session), openedTray, 'pointer leaving the tray menu');

    for (const language of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
      await session.evaluate(
        "window.__TAURI__.core.invoke('close_tray_menu', { hide: true }).catch(() => {})",
      );
      await session.evaluate(
        `window.__TAURI__.core.invoke('save_settings', { settings: ${JSON.stringify({ ui_language: language })} })`,
      );
      // The page reads its language from the settings row on mount; a reload
      // is what a real restart does, without paying for a second app launch.
      await session.send('Page.reload', { ignoreCache: true });
      const expectedHtmlLang = language === 'pt' ? 'pt-BR' : language;
      await session.waitFor(
        `document.readyState === 'complete' && !!window.__TAURI__?.core && document.documentElement.lang === ${JSON.stringify(expectedHtmlLang)} && !!document.querySelector('.panel-surface')`,
        15000,
      );
      await session.evaluate("window.__TAURI__.core.invoke('show_tray_menu')");
      await waitFor(
        async () =>
          (await session.evaluate(
            "(async () => { const w = window.__TAURI__.window.getCurrentWindow(); return (await w.isVisible()) && !!document.querySelector('.tray-card'); })()",
          )) === true,
        `the tray menu to open in ${language}`,
        10000,
      );
      await new Promise((resolve) => setTimeout(resolve, 450));
      const languageTray = await trayGeometry(session);
      assert(
        languageTray.clippedCard.length === 0,
        `${language} card labels clipped: ${JSON.stringify(languageTray.clippedCard)}`,
      );
      assert(
        languageTray.clippedHelp.length === 0,
        `${language} Help labels clipped: ${JSON.stringify(languageTray.clippedHelp)}`,
      );
      assert(
        languageTray.clippedSuite.length === 0,
        `${language} Suite labels clipped: ${JSON.stringify(languageTray.clippedSuite)}`,
      );
      assertFlyoutInsideWindow(languageTray.help, languageTray.inner, `${language} Help flyout`);
      assertFlyoutInsideWindow(languageTray.suite, languageTray.inner, `${language} Suite flyout`);
    }

    await quitApp(session, app, port);
    session.close();
    tip.close();
    session = null;
    tip = null;
    app = null;

    console.log(
      'E2E PASS: isolated profile, onboarding walked in the real app, Light theme and onboarding written to cyberwords.db, theme restored after a restart, standalone tray pin tip automatic/dismissal/manual paths verified, tray menu hover geometry stable and labels fit unclipped in six languages',
    );
  } finally {
    if (tip) tip.close();
    if (session) session.close();
    await stopIfRunning(app);
    await removeProfile(profile);
  }
}

main().catch((error) => {
  console.error('E2E FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
