export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'text/plain; charset=utf-8');
  setHeader(event, 'cache-control', 'public, max-age=3600');
  const slug = event.context.storeSlug;
  if (slug === null) return 'User-agent: *\nDisallow: /\n';
  if (typeof slug === 'string') {
    const host = requestHostname(event);
    return ['User-agent: *', 'Allow: /', 'Disallow: /checkout', 'Disallow: /pedido/', 'Disallow: /api/', `Sitemap: https://${host}/sitemap.xml`, ''].join('\n');
  }
  return ['User-agent: *', 'Allow: /t/', 'Disallow: /t/*/checkout', 'Disallow: /t/*/pedido/', 'Disallow: /api/', 'Disallow: /_sf/', ''].join('\n');
});
