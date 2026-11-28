export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') ?? '';
  const config = useRuntimeConfig(event);
  const origin = String(config.public.siteUrl).replace(/\/$/, '');
  return renderStoreSitemap(event, slug, origin, `/t/${slug}`);
});
