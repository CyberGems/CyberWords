#!/usr/bin/env node
/**
 * Inspect the running CyberWords panel over the WebView2 debugging port.
 *
 * `npm run tauri dev` opens 127.0.0.1:9222 (development builds only; see
 * `enable_dev_remote_debugging` in src-tauri/src/lib.rs). This script drives
 * that port, so a session can look at what the app actually renders instead of
 * reading the source and guessing. It is the only way to verify a menu, a
 * theme or a command without a human clicking the window, which matters when
 * the panel opens on a monitor the agent cannot reach.
 *
 * Commands:
 *   node scripts/inspect.mjs state                 settings and tray menu state
 *   node scripts/inspect.mjs menu [--theme=<id>]   open the menu, print its rows
 *   node scripts/inspect.mjs shot <file> [--theme=<id>] [--menu]
 *                                                  screenshot the panel
 *   node scripts/inspect.mjs eval "<expression>"   evaluate JS in the webview
 *
 * Options:
 *   --port <n>    debugging port, default 9222
 *   --theme <id>  cyberwords | gray | light, applied before the action
 *   --themes      the three shipped faces in one run; `shot` writes one file
 *                 per theme, so `<file>` becomes a base name
 *
 * It talks to the DevTools protocol directly over `WebSocket`, which Node has
 * built in, so the script needs no dependencies and no install step.
 */

const DEFAULT_PORT = 9222;

/** The faces a screenshot run covers when `--themes` is passed. */
const THEMES = ['cyberwords', 'gray', 'light'];

/**
 * Splits `panel.png` into `panel-cyberwords.png` and so on. A name without an
 * extension is kept as a base, so `panel` yields `panel-cyberwords.png`.
 */
function themedFileName(file, theme) {
  const dot = file.lastIndexOf('.');
  if (dot === -1) return `${file}-${theme}.png`;
  return `${file.slice(0, dot)}-${theme}${file.slice(dot)}`;
}

/** Parses `--name value` and `--name=value` into a map, leaving positionals. */
function parseArgs(argv) {
  const options = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        options[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          options[token.slice(2)] = next;
          i += 1;
        } else {
          options[token.slice(2)] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { options, positional };
}

const { options, positional } = parseArgs(process.argv.slice(2));
const port = Number(options.port ?? DEFAULT_PORT);
const command = positional[0];

if (!command) {
  console.error('usage: node scripts/inspect.mjs <state|menu|shot|eval> [args]');
  process.exit(2);
}

/**
 * Finds the panel target. A stale tab from an earlier build would answer too,
 * so the URL is matched against the dev server the app loads.
 */
async function findTarget() {
  let list;
  try {
    list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  } catch {
    console.error(
      `inspect: no debugging port on 127.0.0.1:${port}.\n` +
        'Is `npm run tauri dev` running? The port exists in development builds only.',
    );
    process.exit(1);
  }
  const pages = list.filter((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  // The standalone tray pin tip is a second webview in the same process; the
  // panel is the page that is not its own entry.
  const page =
    pages.find((target) => !String(target.url).includes('tray-pin.html')) ?? pages[0];
  if (!page) {
    console.error('inspect: the port is open but exposes no page target.');
    process.exit(1);
  }
  return page.webSocketDebuggerUrl;
}

/** Minimal DevTools client: one socket, promise per message id. */
function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    message.error ? entry.reject(new Error(JSON.stringify(message.error))) : entry.resolve(message.result);
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error(`${method} timed out`));
      }, 15000);
    });

  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('could not open the debugging socket'));
  });

  /** Evaluates an expression and returns its value, surfacing page errors. */
  const evaluate = async (expression, awaitPromise = true) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const description = result.result?.description ?? result.exceptionDetails.text;
      throw new Error(`page error: ${description}`);
    }
    return result.result?.value;
  };

  /** Invokes a Tauri command from the page, which is the real backend. */
  const invoke = (name, args = {}) =>
    evaluate(
      `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(name)}, ${JSON.stringify(args)})`,
      true,
    );

  return { ws, ready, send, evaluate, invoke };
}

