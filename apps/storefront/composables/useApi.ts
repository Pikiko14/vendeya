/**
 * Acceso al API público.
 *  - Servidor (SSR): lecturas del catálogo vía la ruta interna /_sf (cacheada SWR 60 s);
 *    el resto directo a runtimeConfig.apiInternalUrl.
 *  - Navegador: runtimeConfig.public.apiUrl (por defecto /api, mismo origen).
 */
const CACHEABLE = /^\/public\/(stores\/[a-z0-9-]{2,60}(\/products(\/[a-z0-9-]{1,80})?|\/sitemap)?|resolve)$/;

type Query = Record<string, string | number | boolean | null | undefined>;

function clean(query?: Query) {
  if (!query) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '' && v !== false) out[k] = String(v);
  return out;
}

export function useApi() {
  const config = useRuntimeConfig();
  const requestFetch = import.meta.server ? (useRequestFetch() as typeof $fetch) : null;

  function get<T>(path: string, query?: Query): Promise<T> {
    const q = clean(query);
    if (import.meta.server) {
      if (CACHEABLE.test(path) && requestFetch) return requestFetch<T>(`/_sf${path}` as string, { query: q }) as Promise<T>;
      return $fetch<T>(path as string, { baseURL: config.apiInternalUrl as string, query: q, timeout: 8000 }) as Promise<T>;
    }
    return $fetch<T>(path as string, { baseURL: config.public.apiUrl, query: q, timeout: 15000 }) as Promise<T>;
  }

  function post<T>(path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    return $fetch<T>(path as string, {
      baseURL: config.public.apiUrl,
      method: 'POST',
      body: body as Record<string, unknown> | FormData,
      headers,
      timeout: 20000,
    }) as Promise<T>;
  }

  return { get, post };
}

export interface ApiErrorInfo {
  status: number;
  code: string | null;
  messages: string[];
}

/** Normaliza errores de ofetch → mensajes en español aptos para mostrar (texto plano). */
export function apiError(e: unknown, fallback = 'Algo salió mal. Intenta de nuevo.'): ApiErrorInfo {
  const err = e as { statusCode?: number; status?: number; data?: { message?: unknown; code?: unknown } };
  const status = err?.statusCode ?? err?.status ?? 0;
  const raw = err?.data?.message;
  const messages = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .filter((m): m is string => typeof m === 'string')
    .map((m) => m.slice(0, 300));
  if (!messages.length) {
    if (status === 0) messages.push('No hay conexión. Revisa tu internet e intenta de nuevo.');
    else if (status === 429) messages.push('Demasiados intentos. Espera un momento.');
    else messages.push(fallback);
  }
  return { status, code: typeof err?.data?.code === 'string' ? err.data.code : null, messages };
}
