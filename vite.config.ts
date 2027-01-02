import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

// C:\CyberGems is a junction to E:\CyberGems. Vite realpaths module ids while
// keeping the configured root as given, so a C:\ root paired with E:\ modules
// fails the dev server's serving check: it then serves raw TSX (blank window,
// dead tray menu) and the production build breaks. Resolve the real path so
// starting from either side of the junction uses the same root.
const projectRoot = fs.realpathSync(__dirname);
const frontendRoot = path.join(projectRoot, 'frontend');
// Keep process.cwd() on the same drive as the real root: Vite's dependency
// optimizer computes output paths relative to cwd, and comparing C:\ against
// E:\ breaks its manifest (esbuildOutputFromId returns undefined and the dev
// server exits after pre-bundling).
process.chdir(projectRoot);

const REACT_PACKAGES = new Set(['react', 'react-dom', 'scheduler']);
const I18N_PACKAGES = new Set(['i18next', 'react-i18next', 'i18next-browser-languagedetector']);

function packageName(id: string): string {
  const marker = 'node_modules/';
  const start = id.lastIndexOf(marker) + marker.length;
  const rest = id.slice(start);
  if (rest.startsWith('@')) {
    return rest.split('/').slice(0, 2).join('/');
  }
  return rest.split('/')[0];
}

export default defineConfig({
  plugins: [react()],
  root: frontendRoot,
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.join(frontendRoot, 'index.html'),
        trayPin: path.join(frontendRoot, 'tray-pin.html'),
      },
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          const pkg = packageName(id);
          if (REACT_PACKAGES.has(pkg)) return 'react-vendor';
          if (I18N_PACKAGES.has(pkg)) return 'i18n';
          return 'vendor';
        },
      },
    },
  },
  server: {
    port: 1425,
    strictPort: true,
  },
});
