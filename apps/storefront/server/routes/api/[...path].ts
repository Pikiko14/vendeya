/**
 * Proxy /api/public/** → API interno (dev y preview sin Caddy). En producción Caddy enruta /api
 * directamente al API y esta ruta no se alcanza. SOLO expone endpoints públicos.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event);
  if (!config.proxyApi) throw createError({ statusCode: 404, statusMessage: 'Not found' });
  const path = event.path.replace(/^\/api/, '');
  if (!/^\/public\/[A-Za-z0-9/_?=&%.,:+-]*$/.test(path)) throw createError({ statusCode: 404, statusMessage: 'Not found' });
  const ip = getRequestIP(event, { xForwardedFor: false }) ?? '';
  return proxyRequest(event, `${config.apiInternalUrl}${path}`, {
    headers: { 'x-forwarded-for': ip },
  });
});
