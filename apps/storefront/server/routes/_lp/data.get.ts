import { sanitizePlans, type LandingData } from '~/utils/landing';

/**
 * Datos de la página promocional: planes públicos (GET /billing/plans) y si la tienda de ejemplo
 * existe. Cacheado 5 min (SWR); los errores no se cachean (la función lanza) y la página muestra
 * entonces un enlace a los planes del panel en lugar de precios.
 */
const loadLanding = defineCachedFunction(
  async (): Promise<LandingData> => {
    const config = useRuntimeConfig();
    const plans = sanitizePlans(await $fetch(`${config.apiInternalUrl}/billing/plans`, { timeout: 6000, retry: 0 }));
    if (!plans.length) throw new Error('sin planes');
    const slug = String(config.public.demoStoreSlug || '');
    let demoStore: string | null = null;
    if (/^[a-z0-9-]{2,60}$/.test(slug)) {
      try {
        await fetchCatalog(`/public/stores/${slug}`, '');
        demoStore = slug;
      } catch {
        demoStore = null;
      }
    }
    return { plans, demoStore };
  },
  { name: 'landing', maxAge: 300, swr: true },
);

export default defineEventHandler(async (event): Promise<LandingData> => {
  setHeader(event, 'cache-control', 'no-store');
  try {
    return await loadLanding();
  } catch {
    return { plans: [], demoStore: null };
  }
});
