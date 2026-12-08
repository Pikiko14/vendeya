# @vendeya/storefront — Catálogo público

Nuxt 3 (SSR) + TypeScript estricto + Tailwind 3.4 + nuxt-security. Puerto 3001.

```bash
corepack pnpm@9.15.9 --filter @vendeya/storefront dev      # http://127.0.0.1:3001/t/moda-andina
corepack pnpm@9.15.9 --filter @vendeya/storefront build    # typecheck + build
corepack pnpm@9.15.9 --filter @vendeya/storefront test     # vitest
PORT=3001 node apps/storefront/.output/server/index.mjs    # preview del build
```

## Variables de entorno

| Variable | Defecto | Uso |
|---|---|---|
| `NUXT_API_INTERNAL_URL` | `http://127.0.0.1:3000/api` | API para SSR (usar 127.0.0.1, no localhost) |
| `NUXT_PUBLIC_API_URL` | `/api` | API desde el navegador |
| `NUXT_PROXY_API` | `true` | Proxy `/api/public/**` → API interno (dev/preview; en producción Caddy enruta `/api`) |
| `NUXT_PUBLIC_SITE_URL` | `http://localhost:3001` | URLs canónicas y sitemap del host principal |
| `NUXT_PUBLIC_MAIN_HOSTS` | `localhost,127.0.0.1,vendeya.co` | Hosts que sirven `/t/{slug}` |
| `NUXT_PUBLIC_ASSETS_ORIGIN` | `http://localhost:9000` | Origen de imágenes firmadas (CSP `img-src`/`media-src`) |
| `NUXT_PUBLIC_TURNSTILE_SITE_KEY` | vacío | Turnstile invisible; vacío = `captchaToken: 'simulated-ok'` |

Las fuentes de CSP que dependen del despliegue se agregan en tiempo de ejecución (`server/plugins/csp-runtime.ts`).

## Rutas

`/t/[slug]` inicio (secciones en orden) · `/p/[productSlug]` · `/c/[category]` · `/buscar` · `/checkout` · `/pedido/[token]` · `/t/[slug]/sitemap.xml` · `/robots.txt` · `/healthz`.

**Sitemap para Google** (host principal): `/sitemap.xml` es un índice con `/sitemap-sitio.xml` (página promocional) y el `/t/{slug}/sitemap.xml` de cada tienda activa con productos públicos (`GET /public/stores-sitemap`; las tiendas con dominio propio verificado se indexan en su dominio). En Search Console se registra solo `https://vendeloya.tech/sitemap.xml`.

**Dominio propio / subdominio**: `server/middleware/host.ts` resuelve el slug con `GET /public/resolve?host=` cuando el host no está en `NUXT_PUBLIC_MAIN_HOSTS`; `app/router.options.ts` monta las mismas páginas en la raíz (`/`, `/p/:slug`, `/checkout`, …) y `/sitemap.xml` usa el slug resuelto. Host desconocido → 404.

## Decisiones

- **Caché**: no se cachea el HTML con `routeRules` SWR porque congelaría el nonce de la CSP (compartido entre visitantes). Se cachean (SWR 60 s) las lecturas GET del catálogo en el servidor (`server/routes/_sf`, lista blanca de rutas) y el API cachea en Redis.
- **Precios**: el carrito (localStorage, por tienda) solo guarda `variantId/saleUnitId/quantity`; subtotales y totales siempre de `POST /cart/quote`.
- **Tema**: solo tokens validados (Zod campo a campo) → variables CSS; paleta recalculada con `derivePalette` (contraste AA); fuentes solo de `THEME_FONTS`. Sin CSS/JS del comercio, sin `v-html`.
- **Plantillas**: `boutique`, `grid`, `wholesale` (filas con unidad de venta y cantidad rápida; las unidades se cargan al interactuar con la fila), `menu` (agrupado por categoría + abierto/cerrado).
- **Chat web**: se oculta si los endpoints de chat responden 404; mensajes como texto plano; token en sessionStorage.
