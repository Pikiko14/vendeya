import type { H3Event } from 'h3';

/** Rutas del API público que se pueden leer (y cachear) desde el servidor del catálogo. */
export const CACHEABLE_PATH = /^\/public\/(stores\/[a-z0-9-]{2,60}(\/products(\/[a-z0-9-]{1,80})?|\/sitemap)?|resolve)$/;
const ALLOWED_QUERY = ['q', 'category', 'page', 'pageSize', 'featured', 'offers', 'host'];

export function cleanCatalogQuery(query: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const key of ALLOWED_QUERY) {
    const v = query[key];
    if (typeof v === 'string' && v.length > 0 && v.length <= 253) params.set(key, v);
  }
  params.sort();
  return params.toString();
}

async function readCatalog(path: string, qs: string): Promise<unknown> {
  const { apiInternalUrl } = useRuntimeConfig();
  return $fetch(`${apiInternalUrl}${path}${qs ? `?${qs}` : ''}`, { timeout: 8000, retry: 0 });
}

/** Productos, detalle y sitemap: SWR 60 s. Los errores NO se cachean. */
const fetchCatalogLong = defineCachedFunction(readCatalog, { name: 'catalog', maxAge: 60, swr: true });

/**
 * Info de la tienda (diseño, textos, horarios): SWR 5 s, para que lo publicado en el editor se vea
 * casi de inmediato. El API ya la cachea en Redis y la invalida al publicar, así que es barato.
 */
const fetchStoreInfo = defineCachedFunction(readCatalog, { name: 'store-info', maxAge: 5, swr: true });

const STORE_INFO_PATH = /^\/public\/stores\/[a-z0-9-]{2,60}$/;

export function fetchCatalog(path: string, qs: string): Promise<unknown> {
  return STORE_INFO_PATH.test(path) ? fetchStoreInfo(path, qs) : fetchCatalogLong(path, qs);
}

/** Dominio propio / subdominio → slug (cache 5 min). */
export const resolveHostSlug = defineCachedFunction(
  async (host: string): Promise<string | null> => {
    const { apiInternalUrl } = useRuntimeConfig();
    try {
      const r = await $fetch<{ slug: string }>(`${apiInternalUrl}/public/resolve`, { query: { host }, timeout: 5000, retry: 0 });
      return typeof r?.slug === 'string' && /^[a-z0-9-]{2,60}$/.test(r.slug) ? r.slug : null;
    } catch {
      return null;
    }
  },
  { name: 'host-resolve', maxAge: 300, swr: true },
);

export function isMainHost(event: H3Event, host: string): boolean {
  const config = useRuntimeConfig(event);
  const mains = String(config.public.mainHosts)
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return !host || mains.includes(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
}

export function requestHostname(event: H3Event): string {
  return (getRequestHost(event) || '').toLowerCase().replace(/:\d+$/, '');
}

export function xmlEscape(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}
