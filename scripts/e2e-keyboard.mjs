// Keyboard-only end-to-end test for CyberWords (Tauri + WebView2).
//
// Drives the real built debug app over a throwaway profile with trusted CDP
// key events and asserts final state: the welcome wizard walked by keyboard
// (Space on the Light theme card, Enter through Next/Get started) with
// onboarding_done proven in cyberwords.db, a search lookup run with Enter,
// the Alt+H / Alt+B / Alt+S titlebar chords, settings search filtering with
// layered Escape, the text-field context menu actions and editing shortcuts,
// shortcut validation refusing local-reserved and duplicate chords and warning
// when another process already holds the chord, and the clear-history
// confirmation accepted with Enter on its autofocused button.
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
import { spawn, execFileSync } from 'node:child_process';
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
  AltP: { key: 'p', code: 'KeyP', text: 'p', windowsVirtualKeyCode: 80, nativeVirtualKeyCode: 80, modifiers: 1 },
  ControlF: { key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 2 },
  ControlA: { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 },
  ControlC: { key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67, modifiers: 2 },
  ControlV: { key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, modifiers: 2 },
  ControlX: { key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88, nativeVirtualKeyCode: 88, modifiers: 2 },
  ControlY: { key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, nativeVirtualKeyCode: 89, modifiers: 2 },
  ControlZ: { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90, modifiers: 2 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36, nativeVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 },
};

/** Candidate global chords the test can probe for real OS availability. */
const HOTKEY_CANDIDATES = [
  ['Ctrl+Alt+F6', 0x75, 'F6', 'F6', 117],
  ['Ctrl+Alt+F7', 0x76, 'F7', 'F7', 118],
  ['Ctrl+Alt+F8', 0x77, 'F8', 'F8', 119],
  ['Ctrl+Alt+F9', 0x78, 'F9', 'F9', 120],
  ['Ctrl+Alt+F10', 0x79, 'F10', 'F10', 121],
  ['Ctrl+Alt+F11', 0x7a, 'F11', 'F11', 122],
].map(([chord, vk, key, code, virtualKey]) => ({
  chord,
  mods: 0x0001 | 0x0002 | 0x4000,
  vk,
  keySpec: {
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers: 3,
  },
}));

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

/** Snapshot of the open context menu, including which item owns focus. */
async function contextMenuState(session) {
  return session.evaluate(`(() => {
    const menu = document.querySelector('.context-menu[role="menu"]');
    if (!menu) return null;
    const items = [...menu.querySelectorAll('[role="menuitem"]')].map((item) => ({
      label: item.querySelector('span.truncate')?.textContent.trim() ?? item.textContent.trim(),
      shortcut: item.querySelector('.context-menu-shortcut')?.textContent.trim() ?? null,
      disabled: item.disabled,
      focused: document.activeElement === item,
    }));
    return { items, focused: items.findIndex((item) => item.focused) };
  })()`);
}

async function waitForContextMenu(session, predicate, description) {
  const started = Date.now();
  let last = null;
  for (;;) {
    last = await contextMenuState(session).catch(() => null);
    if (last && predicate(last)) return last;
    if (Date.now() - started > 15000) {
      throw new Error(`Timed out: ${description}; last state ${JSON.stringify(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Comma-separated enabled item labels, in menu order. */
function enabledMenuLabels(state) {
  return state.items
    .filter((item) => !item.disabled)
    .map((item) => item.label)
    .join(',');
}

/** Right-clicks the field and waits for the shared menu to take focus. */
async function openFieldContextMenu(session, selector, predicate = () => true) {
  const point = await session
    .evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      if (!field) return null;
      field.focus();
      const rect = field.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`)
    .catch(() => null);
  assert(point, `the field ${selector} has no visible box for its context menu`);
  const rightClick = {
    x: point.x,
    y: point.y,
    button: 'right',
    buttons: 2,
    clickCount: 1,
  };
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...rightClick });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...rightClick });
  return waitForContextMenu(
    session,
    (state) => state.items.length === 7 && state.focused >= 0 && predicate(state),
    `the context menu on ${selector} to open and focus an item`,
  );
}

/** Moves focus with Home/ArrowDown and activates the target with Enter. */
async function chooseContextMenuItem(session, label) {
  await press(session, KEY.Home);
  for (let step = 0; step < 8; step += 1) {
    const state = await waitForContextMenu(
      session,
      (current) => current.focused >= 0,
      `a focused context menu item while seeking ${label}`,
    );
    if (state.items[state.focused].label === label) {
      await press(session, KEY.Enter);
      return;
    }
    await press(session, KEY.ArrowDown);
  }
  throw new Error(`context menu item never took focus: ${label}`);
}

