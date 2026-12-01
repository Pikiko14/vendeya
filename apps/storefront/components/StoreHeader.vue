<script setup lang="ts">
import { initials } from '~/utils/availability';
import { ArrowDown, Menu, Search, ShoppingBag } from 'lucide-vue-next';
import type { StoreInfo } from '~/types/api';

/**
 * Navbar de la tienda = "piel" (tokens.headerStyle) + opciones finas (tokens.header, ver
 * utils/header.ts → resolveHeader). Pieles:
 *  - classic · centered · bold (barra del color principal) · minimal · split
 *  - floating: píldora de vidrio separada del borde que se compacta al bajar.
 *  - transparent: en el inicio, si la primera sección es una portada, se superpone a ella con la
 *    paleta AA de esa portada y se vuelve sólida al hacer scroll; en el resto, clásica.
 *    La portada decide con hero.headerMode: 'below' (sólida arriba), 'over' (encima con cualquier
 *    piel) o 'auto' (solo la piel transparente y nunca sobre una portada "solo imagen").
 * Opciones: distribución (inline, centered, stacked, split, search), fondo (paletas AA .vy-bg-* o
 * vidrio), alto, logo, nombre, menú de categorías (plain, pill, underline, none; en móvil va en un
 * panel lateral accesible), búsqueda (ícono, barra o ninguna), botón destacado (WhatsApp o
 * productos), fija al hacer scroll y divisor. Sin saltos de diseño: el alto no cambia al bajar.
 */
const props = defineProps<{ store: StoreInfo; hideCart?: boolean }>();
const { to } = useStoreLinks();
const cart = useCart();
const theme = useStoreTheme();
const route = useRoute();
const tokens = computed(() => theme.value.tokens);
// Configuración, menú y superposición compartidos con el layout (que reserva el alto de la cabecera).
const { cfg, isHome, navRow, navCategories, hasNav, overlay } = useHeaderLayout(
  toRef(props, 'store'),
  toRef(props, 'hideCart'),
);
const style = computed(() => cfg.value.skin);
const layout = computed(() => cfg.value.layout);
const openState = computed(() => (tokens.value.template === 'menu' ? storeOpenState(props.store.locations) : null));
const scrolled = useScrolled(style.value === 'transparent' ? 24 : 12);
/** Superpuesta y arriba del todo: transparente con los colores de la portada. */
const clear = computed(() => overlay.value.overlay && !scrolled.value);
const float = computed(() => style.value === 'floating');
const isCurrent = (slug: string) => route.path.endsWith(`/c/${slug}`);
const preview = useVyPreview();
const pf = (name: string) => (preview.value ? name : undefined);
const gt = useGlobalText();
const searchLabel = computed(() => gt('searchPlaceholder').replace(/…$/, ''));
const menuOpen = ref(false);
watch(() => route.fullPath, () => (menuOpen.value = false));

/** Botón destacado: WhatsApp (oculto sin número) o ir a los productos. */
const waHref = computed(() => waLink(props.store.whatsappPhone, `Hola ${props.store.name}, vi su catálogo y quiero hacer un pedido.`));
const cta = computed(() => {
  if (props.hideCart) return null;
  if (cfg.value.cta === 'whatsapp') return waHref.value ? { kind: 'whatsapp' as const, href: waHref.value } : null;
  if (cfg.value.cta === 'products') return { kind: 'products' as const, href: isHome.value ? '#productos' : `${to('')}#productos` };
  return null;
});

const headerClass = computed(() => {
  const c = cfg.value;
  if (float.value) return 'vy-header-float';
  const divider = c.divider ? 'border-b border-line/70' : '';
  if (overlay.value.overlay) {
    // El alto que se superpone (--vy-hh) lo reserva el layout (estimado en SSR y medido en el cliente).
    const base = 'vy-header-overlap';
    if (!clear.value) return `${base} ${divider} ${c.surface === 'skin' ? headerSurfaceClass({ skin: 'classic', surface: 'skin' }) : headerSurfaceClass(c)}`;
    if (overlay.value.photo) return `${base} border-b vy-header-clear vy-bg-dark`;
    const palette = overlay.value.customId ? sectionColorClass(overlay.value.customId) : sectionBgClass(overlay.value.bg);
    return `${base} border-b vy-header-clear ${palette}`;
  }
  return `${headerSurfaceClass(c)} ${divider}`;
});
const rowHeight = computed(() => headerRowHeight(cfg.value, overlay.value.overlay));
const logoClass = computed(() => LOGO_CLASS[cfg.value.logoSize]);
const nameClass = computed(() => {
  const base = NAME_CLASS[cfg.value.logoSize];
  if (style.value === 'bold') return `${base} font-extrabold`;
  if (style.value === 'minimal') return `${base} tracking-wide`;
  if (layout.value === 'centered') return `${base} tracking-tight`;
  return base;
});
/** Menú: en su fila desde md; en línea desde lg (antes, botón de menú). */
const menuBtnClass = computed(() => (navRow.value ? 'md:hidden' : 'lg:hidden'));
const linkClass = (slug: string) => navLinkClass(cfg.value.navStyle, cfg.value.navUppercase, isCurrent(slug));
const barInRow = computed(() => cfg.value.search === 'bar' && layout.value !== 'centered');
/** Menú con avatares solo si alguna categoría del menú tiene imagen (las demás, iniciales en la misma caja). */
const navImages = computed(() => anyCategoryImage(navCategories.value));
</script>

