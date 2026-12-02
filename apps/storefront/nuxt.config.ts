import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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
/**
 * css-tree (saneador del CSS personalizado de @vendeya/shared): su build ESM de node lee los datos con
 * createRequire + rutas relativas, que se rompen al empaquetar el servidor. En el build del servidor
 * se usa su bundle ESM autocontenido (mismo código y datos); resuelto desde @vendeya/shared.
 */
const cssTreeBundle = join(dirname(createRequire(new URL('../../packages/shared/package.json', import.meta.url)).resolve('css-tree/package.json')), 'dist', 'csstree.esm.js');

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  telemetry: false,
  modules: ['@nuxtjs/tailwindcss', 'nuxt-security'],
  css: ['~/assets/css/main.css'],
  components: [{ path: '~/components', pathPrefix: false }],
  alias: { '@vendeya/shared': sharedSrc },
  hooks: {
    // Solo en el build del SERVIDOR: el cliente usa el campo `browser` de css-tree (datos ya
    // empaquetados) y lo deja en un chunk aparte que solo carga la vista previa con import().
    'vite:extendConfig'(config, { isServer }) {
      if (!isServer) return;
      const resolve = ((config as { resolve?: { alias?: unknown } }).resolve ??= {});
      const alias = resolve.alias as Record<string, string> | Array<{ find: string | RegExp; replacement: string }> | undefined;
      const entry = { find: /^css-tree$/, replacement: cssTreeBundle };
      resolve.alias = Array.isArray(alias) ? [entry, ...alias] : [entry, ...Object.entries(alias ?? {}).map(([find, replacement]) => ({ find, replacement: String(replacement) }))];
    },
  },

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
      /**
       * Orígenes del panel que pueden incrustar el catálogo (vista previa del editor) y enviarle
       * mensajes: lista separada por comas (NUXT_PUBLIC_PANEL_ORIGINS). Vacío = el propio origen.
       */
      panelOrigins: '',
      /**
       * Tienda pública que enlaza el botón "Ver una tienda de ejemplo" de la página promocional
       * (NUXT_PUBLIC_DEMO_STORE_SLUG). Vacío o inexistente = el botón lleva a "Cómo funciona".
       */
      demoStoreSlug: '',
      /**
       * Contacto comercial de la página promocional (NUXT_PUBLIC_CONTACT_EMAIL y
       * NUXT_PUBLIC_CONTACT_WHATSAPP). Se configuran en el servidor, no en el código. Sin correo se usa
       * ventas@DOMINIO; sin WhatsApp no se muestra el botón.
       */
      contactEmail: '',
      contactWhatsapp: '',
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
    // Páginas del catálogo: el HTML lleva un nonce de CSP por petición y lo publicado en el editor
    // debe verse al recargar → el navegador siempre revalida (los assets /_nuxt conservan su caché).
    '/t/**': { headers: { 'cache-control': 'no-cache' } },
    '/': { headers: { 'cache-control': 'no-cache' } },
    '/terminos': { headers: { 'cache-control': 'no-cache' } },
    '/privacidad': { headers: { 'cache-control': 'no-cache' } },
    // Capturas de la página promocional (nombres sin hash: caché de una semana con revalidación).
    '/landing/**': { headers: { 'cache-control': 'public, max-age=604800, stale-while-revalidate=86400' } },
    '/p/**': { headers: { 'cache-control': 'no-cache' } },
    '/c/**': { headers: { 'cache-control': 'no-cache' } },
    '/buscar': { headers: { 'cache-control': 'no-cache' } },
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
      // Incrustación controlada SOLO por CSP frame-ancestors ('self' + panel; ver csp-runtime.ts).
      xFrameOptions: false,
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
        'frame-ancestors': ["'self'"],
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
