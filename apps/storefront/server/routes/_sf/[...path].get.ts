/**
 * BFF de solo lectura para el SSR: proxy cacheado (SWR 60 s) a las rutas GET públicas del catálogo.
 * Solo rutas en lista blanca y parámetros conocidos (sin SSRF ni lectura de rutas privadas).
 */
export default defineEventHandler(async (event) => {
  const path = `/${getRouterParam(event, 'path') ?? ''}`;
  if (!CACHEABLE_PATH.test(path)) throw createError({ statusCode: 404, statusMessage: 'Not found' });
  const qs = cleanCatalogQuery(getQuery(event));
  try {
    const data = await fetchCatalog(path, qs);
    setHeader(event, 'cache-control', 'no-store');
    return data;
  } catch (e) {
    const err = e as { statusCode?: number; data?: unknown };
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502;
    throw createError({ statusCode: status, statusMessage: status === 404 ? 'No encontrado' : 'Error del catálogo', data: err.data });
  }
});
