import { fileURLToPath } from 'node:url';

/**
 * Catálogo público de VendeYa (Nuxt 3, SSR).
 *
 * Notas de seguridad:
 *  - CSP estricta con nonce por petición (nuxt-security). Los orígenes que dependen del
 *    despliegue (imágenes firmadas, Turnstile, API absoluta) se agregan EN TIEMPO DE EJECUCIÓN
 *    en server/plugins/csp-runtime.ts a partir de las variables NUXT_PUBLIC_*.
 *  - No se cachea el HTML completo con SWR: el nonce quedaría congelado y compartido entre
 *    visitantes. En su lugar se cachean (SWR 60 s) las lecturas del catálogo en el servidor
 *    (server/routes/_sf) y el API cachea en Redis.
 */
const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  telemetry: false,
  modules: ['@nuxtjs/tailwindcss', 'nuxt-security'],
  css: ['~/assets/css/main.css'],
  components: [{ path: '~/components', pathPrefix: false }],
  alias: { '@vendeya/shared': sharedSrc },

  typescript: { strict: true },

  runtimeConfig: {
    /** Lecturas desde el servidor (SSR). Usar 127.0.0.1 (localhost resuelve IPv6 primero en Windows). */
    apiInternalUrl: 'http://127.0.0.1:3000/api',
    /** Proxy /api → API interno (dev/preview; en producción Caddy enruta /api antes de llegar aquí). */
    proxyApi: true,
    public: {
      apiUrl: '/api',
      mainHosts: 'localhost,127.0.0.1,vendeya.co',
      siteUrl: 'http://localhost:3001',
      turnstileSiteKey: '',
      assetsOrigin: 'http://localhost:9000',
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'es-CO' },
      charset: 'utf-8',
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      title: 'VendeYa',
      meta: [{ name: 'format-detection', content: 'telephone=no' }],
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      ],
    },
  },

  experimental: {
    viewTransition: true,
  },

  routeRules: {
    // Pedido y checkout: datos personales → nunca en caché compartida ni indexados.
    '/t/*/pedido/**': { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
    '/t/*/checkout': { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
    '/pedido/**': { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
    '/checkout': { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
  },

  nitro: {
    devProxy: {
      '/api': { target: 'http://127.0.0.1:3000/api', changeOrigin: true },
    },
    compressPublicAssets: true,
  },

  security: {
    nonce: true,
    rateLimiter: false,
    xssValidator: false, // la salida siempre se escapa; el API valida las entradas
    corsHandler: false,
    requestSizeLimiter: {
      maxRequestSizeInBytes: 200_000,
      maxUploadFileRequestInBytes: 6 * 1024 * 1024,
    },
    headers: {
      crossOriginEmbedderPolicy: 'unsafe-none',
      crossOriginOpenerPolicy: 'same-origin-allow-popups',
      crossOriginResourcePolicy: 'same-origin',
      referrerPolicy: 'strict-origin-when-cross-origin',
      strictTransportSecurity: { maxAge: 31536000, includeSubdomains: true, preload: false },
      xFrameOptions: 'DENY',
      xContentTypeOptions: 'nosniff',
      permissionsPolicy: {
        camera: [],
        microphone: [],
        geolocation: [],
        'display-capture': [],
        fullscreen: ['self'],
        payment: [],
        usb: [],
      },
      contentSecurityPolicy: {
        'default-src': ["'self'"],
        'base-uri': ["'none'"],
        'object-src': ["'none'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        'script-src': ["'self'", "'nonce-{{nonce}}'", "'strict-dynamic'"],
        'script-src-attr': ["'none'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'connect-src': ["'self'"],
        'frame-src': ["'none'"],
        'worker-src': ["'self'"],
        'manifest-src': ["'self'"],
        'upgrade-insecure-requests': false,
      },
    },
  },
});
