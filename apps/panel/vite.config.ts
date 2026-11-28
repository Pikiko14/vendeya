/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@vendeya/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // VENDEYA_API permite apuntar a otra instancia del API (por defecto 127.0.0.1:3000).
      '/api/socket.io': { target: process.env.VENDEYA_API ?? 'http://127.0.0.1:3000', ws: true, changeOrigin: false },
      '/api': { target: process.env.VENDEYA_API ?? 'http://127.0.0.1:3000', changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
});
