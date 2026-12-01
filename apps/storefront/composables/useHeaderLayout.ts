import { sectionVariant } from '@vendeya/shared';
import type { Ref } from 'vue';
import type { StoreInfo } from '~/types/api';

/**
 * Configuración del navbar compartida por la cabecera y el layout de la tienda: así ambos calculan
 * igual (también en SSR) si la cabecera se superpone a la portada y cuánto mide, y el layout puede
 * reservar ese alto (--vy-hh) para que la portada nunca quede tapada.
 */
export function useHeaderLayout(store: Ref<StoreInfo | null | undefined>, hideCart: Ref<boolean | undefined> = ref(false)) {
  const theme = useStoreTheme();
  const route = useRoute();
  const { to } = useStoreLinks();
  const cfg = computed(() => resolveHeader(theme.value.tokens));
  const isHome = computed(() => route.path.replace(/\/$/, '') === to('').replace(/\/$/, ''));
  const navRow = computed(() => navOnOwnRow(cfg.value.layout));
  const navCategories = computed(() =>
    (store.value?.categories ?? []).filter((c) => !c.parentId).slice(0, navRow.value ? 8 : cfg.value.layout === 'split' ? 5 : 6),
  );
  const hasNav = computed(() => cfg.value.navStyle !== 'none' && navCategories.value.length > 0 && !hideCart.value);
  const overlay = computed(() =>
    headerOverlay(cfg.value.skin, isHome.value, store.value?.sections, (s) => sectionVariant(s as Parameters<typeof sectionVariant>[0])),
  );
  const inset = computed(() => headerOverlayInset(cfg.value, hasNav.value));
  return { cfg, isHome, navRow, navCategories, hasNav, overlay, inset };
}
