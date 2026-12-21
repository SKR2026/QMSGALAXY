import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const shared = fileURLToPath(new URL('../functions/shared', import.meta.url));
const fnSrc = fileURLToPath(new URL('../functions', import.meta.url));
// The app lives at https://www.qmsgalaxy.com/pp-fr/ - assets are built with that base and written to dist/pp-fr/.
export const BASE = '/pp-fr/';
export default defineConfig({
  base: BASE,
  plugins: [react()],
  resolve: { alias: { '@shared': shared, '@functions': fnSrc } },
  server: { fs: { allow: ['..'] } },
  build: { outDir: 'dist/pp-fr', emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { output: { manualChunks: { firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/functions', 'firebase/storage'], charts: ['recharts'], office: ['xlsx', 'jspdf', 'jspdf-autotable'] } } } },
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.jsx', 'src/**/*.test.js'], setupFiles: ['src/test/setup.js'], testTimeout: 20000, server: { deps: { inline: [/recharts/] } } },
});
