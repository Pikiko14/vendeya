import type { RouterConfig } from '@nuxt/schema';
import type { RouteRecordRaw } from 'vue-router';

/**
 * Alias por host: en un dominio propio o subdominio de tienda, las páginas de /t/[slug]/**
 * se sirven en la raíz (/, /p/:productSlug, /c/:category, /buscar, /checkout, /pedido/:token).
 * El slug lo resuelve server/middleware/host.ts y viaja al cliente en useState('hostSlug').
 */
function isCustomHostClient(): boolean {
  const mains = String(useRuntimeConfig().public.mainHosts)
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const host = window.location.hostname.toLowerCase();
  return !(mains.includes(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('['));
}

export default <RouterConfig>{
  routes: (routes) => {
    let custom = false;
    if (import.meta.server) {
      const event = useRequestEvent();
      const slug = event?.context.storeSlug;
      if (slug !== undefined) {
        custom = true;
        // Host desconocido → valor que el API rechaza (404 "Tienda no encontrada").
        useState<string | null>('hostSlug').value = slug ?? '__unknown__';
      }
    } else {
      custom = isCustomHostClient();
    }
    if (!custom) return routes;
    const store = routes.find((r) => r.path.startsWith('/t/:slug'));
    if (!store) return routes;
    const aliased: RouteRecordRaw = { ...(store as RouteRecordRaw), path: '/', name: undefined } as RouteRecordRaw;
    return [aliased];
  },
};
