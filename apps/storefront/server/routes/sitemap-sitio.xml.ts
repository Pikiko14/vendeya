/**
 * Páginas del sitio principal (página promocional). Términos y privacidad son borrador (noindex)
 * y no se listan. Solo existe en el host principal.
 */
export default defineEventHandler((event) => {
  if (event.context.storeSlug !== undefined) throw createError({ statusCode: 404, statusMessage: 'No encontrado' });
  const site = String(useRuntimeConfig(event).public.siteUrl || '').replace(/\/$/, '');
  setHeader(event, 'content-type', 'application/xml; charset=utf-8');
  setHeader(event, 'cache-control', 'public, max-age=3600');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${xmlEscape(`${site}/`)}</loc><changefreq>weekly</changefreq><priority>1.0</priority></url></urlset>`;
});
