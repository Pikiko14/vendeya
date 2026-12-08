/**
 * Sitemap. Host principal (el que se registra en Google Search Console): índice con la página
 * promocional (/sitemap-sitio.xml) y el sitemap de cada catálogo público /t/{slug}/sitemap.xml.
 * Dominio propio / subdominio: el de la tienda (el slug lo resuelve server/middleware/host.ts).
 */
interface StoreRow {
  slug: string;
  updatedAt: string;
}

export default defineEventHandler(async (event) => {
  const slug = event.context.storeSlug;
  if (slug === undefined) {
    const site = String(useRuntimeConfig(event).public.siteUrl || '').replace(/\/$/, '');
    let stores: StoreRow[] = [];
    try {
      const rows = await fetchCatalog('/public/stores-sitemap', '');
      stores = Array.isArray(rows) ? (rows as StoreRow[]) : [];
    } catch {
      // Si el API no responde, el índice sigue siendo válido con la página promocional.
    }
    const entry = (loc: string, lastmod?: string) => {
      const d = lastmod ? new Date(lastmod) : null;
      const mod = d && !Number.isNaN(d.getTime()) ? `<lastmod>${d.toISOString()}</lastmod>` : '';
      return `<sitemap><loc>${xmlEscape(loc)}</loc>${mod}</sitemap>`;
    };
    const body = [
      entry(`${site}/sitemap-sitio.xml`),
      ...stores.filter((s) => typeof s?.slug === 'string' && /^[a-z0-9-]{2,60}$/.test(s.slug)).map((s) => entry(`${site}/t/${s.slug}/sitemap.xml`, s.updatedAt)),
    ].join('');
    setHeader(event, 'content-type', 'application/xml; charset=utf-8');
    setHeader(event, 'cache-control', 'public, max-age=3600');
    return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</sitemapindex>`;
  }
  if (typeof slug !== 'string') throw createError({ statusCode: 404, statusMessage: 'No encontrado' });
  return renderStoreSitemap(event, slug, `https://${requestHostname(event)}`, '');
});
