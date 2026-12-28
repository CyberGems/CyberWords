// Portable end-to-end test for CyberWords (Tauri + WebView2).
//
// The portable Cargo feature is supposed to keep the whole profile in a `data`
// folder beside the executable, never in the shared installed profile. The
// regular E2E scripts override that location with CYBERWORDS_USER_DATA_DIR, so
// they cannot prove the portable path itself works. This test copies the real
// portable debug binary into a throwaway folder, launches it without the
// profile override, and requires cyberwords.db and a real setting to appear in
// the sibling `data` directory. It also confirms that in-app updates report the
// portable refusal instead of contacting the network.
//
// Usage: node scripts/e2e-portable.mjs
// Requires a portable debug build:
//   npm run build
//   cargo build --manifest-path src-tauri/Cargo.toml --features portable
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceExe = path.join(root, 'src-tauri', 'target', 'debug', 'CyberWords.exe');
const DB_FILE = 'cyberwords.db';
const DIR_PREFIX = 'cyberwords-portable-e2e-';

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

/** One CDP session over the page websocket. */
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
    promise.catch(() => {});
    return promise;
  }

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

/** Reads the settings row straight from the database on disk. */
function readSettings(databaseFile) {
  if (!fs.existsSync(databaseFile)) return null;
  let db;
  try {
    db = new DatabaseSync(databaseFile, { readOnly: true });
    const row = db.prepare("SELECT value FROM settings WHERE key = 'main'").get();
    return row ? JSON.parse(row.value) : null;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      /* already closed */
    }
  }
}

/** Waits for the portable binary to create its profile beside the copy. */
async function waitForPortableDatabase(app, databaseFile) {
  const started = Date.now();
  for (;;) {
    if (fs.existsSync(databaseFile)) return;
    if (app.exitCode !== null) {
      throw new Error(
        `the portable app exited with code ${app.exitCode} before creating ${databaseFile}\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    if (Date.now() - started > 30000) {
      throw new Error(
        `Timed out: the portable app to create ${databaseFile}\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Opens the panel target and waits for the Tauri bridge and React bundle. */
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
  await session.waitFor(
    "window.__TAURI__.core.invoke('get_settings').then(() => true).catch(() => false)",
  );
  await session.waitFor("!!document.querySelector('.panel-surface')", 15000);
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

async function quitApp(session, child, port) {
  await session.evaluate("window.__TAURI__.core.invoke('quit_app')").catch(() => {
    // The command exits the process, so the response may never arrive.
  });
  await waitForExit(child);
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

async function removeDirectory(directory) {
  const started = Date.now();
  for (;;) {
    try {
      fs.rmSync(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() - started > 15000) {
        console.warn(`Could not remove the portable test folder at ${directory}: ${error.message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

async function stopIfRunning(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([child.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

async function main() {
  assert(
    fs.existsSync(sourceExe),
    `CyberWords.exe is missing at ${sourceExe}. Build first: npm run build and cargo build --manifest-path src-tauri/Cargo.toml --features portable`,
  );

  const port = await pickFreePort();
  const portableDir = fs.mkdtempSync(path.join(os.tmpdir(), DIR_PREFIX));
  const exePath = path.join(portableDir, 'CyberWords.exe');
  const dataDir = path.join(portableDir, 'data');
  const databaseFile = path.join(dataDir, DB_FILE);
  fs.copyFileSync(sourceExe, exePath);

  let app = null;
  let session = null;
  try {
    assert(!fs.existsSync(dataDir), 'the throwaway portable folder should start without a data directory');

    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      const upper = key.toUpperCase();
      if (
        upper === 'CYBERWORDS_USER_DATA_DIR' ||
        upper === 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'
      ) {
        delete env[key];
      }
    }
    env.CYBERWORDS_TEST_WEBVIEW2_ARGS = `--remote-debugging-port=${port}`;
    app = spawn(exePath, [], {
      cwd: portableDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const log = { out: '', err: '' };
    app.stdout.on('data', (chunk) => {
      log.out += chunk.toString();
    });
    app.stderr.on('data', (chunk) => {
      log.err += chunk.toString();
    });
    app.log = log;
    app.exited = new Promise((resolve) => app.once('exit', (code) => resolve(code)));

    await waitForPortableDatabase(app, databaseFile);
    assert(
      !fs.existsSync(path.join(portableDir, DB_FILE)),
      'the portable profile database was created beside data/ instead of inside it',
    );
    session = await openPanel(port);

    const portable = await session.evaluate("window.__TAURI__.core.invoke('is_portable_build')");
    assert(portable === true, `the portable binary did not identify itself as portable (${portable})`);
    const profilesPath = await session.evaluate("window.__TAURI__.core.invoke('profiles_path')");
    assert(
      path.resolve(profilesPath) === path.resolve(databaseFile),
      `the portable profile lives at ${profilesPath}, expected ${databaseFile}`,
    );

    // A setting saved through the real UI command must reach the portable copy
    // of the database, proving that path is not just created and then ignored.
    await session.evaluate(
      "window.__TAURI__.core.invoke('save_settings', { settings: { theme: 'light' } })",
    );
    await waitFor(
      () => readSettings(databaseFile)?.theme === 'light',
      'the Light theme to persist inside the portable data folder',
      15000,
    );

    const updateFailure = await session.evaluate(
      "window.__TAURI__.core.invoke('check_for_updates', { background: false }).then(() => null).catch((error) => error)",
    );
    assert(
      updateFailure?.code === 'portableUpdatesUnavailable',
      `the portable build should refuse in-app updates, got ${JSON.stringify(updateFailure)}`,
    );

    await quitApp(session, app, port);
    session.close();
    session = null;
    app = null;

    console.log(
      'PORTABLE E2E PASS: copied portable binary created data/cyberwords.db beside itself, persisted a setting there and refused in-app updates',
    );
  } finally {
    if (session) session.close();
    await stopIfRunning(app);
    await removeDirectory(portableDir);
  }
}

main().catch((error) => {
  console.error('PORTABLE E2E FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
