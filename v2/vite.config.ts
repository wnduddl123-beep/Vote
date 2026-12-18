import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  plugins: [preact({ prerender: { enabled: false } })],
  build: {
    target: ['es2020', 'safari15', 'chrome100', 'edge100'],
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        vote: resolve(__dirname, 'vote.html'),
        admin: resolve(__dirname, 'admin.html'),
        display: resolve(__dirname, 'display.html'),
      },
    },
  },
  server: { port: 5173, host: true },
});
