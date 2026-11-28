// Сборка в один index.html (всё внутри, работает и с file://, и на GitHub Pages).
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD__: JSON.stringify('play') },
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  resolve: { alias: { '@shared': path.join(here, 'kit') }, dedupe: ['phaser'] },
  build: { target: 'es2020', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 5000, cssCodeSplit: false, outDir: 'docs', emptyOutDir: true, reportCompressedSize: false },
  server: { host: '127.0.0.1', port: 5553 },
});
