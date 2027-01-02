#!/usr/bin/env node
/**
 * The checkout lives behind a Windows junction (C:\CyberGems -> E:\CyberGems).
 * Vite realpaths module ids while keeping the configured root as given, so a
 * dev server started from the junction has to resolve the real root itself.
 * The static smoke check guards the config text; this one starts Vite from the
 * alias and asks it for the transformed entry modules.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    if (
      resolved.toLowerCase() === root.toLowerCase() &&
      path.resolve(candidate).toLowerCase() !== root.toLowerCase()
    ) {
      return path.resolve(candidate);
    }
  }
  return null;
}

const alias = aliasRoot();
const skip = alias
  ? false
  : 'no junction path resolving to this checkout (expected C:/CyberGems/CyberWords)';

const MODULES = ['/src/main.tsx', '/src/tray-pin-main.tsx'];

test(
  'Vite serves transformed entry modules when started from the junction path',
  { skip, timeout: 30000 },
  () => {
    const viteEntry = pathToFileURL(
      path.join(root, 'node_modules', 'vite', 'dist', 'node', 'index.js')
    ).href;
    // Run in a child: Vite's config loader keeps an esbuild service pipe alive
    // past server.close(), which would keep the test runner process open.
    const script = `
      const { createServer } = await import(${JSON.stringify(viteEntry)});
      const server = await createServer({
        server: { middlewareMode: true },
        appType: 'custom',
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      const modules = {};
      try {
        for (const pathname of ${JSON.stringify(MODULES)}) {
          const result = await server.transformRequest(pathname);
          modules[pathname] = result?.code ?? '';
        }
        process.stdout.write(JSON.stringify({ root: server.config.root, modules }));
      } finally {
        await server.close();
      }
      process.exit(0);
    `;
    const raw = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      {
        cwd: alias,
        encoding: 'utf8',
        timeout: 25000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      }
    );
    const { root: resolvedRoot, modules } = JSON.parse(raw);

    const expectedRoot = path.join(root, 'frontend');
    assert.equal(
      path.resolve(resolvedRoot).toLowerCase(),
      expectedRoot.toLowerCase(),
      'Vite did not resolve the real frontend root from the junction'
    );
    for (const pathname of MODULES) {
      const code = modules[pathname] ?? '';
      assert.ok(code, `${pathname} was not transformed`);
      assert.match(
        code,
        /\bjsx(?:DEV)?\(/,
        `${pathname} was served without compiled JSX`
      );
      assert.ok(
        !code.includes('<React.StrictMode>'),
        `${pathname} was served as raw TSX`
      );
      assert.match(
        code,
        /\/node_modules\//,
        `${pathname} was not rewritten to package imports from node_modules`
      );
    }
  }
);