<template>
  <header
    class="z-30"
    :class="[cfg.sticky ? 'sticky top-0' : 'relative', headerClass]"
    :data-header="style"
    :data-layout="layout"
    :data-scrolled="scrolled || undefined"
    :data-photo="(clear && overlay.photo) || undefined"
    :data-vy-section="preview ? '@header' : undefined"
    :data-vy-label="preview ? 'Cabecera' : undefined"
  >
    <div :class="float && ['vy-float-pill', floatPillClass(cfg.surface), ((hasNav && navRow) || (layout === 'search' && cfg.search === 'bar')) && '!rounded-[1.75rem]']">
      <div class="wrap relative flex items-center gap-2" :class="[rowHeight, float && '!px-3 sm:!px-5']">
        <!-- Menú en móvil -->
        <button
          v-if="hasNav"
          type="button"
          class="icon-btn -ml-2 shrink-0 text-current"
          :class="menuBtnClass"
          aria-label="Abrir menú"
          aria-haspopup="dialog"
          :aria-expanded="menuOpen"
          :data-vy-field="pf('nav')"
          @click="menuOpen = true"
        >
          <Menu class="h-5 w-5" aria-hidden="true" />
        </button>

        <!-- Centrada: búsqueda a la izquierda para equilibrar -->
        <template v-if="layout === 'centered' && cfg.search !== 'none'">
          <form v-if="cfg.search === 'bar'" :action="to('/buscar')" method="get" role="search" class="hidden md:block" :data-vy-field="pf('search')">
            <label class="vy-search w-48 lg:w-60">
              <Search class="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
              <span class="sr-only">{{ searchLabel }}</span>
              <input name="q" type="search" maxlength="80" :placeholder="gt('searchPlaceholder')" :data-vy-field="pf('copy.searchPlaceholder')" />
            </label>
          </form>
          <NuxtLink
            :to="to('/buscar')"
            class="icon-btn text-current"
            :class="[!hasNav && '-ml-2', cfg.search === 'bar' && 'md:hidden']"
            :aria-label="searchLabel"
            :title="searchLabel"
            :data-vy-field="pf('search')"
          >
            <Search class="h-5 w-5" aria-hidden="true" />
          </NuxtLink>
        </template>

        <NuxtLink
          :to="to('')"
          class="flex min-w-0 items-center gap-2.5 rounded-theme-sm"
          :class="layout === 'centered' && 'absolute left-1/2 max-w-[52%] -translate-x-1/2 justify-center'"
          :aria-label="`${store.name}, inicio`"
          :data-vy-field="pf('logo')"
        >
          <img v-if="store.logoUrl" :src="store.logoUrl" :alt="`Logo de ${store.name}`" width="44" height="44" class="shrink-0 rounded-full object-cover" :class="logoClass" />
          <span v-else class="flex shrink-0 items-center justify-center rounded-full bg-primary font-heading text-sm font-bold text-on-primary" :class="logoClass" aria-hidden="true">{{ initials(store.name) }}</span>
          <span class="truncate font-heading font-bold" :class="[nameClass, !cfg.showName && 'sr-only']">{{ store.name }}</span>
        </NuxtLink>

        <span v-if="openState && layout !== 'centered'" class="ml-1 hidden shrink-0 items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-muted xl:inline-flex">
          <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
          {{ openState.text }}
        </span>

        <!-- Menú en línea (escritorio) -->
        <nav
          v-if="hasNav && !navRow"
          class="hidden min-w-0 items-center gap-1 lg:flex"
          :class="layout === 'split' ? 'mx-auto' : 'ml-4'"
          aria-label="Categorías"
          :data-vy-field="pf('nav')"
        >
          <NuxtLink v-for="c in navCategories" :key="c.id" :to="to(`/c/${c.slug}`)" class="whitespace-nowrap" :class="linkClass(c.slug)" :aria-current="isCurrent(c.slug) ? 'page' : undefined">
            <CategoryThumb
              v-if="navImages"
              :category="c"
              sizes="24px"
              class="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[9px] font-bold text-primary-text"
            ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>{{ c.name }}
          </NuxtLink>
        </nav>

        <!-- Barra de búsqueda en la fila (escritorio) -->
        <form
          v-if="barInRow"
          :action="to('/buscar')"
          method="get"
          role="search"
          class="hidden min-w-0 md:block"
          :class="layout === 'search' ? 'mx-auto w-full max-w-xl flex-1 px-4' : layout === 'stacked' ? 'mx-6 max-w-xl flex-1' : layout === 'split' ? 'w-56' : 'ml-auto w-56 lg:w-64'"
          :data-vy-field="pf('search')"
        >
          <label class="vy-search w-full" :class="layout === 'search' && 'vy-search-lg'">
            <Search class="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
            <span class="sr-only">{{ searchLabel }}</span>
            <input name="q" type="search" maxlength="80" :placeholder="gt('searchPlaceholder')" :data-vy-field="pf('copy.searchPlaceholder')" />
          </label>
        </form>

        <!-- Acciones -->
        <div class="flex shrink-0 items-center gap-1" :class="(layout === 'split' && hasNav) || (barInRow && layout !== 'inline') ? 'ml-auto md:ml-0' : barInRow ? 'ml-auto md:ml-2' : 'ml-auto'">
          <NuxtLink
            v-if="layout !== 'centered' && cfg.search !== 'none' && !(layout === 'search' && cfg.search === 'bar')"
            :to="to('/buscar')"
            class="icon-btn text-current"
            :class="cfg.search === 'bar' && 'md:hidden'"
            :aria-label="searchLabel"
            :title="searchLabel"
            :data-vy-field="pf('search')"
          >
            <Search class="h-5 w-5" aria-hidden="true" />
          </NuxtLink>
          <a
            v-if="cta"
            :href="cta.href"
            class="btn shrink-0 !min-h-[40px] !px-2.5 sm:!px-4"
            :class="cta.kind === 'whatsapp' ? 'btn-whatsapp' : 'btn-primary'"
            :target="cta.kind === 'whatsapp' ? '_blank' : undefined"
            :rel="cta.kind === 'whatsapp' ? 'noopener noreferrer' : undefined"
            :data-vy-field="pf('cta')"
          >
            <WhatsAppIcon v-if="cta.kind === 'whatsapp'" class="h-5 w-5" />
            <ArrowDown v-else class="h-4 w-4" aria-hidden="true" />
            <span class="sr-only sm:not-sr-only">{{ cfg.ctaLabel }}</span>
            <span v-if="cta.kind === 'whatsapp'" class="sr-only"> (abre WhatsApp)</span>
          </a>
          <button
            v-if="!hideCart"
            type="button"
            class="icon-btn relative text-current"
            :class="layout === 'centered' && !cta && '-mr-2'"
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

      <!-- Buscador protagonista en móvil: fila completa debajo -->
      <form v-if="layout === 'search' && cfg.search === 'bar'" :action="to('/buscar')" method="get" role="search" class="wrap pb-3 md:hidden" :data-vy-field="pf('search')">
        <label class="vy-search w-full">
          <Search class="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          <span class="sr-only">{{ searchLabel }}</span>
          <input name="q" type="search" maxlength="80" :placeholder="gt('searchPlaceholder')" />
        </label>
      </form>

      <!-- Menú en su propia fila (centrada, dos filas, buscador) -->
      <nav v-if="hasNav && navRow" class="hidden border-t border-line/60 md:block" aria-label="Categorías" :data-vy-field="pf('nav')">
        <ul class="wrap no-scrollbar flex h-11 items-center gap-1 overflow-x-auto" :class="layout === 'centered' && 'justify-center gap-4'">
          <li v-for="c in navCategories" :key="c.id">
            <NuxtLink :to="to(`/c/${c.slug}`)" class="whitespace-nowrap" :class="linkClass(c.slug)" :aria-current="isCurrent(c.slug) ? 'page' : undefined">
              <CategoryThumb
                v-if="navImages"
                :category="c"
                sizes="24px"
                class="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[9px] font-bold text-primary-text"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>{{ c.name }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </div>

    <OverlayPanel v-if="hasNav" :open="menuOpen" side="right" title="Menú" @close="menuOpen = false">
      <nav aria-label="Categorías" class="p-3">
        <ul class="space-y-1">
          <li v-for="c in navCategories" :key="c.id">
            <NuxtLink
              :to="to(`/c/${c.slug}`)"
              class="flex min-h-[48px] items-center rounded-theme font-heading text-lg font-semibold transition hover:bg-surface"
              :class="[isCurrent(c.slug) && 'bg-primary-soft text-primary-text', navImages ? 'px-2 py-1' : 'px-3']"
              :aria-current="isCurrent(c.slug) ? 'page' : undefined"
              @click="menuOpen = false"
            >
              <CategoryThumb
                v-if="navImages"
                :category="c"
                sizes="40px"
                class="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-text"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>{{ c.name }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
      <template #footer>
        <div class="flex flex-col gap-2">
          <NuxtLink v-if="cfg.search !== 'none'" :to="to('/buscar')" class="btn btn-outline w-full" @click="menuOpen = false"><Search class="h-4 w-4" aria-hidden="true" />{{ searchLabel }}</NuxtLink>
          <a v-if="cta" :href="cta.href" class="btn w-full" :class="cta.kind === 'whatsapp' ? 'btn-whatsapp' : 'btn-primary'" :target="cta.kind === 'whatsapp' ? '_blank' : undefined" :rel="cta.kind === 'whatsapp' ? 'noopener noreferrer' : undefined" @click="menuOpen = false">
            <WhatsAppIcon v-if="cta.kind === 'whatsapp'" class="h-5 w-5" />{{ cfg.ctaLabel }}
          </a>
        </div>
      </template>
    </OverlayPanel>
  </header>
</template>
