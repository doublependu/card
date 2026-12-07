// The renderer's sandbox, for development only: npx vite shared/sandbox --port 5299 (from the repo root). A plain Vite config, not
// makeConfig: no loading screen, no single file, nothing deployed.

import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: { __SINGLE__: false },
  server: { port: 5299 },
  build: { target: 'es2022', emptyOutDir: true, chunkSizeWarningLimit: 1200 }
});
