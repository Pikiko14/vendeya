/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const API = process.env.VENDEYA_API ?? 'http://127.0.0.1:3000';

export default defineConfig({
  // Se publica bajo /ops/ detrás de Caddy: router, manifest y service worker usan esta base.
  base: '/ops/',
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'theme-init.js'],
      manifest: {
        id: '/ops/',
        name: 'VendeYa Ops',
        short_name: 'VendeYa Ops',
        description: 'Preventa en ruta, bodega y punto de venta de VendeYa, también sin conexión.',
        lang: 'es-CO',
        dir: 'ltr',
        start_url: '/ops/',
        scope: '/ops/',
        display: 'standalone',
        // 'any': el POS se usa en tabletas y equipos de caja en horizontal.
        orientation: 'any',
        theme_color: '#4f46e5',
        background_color: '#0b0d14',
        categories: ['business', 'productivity'],
        shortcuts: [{ name: 'Punto de venta', short_name: 'POS', url: '/ops/pos', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] }],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // App shell precacheado (incluye los chunks diferidos del POS y de `qrcode`, para que
        // /ops/pos abra sin conexión tras la primera visita). La API NUNCA se cachea en el service
        // worker: los datos viven en IndexedDB.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/ops/index.html',
        navigateFallbackAllowlist: [/^\/ops\//],
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@vendeya/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: API,
        changeOrigin: false,
        // Solo desarrollo y opt-in: si sirves la app en otro puerto (p. ej. 5175 porque 5174 está
        // ocupado), VENDEYA_DEV_ORIGIN hace que el proxy presente un Origin de la lista blanca del API.
        configure: (proxy) => {
          const origin = process.env.VENDEYA_DEV_ORIGIN;
          if (origin) proxy.on('proxyReq', (req) => req.getHeader('origin') && req.setHeader('origin', origin));
        },
      },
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
