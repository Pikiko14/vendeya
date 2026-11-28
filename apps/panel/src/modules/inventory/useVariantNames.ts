import { reactive } from 'vue';
import { inventoryApi, variantLabel, type VariantInfo } from './api';

/**
 * Caché de nombres de variantes para listas que solo traen `variantId`
 * (ajustes, traslados, entradas, lotes). Se llena con el stock y, para los que falten,
 * con el kardex de cada variante.
 */
const cache = reactive(new Map<string, VariantInfo>());
let preloaded: Promise<void> | null = null;

function preload() {
  preloaded ??= (async () => {
    for (let page = 1; page <= 3; page++) {
      const r = await inventoryApi.stock({ page, pageSize: 100 }).catch(() => null);
      if (!r) break;
      for (const s of r.items) cache.set(s.variantId, s.variant);
      if (page >= r.pages) break;
    }
  })();
  return preloaded;
}

export function rememberVariant(v: VariantInfo | undefined | null) {
  if (v) cache.set(v.id, v);
}

export async function resolveVariants(ids: string[]) {
  await preload();
  const missing = [...new Set(ids)].filter((id) => !cache.has(id)).slice(0, 30);
  await Promise.all(
    missing.map(async (variantId) => {
      const r = await inventoryApi.movements({ variantId, pageSize: 1 }).catch(() => null);
      const v = r?.items[0]?.variant;
      if (v) cache.set(variantId, v);
    }),
  );
}

export function useVariantNames() {
  return {
    name: (id: string) => (cache.has(id) ? variantLabel(cache.get(id)) : `Variante ${id.slice(0, 8)}`),
    sku: (id: string) => cache.get(id)?.sku ?? '',
    resolve: resolveVariants,
  };
}
