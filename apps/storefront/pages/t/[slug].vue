<script setup lang="ts">
import type { StoreInfo } from '~/types/api';

/**
 * Layout de la tienda: carga la info pública, aplica el tema (variables CSS + fuentes de la lista
 * blanca + estilos por sección), cabecera, carrito, botones flotantes (chat / WhatsApp) y pie.
 * En vista previa del editor (`?vy_preview=1`, plugins/preview.client.ts) el borrador recibido por
 * postMessage reemplaza tokens, secciones y textos SOLO en memoria.
 */
const slug = useStoreSlug();
const { get } = useApi();
const info = useStoreInfo();
const route = useRoute();
const preview = useVyPreview();
const previewState = usePreviewState();

const { data: store, error } = await useAsyncData(
  () => `store:${slug.value}`,
  () => get<StoreInfo>(`/public/stores/${slug.value}`),
);
if (error.value || !store.value) {
  const status = (error.value as { statusCode?: number } | null)?.statusCode;
  throw createError({ statusCode: status && status >= 500 ? 503 : 404, statusMessage: status && status >= 500 ? 'Catálogo no disponible' : 'Tienda no encontrada', fatal: true });
}

/** Info efectiva: la publicada o, en vista previa, la publicada + el borrador del editor. */
const effective = computed<StoreInfo | null>(() => {
  const s = store.value;
  if (!s) return null;
  const d = preview.value ? previewState.value.design : null;
  return d ? applyPreviewDesign(s, d, previewState.value.media) : s;
});
info.value = effective.value;
watch(effective, (s) => s && (info.value = s));

const theme = useStoreTheme();
const isCheckout = computed(() => /\/checkout$/.test(route.path));
// La barra de anuncio va sobre la cabecera en todo el catálogo (no en checkout ni en el estado del pedido).
const announcement = computed(() =>
  isCheckout.value || /\/pedido(\/|$)/.test(route.path) ? null : (effective.value?.sections ?? []).find((s) => s.type === 'announcement' && s.enabled !== false && s.title),
);
/** CSS de los estilos propios de cada sección (valores validados; ver utils/section-style.ts). */
const sectionCss = computed(() => {
  const main = theme.value.tokens.mode === 'dark' ? theme.value.dark : theme.value.light;
  return sectionsCss(effective.value?.sections, main);
});

useHead(() => ({
  htmlAttrs: {
    lang: 'es-CO',
    'data-mode': theme.value.mode === 'dark' ? 'dark' : undefined,
    'data-vy-preview': preview.value ? '' : undefined,
    ...themeAttrs(theme.value.tokens),
  },
  style: [
    { key: 'vy-theme', textContent: theme.value.css },
    ...(sectionCss.value ? [{ key: 'vy-sections', textContent: sectionCss.value }] : []),
  ],
  link: theme.value.fontsHref ? [{ key: 'vy-fonts', rel: 'stylesheet', href: theme.value.fontsHref }] : [],
  meta: [
    { key: 'theme-color', name: 'theme-color', content: theme.value.mode === 'dark' ? theme.value.dark.background : theme.value.light.primary },
    ...(preview.value ? [{ key: 'robots', name: 'robots', content: 'noindex, nofollow' }] : []),
  ],
  titleTemplate: (t?: string) => (t && t !== effective.value?.name ? `${t} · ${effective.value?.name}` : (effective.value?.name ?? 'VendeYa')),
}));

useCartPersistence();
const cart = useCart();
const track = useTrack();
const gt = useGlobalText();

onMounted(() => {
  try {
    const k = `vendeya:visit:${slug.value}`;
    if (!sessionStorage.getItem(k)) {
      sessionStorage.setItem(k, '1');
      track('VISIT');
    }
  } catch {
    track('VISIT');
  }
});
</script>

<template>
  <div v-if="effective" class="flex min-h-dvh flex-col">
    <a href="#main" class="sr-only z-50 rounded-theme bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Saltar al contenido</a>
    <SectionAnnouncement v-if="announcement" :section="announcement" :store="effective" />
    <StoreHeader :store="effective" :hide-cart="isCheckout" />
    <main id="main" class="flex-1">
      <NuxtPage />
    </main>
    <StoreFooter :store="effective" />
    <CartDrawer />
    <div class="fixed bottom-5 right-4 z-40 flex flex-col items-end gap-3 pb-[env(safe-area-inset-bottom)] sm:right-6">
      <ChatWidget v-if="effective.features.webChat" :store-name="effective.name" :bot-name="effective.botName" />
      <WhatsAppFab v-if="theme.tokens.showWhatsappButton && effective.whatsappPhone" :phone="effective.whatsappPhone" :store-name="effective.name" :label="gt('whatsappFab')" />
    </div>
    <ToastHost />
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ cart.announcement.value }}</p>
  </div>
</template>
