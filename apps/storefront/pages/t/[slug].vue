<script setup lang="ts">
import type { StoreInfo } from '~/types/api';

/**
 * Layout de la tienda: carga la info pública, aplica el tema (variables CSS + fuentes de la lista
 * blanca), cabecera, carrito, botones flotantes (chat / WhatsApp) y pie de página.
 */
const slug = useStoreSlug();
const { get } = useApi();
const info = useStoreInfo();
const route = useRoute();

const { data: store, error } = await useAsyncData(
  () => `store:${slug.value}`,
  () => get<StoreInfo>(`/public/stores/${slug.value}`),
);
if (error.value || !store.value) {
  const status = (error.value as { statusCode?: number } | null)?.statusCode;
  throw createError({ statusCode: status && status >= 500 ? 503 : 404, statusMessage: status && status >= 500 ? 'Catálogo no disponible' : 'Tienda no encontrada', fatal: true });
}
info.value = store.value;
watch(store, (s) => s && (info.value = s));

const theme = useStoreTheme();
const isCheckout = computed(() => /\/checkout$/.test(route.path));
// La barra de anuncio va sobre la cabecera en todo el catálogo (no en checkout ni en el estado del pedido).
const announcement = computed(() =>
  isCheckout.value || /\/pedido(\/|$)/.test(route.path) ? null : (store.value?.sections ?? []).find((s) => s.type === 'announcement' && s.enabled !== false && s.title),
);

useHead(() => ({
  htmlAttrs: {
    lang: 'es-CO',
    'data-mode': theme.value.mode === 'dark' ? 'dark' : undefined,
    ...themeAttrs(theme.value.tokens),
  },
  style: [{ key: 'vy-theme', textContent: theme.value.css }],
  link: theme.value.fontsHref ? [{ key: 'vy-fonts', rel: 'stylesheet', href: theme.value.fontsHref }] : [],
  meta: [{ key: 'theme-color', name: 'theme-color', content: theme.value.mode === 'dark' ? theme.value.dark.background : theme.value.light.primary }],
  titleTemplate: (t?: string) => (t && t !== store.value?.name ? `${t} · ${store.value?.name}` : (store.value?.name ?? 'VendeYa')),
}));

useCartPersistence();
const cart = useCart();
const track = useTrack();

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
  <div v-if="store" class="flex min-h-dvh flex-col">
    <a href="#main" class="sr-only z-50 rounded-theme bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Saltar al contenido</a>
    <SectionAnnouncement v-if="announcement" :section="announcement" />
    <StoreHeader :store="store" :hide-cart="isCheckout" />
    <main id="main" class="flex-1">
      <NuxtPage />
    </main>
    <StoreFooter :store="store" />
    <CartDrawer />
    <div class="fixed bottom-5 right-4 z-40 flex flex-col items-end gap-3 pb-[env(safe-area-inset-bottom)] sm:right-6">
      <ChatWidget v-if="store.features.webChat" :store-name="store.name" :bot-name="store.botName" />
      <WhatsAppFab v-if="theme.tokens.showWhatsappButton && store.whatsappPhone" :phone="store.whatsappPhone" :store-name="store.name" />
    </div>
    <ToastHost />
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ cart.announcement.value }}</p>
  </div>
</template>
