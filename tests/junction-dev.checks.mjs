#!/usr/bin/env node
/**
 * The checkout lives behind a Windows junction (C:\CyberGems -> E:\CyberGems).
 * Vite realpaths module ids while keeping the configured root as given, so a
 * dev server started from the junction has to resolve the real root itself.
 * The static smoke check guards the config text; this one starts the real dev
 * server from the alias and asks it for the transformed entry modules.
 */

import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync.native(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
);

function aliasRoot() {
  if (process.platform !== 'win32') return null;
  const candidates = [
    process.env.CYBERWORDS_JUNCTION_PATH,
    'C:/CyberGems/CyberWords',
  ].filter(Boolean);
  for (const candidate of candidates) {
    let resolved;
    try {
      resolved = fs.realpathSync.native(candidate);
    } catch {
      continue;
    }
    if (resolved.toLowerCase() === root.toLowerCase() && path.resolve(candidate).toLowerCase() !== root.toLowerCase()) {
      return path.resolve(candidate);
    }
  }
  return null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function stopProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
      return;
    } catch {
      // Fall through to the generic kill.
    }
  }
  child.kill();
}

async function fetchText(port, pathname) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    signal: AbortSignal.timeout(1500),
  });
  return { response, text: await response.text() };
}

async function waitForModule(port, pathname, state) {
  const deadline = Date.now() + 25000;
  let last = 'no response yet';
  while (Date.now() < deadline) {
    if (state.exited !== null) {
      throw new Error(
        `Vite exited with code ${state.exited} before serving ${pathname}\n${state.logs.slice(-2000)}`
      );
    }
    try {
      const { response, text } = await fetchText(port, pathname);
      if (response.status === 200) return { response, text };
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error.cause?.code ?? error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(
    `timed out waiting for ${pathname} (${last})\n${state.logs.slice(-2000)}`
  );
}

const alias = aliasRoot();
const skip = alias
  ? false
  : 'no junction path resolving to this checkout (expected C:/CyberGems/CyberWords)';

test(
  'the dev server serves transformed entry modules from the junction path',
  { skip, timeout: 45000 },
  async () => {
    const port = await freePort();
    const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
    const state = { logs: '', exited: null };
    const child = spawn(
      process.execPath,
      [viteBin, '--port', String(port), '--strictPort'],
      {
        cwd: alias,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const capture = (chunk) => {
      state.logs = `${state.logs}${chunk}`.slice(-8000);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('exit', (code) => {
      state.exited = code;
    });

    try {
      for (const pathname of ['/src/main.tsx', '/src/tray-pin-main.tsx']) {
        const { response, text } = await waitForModule(port, pathname, state);
        assert.match(
          response.headers.get('content-type') ?? '',
          /javascript/,
          `${pathname} was not served as JavaScript`
        );
        assert.match(
          text,
          /\bjsx(?:DEV)?\(/,
          `${pathname} was served without compiled JSX`
        );
        assert.ok(
          !text.includes('<React.StrictMode>'),
          `${pathname} was served as raw TSX`
        );
        assert.ok(
          !text.includes("from 'react'") && !text.includes('from "react"'),
          `${pathname} kept a bare React import instead of an optimized dependency`
        );
        const optimized = text.match(
          /\/node_modules\/\.vite\/deps\/[A-Za-z0-9._@-]+\.js\?v=[A-Za-z0-9_-]+/
        );
        if (optimized) {
          const dep = await waitForModule(port, optimized[0], state);
          assert.equal(
            dep.response.status,
            200,
            `optimized dependency ${optimized[0]} did not load`
          );
        }
      }

      assert.equal(state.exited, null, `Vite exited early\n${state.logs.slice(-2000)}`);
      const final = await fetchText(port, '/src/main.tsx');
      assert.equal(final.response.status, 200, 'the dev server stopped serving after optimizing');
    } finally {
      stopProcessTree(child);
    }
  }
);
