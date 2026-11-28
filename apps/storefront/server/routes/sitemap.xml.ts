/** Sitemap en dominio propio / subdominio (el slug lo resuelve server/middleware/host.ts). */
export default defineEventHandler((event) => {
  const slug = event.context.storeSlug;
  if (typeof slug !== 'string') throw createError({ statusCode: 404, statusMessage: 'No encontrado' });
  return renderStoreSitemap(event, slug, `https://${requestHostname(event)}`, '');
});
