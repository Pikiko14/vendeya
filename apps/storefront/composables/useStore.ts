import type { ProductDetail, StoreInfo } from '~/types/api';

/** Slug resuelto por dominio propio / subdominio (lo fija el servidor; vacío en el host principal). */
export const useHostSlug = () => useState<string | null>('hostSlug', () => null);

export function useStoreSlug() {
  const route = useRoute();
  const host = useHostSlug();
  return computed(() => (typeof route.params.slug === 'string' && route.params.slug) || host.value || '');
}

/** Rutas de la tienda: /t/{slug}/... en el host principal, /... en dominio propio. */
export function useStoreLinks() {
  const host = useHostSlug();
  const slug = useStoreSlug();
  const base = computed(() => (host.value ? '' : `/t/${slug.value}`));
  const to = (path = '') => `${base.value}${path}` || '/';
  return { base, to };
}

export const useStoreInfo = () => useState<StoreInfo | null>('storeInfo', () => null);

/** URL canónica absoluta para SEO. */
export function useCanonical(path: string) {
  const config = useRuntimeConfig();
  const host = useHostSlug();
  const url = useRequestURL();
  const { to } = useStoreLinks();
  return computed(() => {
    const origin = host.value ? `https://${url.host}` : String(config.public.siteUrl).replace(/\/$/, '');
    return `${origin}${to(path)}`;
  });
}

/** Eventos del embudo (sin datos personales). Fire-and-forget. */
export function useTrack() {
  const slug = useStoreSlug();
  const { post } = useApi();
  const preview = useVyPreview();
  return (type: 'VISIT' | 'ADD_TO_CART' | 'CHECKOUT') => {
    // La vista previa del editor no cuenta en el embudo.
    if (import.meta.server || !slug.value || preview.value) return;
    post(`/public/stores/${slug.value}/events`, { type }).catch(() => undefined);
  };
}

/** Detalle de producto en el navegador con caché en memoria (agregar rápido, mayorista). */
const detailCache = new Map<string, Promise<ProductDetail>>();
export function useProductDetailLoader() {
  const slug = useStoreSlug();
  const { get } = useApi();
  return (productSlug: string) => {
    const key = `${slug.value}/${productSlug}`;
    let p = detailCache.get(key);
    if (!p) {
      p = get<ProductDetail>(`/public/stores/${slug.value}/products/${productSlug}`);
      p.catch(() => detailCache.delete(key));
      detailCache.set(key, p);
      setTimeout(() => detailCache.delete(key), 60_000);
    }
    return p;
  };
}

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; to?: string; onClick?: () => void };
}
export function useToast() {
  const toasts = useState<Toast[]>('toasts', () => []);
  const push = (text: string, action?: Toast['action'], ms = 3200) => {
    const id = Date.now() + Math.random();
    toasts.value = [...toasts.value.slice(-2), { id, text, action }];
    if (import.meta.client) setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), ms);
  };
  const dismiss = (id: number) => (toasts.value = toasts.value.filter((t) => t.id !== id));
  return { toasts, push, dismiss };
}

/** Tema calculado (tokens validados + paleta AA) de la tienda actual. */
export function useStoreTheme() {
  const info = useStoreInfo();
  return computed(() => buildThemeCached(info.value?.theme?.tokens));
}

/** JSON-LD seguro: se escapan '<', '>' y '&' para que el texto del comercio no cierre el <script>. */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\u003c').replace(/>/g, '\u003e').replace(/&/g, '\u0026').replace(/\u2028|\u2029/g, '');
}

export function useJsonLd(data: () => Record<string, unknown> | null) {
  useHead(() => {
    const d = data();
    return { script: d ? [{ key: 'ld-json', type: 'application/ld+json', innerHTML: safeJsonLd(d) }] : [] };
  });
}
