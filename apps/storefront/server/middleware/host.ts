/**
 * Tiendas por dominio propio o subdominio ({slug}.vendeya.co).
 * Si el host no es uno de los principales (NUXT_PUBLIC_MAIN_HOSTS), se resuelve el slug con
 * GET /public/resolve?host= y se deja en event.context.storeSlug. app/router.options.ts usa ese
 * dato para servir las mismas páginas en /, /p/:slug, /c/:cat, /buscar, /checkout, /pedido/:token.
 */
export default defineEventHandler(async (event) => {
  const path = event.path;
  if (/^\/(_nuxt|_sf|_lp|landing\/|api|__nuxt|healthz|favicon)/.test(path)) return;
  const host = requestHostname(event);
  if (isMainHost(event, host)) return;
  if (!/^[a-z0-9.-]{1,253}$/.test(host)) {
    event.context.storeSlug = null;
    return;
  }
  event.context.storeSlug = await resolveHostSlug(host);
});

declare module 'h3' {
  interface H3EventContext {
    /** undefined = host principal; null = host desconocido; string = slug resuelto. */
    storeSlug?: string | null;
  }
}
