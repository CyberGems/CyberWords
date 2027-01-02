#!/usr/bin/env node
/**
 * Stop the previous dev instance of this exact project before `npm run tauri dev`
 * rebuilds.
 *
 * The old `predev` ran `taskkill /f /im CyberWords.exe`, which matches the image
 * name alone. In a suite where several agents build different projects at the
 * same time, that is too broad: it can kill a release build the user has open,
 * or an instance another session is testing. Ownership is decided by executable
 * path here instead, and the dev server is matched by its command line, so only
 * processes that belong to this checkout are terminated.
 *
 * All matching happens in Node. Building a PowerShell filter string around a
 * Windows path is fragile, because single quotes do not escape backslashes, and
 * a mismatch here silently stops the script from doing anything.
 *
 * The script never fails the dev start: if something cannot be stopped it says
 * so, and the build continues so the real error (a locked file, an occupied
 * port) surfaces instead of being hidden.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// C:\CyberGems is a junction to E:\CyberGems. Use the real path for the binary
// so a dev instance started from either side is recognized as this checkout.
const root = fs.realpathSync(scriptRoot);
const devBinary = path.join(root, 'src-tauri', 'target', 'debug', 'CyberWords.exe');

/** The dev server port, read from the Vite config so the two cannot drift. */
function devPort() {
  const config = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  const match = config.match(/port:\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function powershell(script) {
  try {
    return execFileSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
  } catch {
    return '';
  }
}

/** Normalizes a Windows path for comparison: real target, back slashes, lower case. */
function normalizePath(value) {
  const raw = (value ?? '').replaceAll('/', '\\');
  try {
    return fs.realpathSync.native(raw).replaceAll('/', '\\').toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

/**
 * Kills the processes in `pids` that belong to this checkout.
 * Returns how many were stopped and how many belonged elsewhere.
 */
function stopOwned(entries, isOurs) {
  const result = { stopped: 0, foreign: 0 };
  for (const entry of entries) {
    if (!isOurs(entry)) {
      result.foreign += 1;
      continue;
    }
    powershell(`Stop-Process -Id ${entry.pid} -Force -ErrorAction SilentlyContinue`);
    result.stopped += 1;
  }
  return result;
}

/** Lists this app's processes with their executable path, parsed from JSON. */
function appProcesses() {
  const json = powershell(
    `Get-CimInstance Win32_Process -Filter "Name='CyberWords.exe'" | ` +
      `Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress`
  );
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list
      .filter((entry) => entry && entry.ProcessId)
      .map((entry) => ({ pid: entry.ProcessId, exe: entry.ExecutablePath }));
  } catch {
    return [];
  }
}

/** Lists the processes listening on `port` with their command line. */
function portOwners(port) {
  const json = powershell(
    `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ` +
      `Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { ` +
      `$p = Get-CimInstance Win32_Process -Filter "ProcessId=$_" -ErrorAction SilentlyContinue; ` +
      `if ($p) { [pscustomobject]@{ pid = $p.ProcessId; cmd = $p.CommandLine } } } | ` +
      `ConvertTo-Json -Compress`
  );
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.filter((entry) => entry && entry.pid);
  } catch {
    return [];
  }
}

const wanted = normalizePath(devBinary);
const app = stopOwned(appProcesses(), (entry) => normalizePath(entry.exe) === wanted);

const port = devPort();
let freedPort = null;
if (port) {
  // Node realpaths the entry script, so `root` alone loses the C:\ alias the
  // user launched from. Add the invocation folder when it is this checkout.
  const ourRoots = new Set([
    scriptRoot.replaceAll('/', '\\').toLowerCase(),
    normalizePath(root),
  ]);
  const cwd = process.cwd();
  if (normalizePath(cwd) === normalizePath(root)) {
    ourRoots.add(cwd.replaceAll('/', '\\').toLowerCase());
  }
  freedPort = stopOwned(portOwners(port), (entry) => {
    const cmd = (entry.cmd ?? '').replaceAll('/', '\\').toLowerCase();
    return [...ourRoots].some((rootPath) => cmd.includes(rootPath));
  });
}

if (app.stopped > 0) {
  console.log(`predev: stopped ${app.stopped} dev instance(s) of this checkout`);
}
if (freedPort && freedPort.stopped > 0) {
  console.log(`predev: freed port ${port}`);
}
if (freedPort && freedPort.foreign > 0) {
  console.log(
    `predev: port ${port} is held by a process from another project; leaving it alone`
  );
}
