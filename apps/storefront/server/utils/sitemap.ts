import type { H3Event } from 'h3';

interface SitemapRow {
  slug: string;
  updatedAt: string;
}

/** Sitemap por tienda: inicio, categorías y productos públicos. */
export async function renderStoreSitemap(event: H3Event, slug: string, origin: string, base: string) {
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Tienda no encontrada' });
  let rows: SitemapRow[];
  let categories: Array<{ slug: string }> = [];
  try {
    rows = (await fetchCatalog(`/public/stores/${slug}/sitemap`, '')) as SitemapRow[];
    const info = (await fetchCatalog(`/public/stores/${slug}`, '')) as { categories?: Array<{ slug: string }> };
    categories = Array.isArray(info?.categories) ? info.categories : [];
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'Tienda no encontrada' });
  }
  const url = (path: string, lastmod?: string) =>
    `<url><loc>${xmlEscape(`${origin}${base}${path}`)}</loc>${lastmod ? `<lastmod>${xmlEscape(new Date(lastmod).toISOString())}</lastmod>` : ''}</url>`;
  const body = [
    url(base ? '' : '/'),
    ...categories.filter((c) => /^[a-z0-9-]{1,60}$/.test(c.slug)).map((c) => url(`/c/${c.slug}`)),
    ...rows.filter((r) => /^[a-z0-9-]{1,80}$/.test(r.slug)).map((r) => url(`/p/${r.slug}`, r.updatedAt)),
  ].join('');
  setHeader(event, 'content-type', 'application/xml; charset=utf-8');
  setHeader(event, 'cache-control', 'public, max-age=600');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}
