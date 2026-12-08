import { LANDING_TOPICS } from '~/utils/landing-topics';

/**
 * Páginas del sitio principal: inicio y páginas de soluciones. Términos y privacidad son borrador
 * (noindex) y no se listan. Solo existe en el host principal.
 */
export default defineEventHandler((event) => {
  if (event.context.storeSlug !== undefined) throw createError({ statusCode: 404, statusMessage: 'No encontrado' });
  const site = String(useRuntimeConfig(event).public.siteUrl || '').replace(/\/$/, '');
  const url = (path: string, lastmod?: string) =>
    `<url><loc>${xmlEscape(`${site}${path}`)}</loc>${lastmod ? `<lastmod>${xmlEscape(lastmod)}</lastmod>` : ''}</url>`;
  const latest = LANDING_TOPICS.map((t) => t.updated).sort().at(-1);
  const body = [url('/', latest), ...LANDING_TOPICS.map((t) => url(`/${t.slug}`, t.updated))].join('');
  setHeader(event, 'content-type', 'application/xml; charset=utf-8');
  setHeader(event, 'cache-control', 'public, max-age=3600');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
});