/** Applies a theme class the same way useTheme does. */
async function applyTheme(client, theme) {
  if (!theme) return;
  if (!['cyberwords', 'gray', 'light', 'system'].includes(theme)) {
    throw new Error(`unknown theme "${theme}"`);
  }
  if (theme === 'system') {
    // Resolve on the page, so the result matches what the app would pick.
    await client.evaluate(`(() => {
      const root = document.documentElement;
      root.classList.remove('cyberwords', 'gray', 'light');
      root.classList.add(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'cyberwords' : 'light');
    })()`, false);
  } else {
    await client.evaluate(`(() => {
      const root = document.documentElement;
      root.classList.remove('cyberwords', 'gray', 'light');
      root.classList.add(${JSON.stringify(theme)});
    })()`, false);
  }
  // One frame is not enough: the class swap repaints the card.
  await new Promise((resolve) => setTimeout(resolve, 350));
}

async function run() {
  const client = connect(await findTarget());
  await client.ready;

  try {
    if (command === 'state') {
      const [settings, tray] = await Promise.all([
        client.invoke('get_settings'),
        client.invoke('tray_menu_state'),
      ]);
      const picked = {
        theme: settings.theme,
        accent_tint: settings.accent_tint,
        ui_language: settings.ui_language,
        hide_on_blur: settings.hide_on_blur,
        pin_by_default: settings.pin_by_default,
        pinned: settings.pinned,
        menu_version: tray.version,
        menu_pinned: tray.pinned,
        menu_update: tray.update_version,
      };
      console.log(JSON.stringify(picked, null, 2));
      return;
    }

    if (command === 'shot') {
      const file = positional[1];
      if (!file) throw new Error('shot needs a file path');
      if (options.menu) {
        await client.invoke('show_tray_menu');
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      const fs = await import('node:fs');

      // `--themes` covers every face in one run. The menu is reopened for each
      // theme on purpose: swapping the class on a panel that already closed
      // captured the search view once, which looked like a menu bug.
      const themes = options.themes
        ? THEMES
        : [options.theme].filter(Boolean);
      if (themes.length === 0) themes.push(undefined);

      for (const theme of themes) {
        if (options.menu && themes.length > 1) {
          await client.invoke('show_tray_menu');
          await new Promise((resolve) => setTimeout(resolve, 550));
        }
        await applyTheme(client, theme);
        const shot = await client.send('Page.captureScreenshot', { format: 'png' });
        const target = theme ? themedFileName(file, theme) : file;
        fs.writeFileSync(target, Buffer.from(shot.data, 'base64'));
        console.log(`inspect: wrote ${target}`);
      }
      return;
    }

    if (command === 'menu') {
      // `--themes` prints the same rows under each face, which is the quickest
      // way to catch a label that only fits in one language or one theme.
      const themes = options.themes ? THEMES : [options.theme].filter(Boolean);
      if (themes.length === 0) themes.push(undefined);
      for (const theme of themes) {
        await client.invoke('show_tray_menu');
        await new Promise((resolve) => setTimeout(resolve, 650));
        await applyTheme(client, theme);
        const rows = await client.evaluate(
          'JSON.stringify([...document.querySelectorAll("[role=menuitem]")].map(r => r.innerText.trim()))',
        );
        const label = await client.evaluate(
          'document.querySelector("[role=menu]")?.getAttribute("aria-label") ?? null',
        );
        const images = await client.evaluate('document.querySelectorAll("[role=menu] img").length');
        console.log(
          JSON.stringify(
            { theme: theme ?? 'current', label, images, rows: rows ? JSON.parse(rows) : [] },
            null,
            2,
          ),
        );
      }
      return;
    }

    if (command === 'eval') {
      const expression = positional[1];
      if (!expression) throw new Error('eval needs an expression');
      const value = await client.evaluate(expression, true);
      console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
      return;
    }

    throw new Error(`unknown command "${command}"`);
  } finally {
    client.ws.close();
  }
}

run().catch((error) => {
  console.error(`inspect: ${error.message}`);
  process.exit(1);
});
