<script setup lang="ts">
import { initials } from '~/utils/availability';
import { Search, ShoppingBag } from 'lucide-vue-next';
import type { StoreInfo } from '~/types/api';

/**
 * Cabecera de la tienda según el token headerStyle:
 *  - classic: logo a la izquierda, acciones a la derecha.
 *  - centered: logo centrado (búsqueda a la izquierda) y menú de categorías debajo en escritorio.
 *  - bold: barra del color principal (paleta AA de la sección 'primary').
 *  - minimal: delgada y casi transparente, sin borde.
 *  - split: logo a la izquierda, categorías en el centro (escritorio) y acciones a la derecha.
 */
const props = defineProps<{ store: StoreInfo; hideCart?: boolean }>();
const { to } = useStoreLinks();
const cart = useCart();
const theme = useStoreTheme();
const route = useRoute();
const tokens = computed(() => theme.value.tokens);
// Compatibilidad: tiendas anteriores a los estilos de cabecera (sin preset) con plantilla boutique seguían centradas.
const style = computed(() =>
  tokens.value.headerStyle === 'classic' && !tokens.value.preset && tokens.value.template === 'boutique' ? 'centered' : tokens.value.headerStyle,
);
const openState = computed(() => (tokens.value.template === 'menu' ? storeOpenState(props.store.locations) : null));
const navCategories = computed(() => props.store.categories.filter((c) => !c.parentId).slice(0, style.value === 'split' ? 5 : 7));
const showNav = computed(() => (style.value === 'split' || style.value === 'centered') && navCategories.value.length > 0 && !props.hideCart);
const isCurrent = (slug: string) => route.path.endsWith(`/c/${slug}`);
const preview = useVyPreview();
const gt = useGlobalText();
const searchLabel = computed(() => gt('searchPlaceholder').replace(/…$/, ''));

const headerClass = computed(() => {
  switch (style.value) {
    case 'bold':
      return 'vy-bg-primary shadow-[0_1px_0_rgb(0_0_0/.08)]';
    case 'minimal':
      return 'bg-bg/70 backdrop-blur-md supports-[backdrop-filter]:bg-bg/60';
    default:
      return 'border-b border-line/70 bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/75';
  }
});
const rowHeight = computed(() => (style.value === 'minimal' ? 'h-[52px]' : style.value === 'bold' ? 'h-16' : style.value === 'centered' ? 'h-16' : 'h-[60px]'));
const logoSize = computed(() => (style.value === 'minimal' ? 'h-8 w-8' : style.value === 'centered' ? 'h-10 w-10' : 'h-9 w-9'));
const nameClass = computed(() => {
  switch (style.value) {
    case 'centered':
      return 'text-lg sm:text-2xl tracking-tight';
    case 'bold':
      return 'text-lg sm:text-xl font-extrabold';
    case 'minimal':
      return 'text-base font-semibold tracking-wide';
    default:
      return 'text-lg';
  }
});
</script>

<template>
  <header class="sticky top-0 z-30" :class="headerClass" :data-header="style" :data-vy-section="preview ? '@header' : undefined" :data-vy-label="preview ? 'Cabecera' : undefined">
    <div class="wrap flex items-center gap-2" :class="[rowHeight, style === 'centered' && 'relative justify-between']">
      <!-- Centrada: búsqueda a la izquierda para equilibrar -->
      <NuxtLink v-if="style === 'centered'" :to="to('/buscar')" class="icon-btn -ml-2 text-current" :aria-label="searchLabel" :title="searchLabel" :data-vy-field="preview ? 'copy.searchPlaceholder' : undefined">
        <Search class="h-5 w-5" aria-hidden="true" />
      </NuxtLink>

      <NuxtLink
        :to="to('')"
        class="flex min-w-0 items-center gap-2.5 rounded-theme-sm"
        :class="style === 'centered' && 'absolute left-1/2 max-w-[60%] -translate-x-1/2 justify-center'"
        :aria-label="`${store.name}, inicio`"
      >
        <img v-if="store.logoUrl" :src="store.logoUrl" :alt="`Logo de ${store.name}`" width="40" height="40" class="shrink-0 rounded-full object-cover" :class="logoSize" />
        <span
          v-else
          class="flex shrink-0 items-center justify-center rounded-full font-heading text-sm font-bold"
          :class="[logoSize, style === 'bold' ? 'bg-on-primary text-primary-text' : 'bg-primary text-on-primary']"
          aria-hidden="true"
        >{{ initials(store.name) }}</span>
        <span class="truncate font-heading font-bold" :class="nameClass">{{ store.name }}</span>
      </NuxtLink>

      <span v-if="openState && style !== 'centered'" class="ml-1 hidden items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-muted md:inline-flex">
        <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
        {{ openState.text }}
      </span>

      <!-- Dividida: categorías en el centro (escritorio) -->
      <nav v-if="showNav && style === 'split'" class="mx-auto hidden items-center gap-1 lg:flex" aria-label="Categorías">
        <NuxtLink
          v-for="c in navCategories"
          :key="c.id"
          :to="to(`/c/${c.slug}`)"
          class="rounded-theme-sm px-3 py-2 text-sm font-medium text-muted transition hover:text-ink"
          :aria-current="isCurrent(c.slug) ? 'page' : undefined"
          :class="isCurrent(c.slug) && '!text-ink underline decoration-2 underline-offset-8'"
        >{{ c.name }}</NuxtLink>
      </nav>

      <div class="flex items-center gap-1" :class="style === 'split' && showNav ? 'ml-auto lg:ml-0' : 'ml-auto'">
        <NuxtLink v-if="style !== 'centered'" :to="to('/buscar')" class="icon-btn text-current" :aria-label="searchLabel" :title="searchLabel" :data-vy-field="preview ? 'copy.searchPlaceholder' : undefined">
          <Search class="h-5 w-5" aria-hidden="true" />
        </NuxtLink>
        <button
          v-if="!hideCart"
          type="button"
          class="icon-btn relative text-current"
          :class="style === 'centered' && '-mr-2'"
          :aria-label="`Abrir carrito, ${cart.count.value} ${cart.count.value === 1 ? 'producto' : 'productos'}`"
          aria-haspopup="dialog"
          :aria-expanded="cart.open.value"
          @click="cart.open.value = true"
        >
          <ShoppingBag :key="`bag-${cart.bump.value}`" class="h-5 w-5" :class="cart.bump.value > 0 && 'animate-pop'" aria-hidden="true" />
          <span
            v-if="cart.count.value > 0"
            :key="cart.bump.value"
            class="absolute right-0.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold tabular-nums text-on-accent animate-bump"
            aria-hidden="true"
          >{{ cart.count.value > 99 ? '99+' : cart.count.value }}</span>
        </button>
      </div>
    </div>

    <!-- Centrada: menú de categorías debajo (escritorio) -->
    <nav v-if="showNav && style === 'centered'" class="hidden border-t border-line/60 md:block" aria-label="Categorías">
      <ul class="wrap flex h-11 items-center justify-center gap-6 overflow-x-auto no-scrollbar">
        <li v-for="c in navCategories" :key="c.id">
          <NuxtLink
            :to="to(`/c/${c.slug}`)"
            class="vy-eyebrow whitespace-nowrap py-2 !tracking-[.16em] text-muted transition hover:text-ink"
            :aria-current="isCurrent(c.slug) ? 'page' : undefined"
            :class="isCurrent(c.slug) && '!text-ink'"
          >{{ c.name }}</NuxtLink>
        </li>
      </ul>
    </nav>
  </header>
</template>
