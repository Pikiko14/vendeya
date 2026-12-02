/**
 * Sitemap. Host principal: la página promocional (las páginas legales son borrador y no se indexan).
 * Dominio propio / subdominio: el de la tienda (el slug lo resuelve server/middleware/host.ts).
 */
export default defineEventHandler((event) => {
  const slug = event.context.storeSlug;
  if (slug === undefined) {
    const site = String(useRuntimeConfig(event).public.siteUrl || '').replace(/\/$/, '');
    setHeader(event, 'content-type', 'application/xml; charset=utf-8');
    setHeader(event, 'cache-control', 'public, max-age=3600');
    return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${xmlEscape(`${site}/`)}</loc></url></urlset>`;
  }
  if (typeof slug !== 'string') throw createError({ statusCode: 404, statusMessage: 'No encontrado' });
  return renderStoreSitemap(event, slug, `https://${requestHostname(event)}`, '');
});