async function fieldState(session, selector) {
  return session.evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    if (!field) return null;
    return {
      value: field.value,
      start: field.selectionStart,
      end: field.selectionEnd,
      focused: document.activeElement === field,
    };
  })()`);
}

async function waitForFieldState(session, selector, predicate, description) {
  const started = Date.now();
  let last = null;
  for (;;) {
    last = await fieldState(session, selector).catch(() => null);
    if (last && predicate(last)) return last;
    if (Date.now() - started > 15000) {
      throw new Error(`Timed out: ${description}; last state ${JSON.stringify(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function setClipboard(session, text) {
  await session.evaluate(
    `window.__TAURI__.core.invoke('copy_to_clipboard', { text: ${JSON.stringify(text)} })`,
  );
}

async function readClipboard(session) {
  return session.evaluate("window.__TAURI__.core.invoke('read_clipboard')");
}

async function waitForClipboard(session, expected, description) {
  const started = Date.now();
  let last = null;
  for (;;) {
    last = await readClipboard(session).catch(() => null);
    if (last === expected) return;
    if (Date.now() - started > 15000) {
      throw new Error(`Timed out: ${description}; clipboard is ${JSON.stringify(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Reads one shortcut recorder's displayed chord and validation/status alert. */
async function shortcutFieldState(session, unit) {
  return session.evaluate(`(() => {
    const container = document.querySelector('[data-settings-search-unit="${unit}"]');
    const input = container?.querySelector('input[data-shortcut-recorder]');
    if (!input) return null;
    const alert = container.querySelector('[role="alert"]');
    return { value: input.value, alert: alert?.textContent.trim() ?? null };
  })()`);
}

async function waitForShortcutField(session, unit, predicate, description) {
  const started = Date.now();
  let last = null;
  for (;;) {
    last = await shortcutFieldState(session, unit).catch(() => null);
    if (last && predicate(last)) return last;
    if (Date.now() - started > 15000) {
      throw new Error(`Timed out: ${description}; last state ${JSON.stringify(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function focusShortcutRecorder(session, unit) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const focused = await session
      .evaluate(`(() => {
        const input = document.querySelector('[data-settings-search-unit="${unit}"] input[data-shortcut-recorder]');
        if (!input) return false;
        input.focus();
        return document.activeElement === input;
      })()`)
      .catch(() => false);
    if (focused) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`setup focus never landed: ${unit} shortcut recorder`);
}

/** Picks three real free global chords so external apps cannot skew the run. */
function pickFreeHotkeys(profile) {
  const candidateLines = HOTKEY_CANDIDATES.map(
    (candidate, index) =>
      `  @{ id = ${index}; mods = ${candidate.mods}; vk = ${candidate.vk} }`,
  ).join('\n');
  const scriptPath = path.join(profile, 'probe-hotkeys.ps1');
  fs.writeFileSync(
    scriptPath,
    String.raw`Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class CyberWordsHotkeyProbe {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
}
"@
$candidates = @(
${candidateLines}
)
$free = @()
foreach ($candidate in $candidates) {
  $id = 100 + $candidate.id
  if ([CyberWordsHotkeyProbe]::RegisterHotKey([IntPtr]::Zero, $id, [uint32]$candidate.mods, [uint32]$candidate.vk)) {
    [CyberWordsHotkeyProbe]::UnregisterHotKey([IntPtr]::Zero, $id) | Out-Null
    $free += $candidate.id
  }
}
[Console]::Out.WriteLine("FREE=" + ($free -join ","))
`,
    'utf8',
  );
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { encoding: 'utf8', timeout: 20000, windowsHide: true },
  );
  const line = output
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith('FREE='));
  assert(line, `the hotkey probe returned no result: ${output}`);
  const indices = line
    .slice('FREE='.length)
    .split(',')
    .filter(Boolean)
    .map(Number);
  assert(
    indices.length >= 3,
    `fewer than three candidate shortcuts are free on this machine: ${line}`,
  );
  return {
    lookup: HOTKEY_CANDIDATES[indices[0]],
    search: HOTKEY_CANDIDATES[indices[1]],
    occupied: HOTKEY_CANDIDATES[indices[2]],
  };
}

/**
 * Locks a free chord into the OS hotkey table from another process so the app's
 * RegisterHotKey call fails the way an occupied chord fails for a real user.
 */
async function startHotkeyHolder(profile, chord) {
  const scriptPath = path.join(profile, `hold-${chord.chord.replace(/\+/g, '-')}.ps1`);
  fs.writeFileSync(
    scriptPath,
    String.raw`Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class CyberWordsHotkeyHolder {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
}
"@
$modifiers = ${chord.mods}
if (-not [CyberWordsHotkeyHolder]::RegisterHotKey([IntPtr]::Zero, 1, [uint32]$modifiers, [uint32]0x${chord.vk.toString(16)})) {
  $code = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
  [Console]::Error.WriteLine("RegisterHotKey failed with Win32 error $code")
  exit 1
}
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
try {
  while ($true) { Start-Sleep -Seconds 60 }
} finally {
  [CyberWordsHotkeyHolder]::UnregisterHotKey([IntPtr]::Zero, 1) | Out-Null
}
`,
    'utf8',
  );
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  const log = { out: '', err: '' };
  child.stdout.on('data', (chunk) => {
    log.out += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    log.err += chunk.toString();
  });
  child.exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const holder = { child, log };
  const started = Date.now();
  for (;;) {
    if (log.out.includes('READY')) return holder;
    if (child.exitCode !== null) {
      throw new Error(
        `the external hotkey holder exited with code ${child.exitCode}\n${log.err || log.out}`,
      );
    }
    if (Date.now() - started > 15000) {
      child.kill();
      await Promise.race([child.exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
      throw new Error(`Timed out waiting for the external hotkey holder\n${log.err || log.out}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function stopHotkeyHolder(holder) {
  if (!holder || holder.child.exitCode !== null) return;
  holder.child.kill();
  await Promise.race([holder.child.exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
}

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
  const hotkeys = pickFreeHotkeys(profile);
  let app = null;
  let session = null;
  try {
    // First launch: create the schema, pin English, keep onboarding pending,
    // and seed shortcuts that are free on this machine.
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
      lookup_shortcut: hotkeys.lookup.chord,
      search_shortcut: hotkeys.search.chord,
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

      await typeText(session, 'clipboard');
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const status = document.querySelector('.settings-search-status');
            const input = document.querySelector('${settingsSearch}');
            return Boolean(status)
              && status.textContent.trim() === '1 setting found'
              && input?.value === 'clipboard'
              && Boolean(document.querySelector('[data-settings-search-unit="capture.clipboardSelection"]'))
              && !document.querySelector('[data-settings-search-unit="general.language"]');
          })()
        `).catch(() => false),
        'settings search to find the clipboard selection fallback',
      );
      await press(session, KEY.Escape);
      await waitFor(
        async () => session.evaluate(`
          (() => {
            const input = document.querySelector('${settingsSearch}');
            return Boolean(input) && input.value === '' && document.activeElement === input;
          })()
        `).catch(() => false),
        'Escape to clear the clipboard search query',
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
              && Boolean(document.querySelector('[data-settings-search-unit="capture.clipboardSelection"]'))
              && Boolean(document.querySelector('[data-settings-search-unit="about.info"]'))
              && Boolean(document.querySelector('[data-settings-search-unit="about.open"]'));
          })()
        `).catch(() => false),
        'the clear button to restore the full settings view',
      );

      // Shortcut validation: a reserved panel chord and a duplicate are refused
      // locally without saving, while a chord held by another application is
      // saved and reported as taken until the user picks a free combination.
      await waitForShortcutField(
        session,
        'shortcuts.lookup',
        (state) => state.value === hotkeys.lookup.chord && state.alert === null,
        'the seeded lookup shortcut recorder',
      );
      await waitForShortcutField(
        session,
        'shortcuts.search',
        (state) => state.value === hotkeys.search.chord && state.alert === null,
        'the seeded search shortcut recorder',
      );
      await focusShortcutRecorder(session, 'shortcuts.lookup');
      await press(session, KEY.AltP);
      await waitForShortcutField(
        session,
        'shortcuts.lookup',
        (state) =>
          state.value === hotkeys.lookup.chord &&
          state.alert === 'That key already controls a panel action. Choose another combination.',
        'a reserved local chord to be refused with its message',
      );
      await press(session, hotkeys.search.keySpec);
      await waitForShortcutField(
        session,
        'shortcuts.lookup',
        (state) =>
          state.value === hotkeys.lookup.chord &&
          state.alert === 'This key is already assigned to the other shortcut.',
        'a duplicate of the search shortcut to be refused with its message',
      );
      assert(
        readSettings(profile)?.lookup_shortcut === hotkeys.lookup.chord,
        'a refused chord must not be saved to the profile',
      );
      const hotkeyHolder = await startHotkeyHolder(profile, hotkeys.occupied);
      try {
        await focusShortcutRecorder(session, 'shortcuts.lookup');
        await press(session, hotkeys.occupied.keySpec);
        await waitForShortcutField(
          session,
          'shortcuts.lookup',
          (state) =>
            state.value === hotkeys.occupied.chord &&
            state.alert === 'Another application already uses this shortcut.',
          'an occupied shortcut to be reported as taken',
        );
        await waitFor(
          () => readSettings(profile)?.lookup_shortcut === hotkeys.occupied.chord,
          'the occupied shortcut to reach cyberwords.db',
          15000,
        );
        const takenReport = await session.evaluate(
          "window.__TAURI__.core.invoke('get_shortcut_report')",
        );
        assert(
          takenReport?.lookup === 'taken' && takenReport?.search === 'ok',
          `expected lookup taken and search ok, got ${JSON.stringify(takenReport)}`,
        );
        await focusShortcutRecorder(session, 'shortcuts.lookup');
        await press(session, hotkeys.lookup.keySpec);
        await waitForShortcutField(
          session,
          'shortcuts.lookup',
          (state) => state.value === hotkeys.lookup.chord && state.alert === null,
          'a free chord to restore the lookup shortcut',
        );
        const restoredReport = await session.evaluate(
          "window.__TAURI__.core.invoke('get_shortcut_report')",
        );
        assert(
          restoredReport?.lookup === 'ok' && restoredReport?.search === 'ok',
          `expected both shortcuts registered, got ${JSON.stringify(restoredReport)}`,
        );
        console.log(
          '[keyboard-e2e] reserved and duplicate shortcuts refused; occupied shortcut reported and replaced',
        );
      } finally {
        await stopHotkeyHolder(hotkeyHolder);
      }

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
              && document.querySelectorAll('.about-suite-app').length === 11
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
      await waitForFieldState(
        session,
        'input.search-input',
        (state) => state.focused,
        'Escape to restore focus to the history filter',
      );
      console.log('[keyboard-e2e] context menu Escape closed only the menu');

      // Context menu actions: every menu entry is present with its shortcut,
      // disabled states match the field, arrow/Home/End navigation moves the
      // focus and each action edits the field and clipboard as advertised.
      const filterSelector = 'input.search-input';
      const originalClipboard = await session
        .evaluate("window.__TAURI__.core.invoke('read_clipboard').catch(() => '')")
        .catch(() => '');
      try {
        const expectedItems = [
          ['Undo', 'Ctrl+Z'],
          ['Redo', 'Ctrl+Y'],
          ['Cut', 'Ctrl+X'],
          ['Copy', 'Ctrl+C'],
          ['Paste', 'Ctrl+V'],
          ['Select all', 'Ctrl+A'],
          ['Delete', null],
        ];
        await setClipboard(session, 'gamma');
        let menu = await openFieldContextMenu(session, filterSelector);
        assert(
          JSON.stringify(menu.items.map((item) => [item.label, item.shortcut])) ===
            JSON.stringify(expectedItems),
          `the context menu entries drifted: ${JSON.stringify(menu.items)}`,
        );
        assert(
          enabledMenuLabels(menu) === 'Paste',
          `an empty field should only enable Paste, got ${JSON.stringify(menu.items)}`,
        );
        assert(
          menu.items[menu.focused].label === 'Paste',
          'opening the context menu should focus its first enabled item (Paste)',
        );
        await press(session, KEY.Enter);
        await waitFor(
          async () => (await contextMenuState(session).catch(() => null)) === null,
          'the menu to close after Paste',
          5000,
          100,
        );
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 5 && state.end === 5 && state.focused,
          'Paste from the context menu to insert the clipboard at the caret',
        );
        assert((await contextMenuState(session)) === null, 'the context menu stayed open after Paste');

        menu = await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Paste,Select all',
        );
        assert(
          enabledMenuLabels(menu) === 'Undo,Paste,Select all',
          `expected Undo, Paste and Select all enabled, got ${JSON.stringify(menu.items)}`,
        );
        assert(menu.items[menu.focused].label === 'Undo', 'Undo should be the first enabled item');
        await press(session, KEY.End);
        await waitForContextMenu(
          session,
          (state) => state.items[state.focused]?.label === 'Select all',
          'End to focus the last enabled menu item',
        );
        await press(session, KEY.Home);
        await waitForContextMenu(
          session,
          (state) => state.items[state.focused]?.label === 'Undo',
          'Home to focus the first enabled menu item',
        );
        await press(session, KEY.ArrowDown);
        await waitForContextMenu(
          session,
          (state) => state.items[state.focused]?.label === 'Paste',
          'ArrowDown to focus the next enabled menu item',
        );
        await press(session, KEY.ArrowUp);
        await waitForContextMenu(
          session,
          (state) => state.items[state.focused]?.label === 'Undo',
          'ArrowUp to focus the previous enabled menu item',
        );
        await press(session, KEY.Enter);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === '' && state.start === 0 && state.end === 0 && state.focused,
          'the menu Undo action to restore the empty field',
        );

        menu = await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Redo,Paste',
        );
        assert(
          menu.items[menu.focused].label === 'Redo',
          'after Undo the first enabled item should be Redo',
        );
        await press(session, KEY.Enter);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.focused,
          'the menu Redo action to restore the pasted text',
        );

        await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Paste,Select all',
        );
        await chooseContextMenuItem(session, 'Select all');
        await waitForFieldState(
          session,
          filterSelector,
          (state) =>
            state.value === 'gamma' &&
            state.start === 0 &&
            state.end === 5 &&
            state.focused,
          'Select all from the context menu to select the whole field',
        );

        await setClipboard(session, 'omega');
        await waitForClipboard(session, 'omega', 'the clipboard seed before Copy');
        await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Cut,Copy,Paste,Select all,Delete',
        );
        await chooseContextMenuItem(session, 'Copy');
        await waitForClipboard(session, 'gamma', 'Copy to replace the clipboard with the selection');
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 0 && state.end === 5,
          'Copy to leave the selected text in place',
        );

        await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Cut,Copy,Paste,Select all,Delete',
        );
        await chooseContextMenuItem(session, 'Cut');
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === '' && state.start === 0 && state.end === 0 && state.focused,
          'Cut to remove the selected text',
        );
        await waitForClipboard(session, 'gamma', 'Cut to copy the selection before removing it');

        await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Paste',
        );
        await chooseContextMenuItem(session, 'Paste');
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 5 && state.end === 5,
          'Paste to restore cut text',
        );

        await press(session, KEY.ControlA);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 0 && state.end === 5,
          'Ctrl+A to select the whole field',
        );
        await setClipboard(session, 'omega');
        await waitForClipboard(session, 'omega', 'the clipboard seed before Ctrl+C');
        await press(session, KEY.ControlC);
        await waitForClipboard(session, 'gamma', 'Ctrl+C to copy the selection');
        await press(session, KEY.ControlX);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === '' && state.start === 0 && state.end === 0 && state.focused,
          'Ctrl+X to cut the selection',
        );
        await press(session, KEY.ControlV);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 5 && state.end === 5,
          'Ctrl+V to paste the clipboard',
        );
        await press(session, KEY.ControlZ);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === '' && state.start === 0 && state.end === 0,
          'Ctrl+Z to undo the paste',
        );
        await press(session, KEY.ControlY);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 5 && state.end === 5,
          'Ctrl+Y to redo the paste',
        );

        await press(session, KEY.ControlA);
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === 'gamma' && state.start === 0 && state.end === 5,
          'Ctrl+A before the Delete menu action',
        );
        await openFieldContextMenu(
          session,
          filterSelector,
          (state) => enabledMenuLabels(state) === 'Undo,Cut,Copy,Paste,Select all,Delete',
        );
        await chooseContextMenuItem(session, 'Delete');
        await waitForFieldState(
          session,
          filterSelector,
          (state) => state.value === '' && state.start === 0 && state.end === 0 && state.focused,
          'Delete from the context menu to clear the selected text',
        );
        assert((await contextMenuState(session)) === null, 'the context menu stayed open after Delete');
        console.log(
          '[keyboard-e2e] context menu entries, navigation, Undo/Redo/Cut/Copy/Paste/Select all/Delete and Ctrl editing shortcuts verified',
        );
      } finally {
        await setClipboard(session, originalClipboard).catch(() => {});
      }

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
      'KEYBOARD PASS: wizard by keyboard, search lookup, Alt+H/Alt+B/Alt+S chords, shortcut validation and occupied warning, layered Escape, confirm cancel and clear',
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
