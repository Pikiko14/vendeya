<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import { initials } from '~/utils/availability';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Categorías raíz. Variantes: chips (fichas), cards (tarjetas), circles (círculos), tiles (mosaicos
 * de color), bento (celdas de distintos tamaños con malla de color) y marquee (fichas en movimiento).
 *
 * Imagen opcional por categoría (section.categoryDisplay): con `showImages` (por defecto) y si la
 * categoría tiene imagen, se muestra con la forma elegida (circle / square / card = imagen arriba y
 * nombre abajo). Las que no tienen imagen conservan su estilo (iniciales/color) en la MISMA caja, así
 * un conjunto mixto se ve intencional. `showImages: false` = solo nombres (aspecto clásico).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const { to } = useStoreLinks();
/** Categorías elegidas (IA o comercio) en su orden; sin elección, todas las principales. */
const roots = computed(() => {
  const ids = props.section.categoryIds ?? [];
  if (!ids.length) return props.store.categories.filter((c) => !c.parentId);
  const byId = new Map(props.store.categories.map((c) => [c.id, c]));
  const chosen = ids.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  return chosen.length ? chosen : props.store.categories.filter((c) => !c.parentId);
});
const theme = useStoreTheme();
const variant = computed(() => sectionVariant(props.section));
const pattern = computed(() => theme.value.tokens.pattern);
const title = computed(() => props.section.title || 'Categorías');
const hideTitle = computed(() => theme.value.tokens.template === 'wholesale' && variant.value === 'chips');
/** Mosaicos: alterna los colores de marca (cada par fondo/texto ya cumple AA). */
const tones = computed(() => ['primary', 'dark', 'soft', 'accent'].filter((t) => t !== props.section.background).map((t) => `vy-bg-${t}`));
const tileTone = (i: number) => tones.value[i % tones.value.length];
const viewProducts = computed(() => textOf(props.section, 'viewProducts'));
const tileLabel = computed(() => props.section.texts?.viewProducts || 'Explorar');
const bentoCats = computed(() => roots.value.slice(0, 8));
const tileCats = computed(() => roots.value.slice(0, 8));

// Imágenes (en vista previa, categoryDisplay cambia en vivo porque la sección llega del borrador).
const display = computed(() => categoryDisplay(props.section.categoryDisplay));
const showImages = computed(() => display.value.showImages);
const shape = computed(() => display.value.shape);
/** Solo cambia el diseño si alguna categoría visible tiene imagen (si no, el aspecto de siempre). */
const withImages = computed(() => showImages.value && anyCategoryImage(variant.value === 'bento' ? bentoCats.value : variant.value === 'tiles' ? tileCats.value : roots.value));
const asCard = computed(() => withImages.value && shape.value === 'card');
const shapeClass = computed(() => categoryShapeClass(shape.value));
const avatarClass = computed(() => categoryAvatarClass(shape.value));
const tileBig = (i: number) => i === 0 && roots.value.length > 2;
</script>

<template>
  <SectionShell v-if="roots.length" :section="section" class="py-d4" :class="section.background && section.background !== 'default' && 'py-d6'">
    <div class="wrap">
      <SectionHeader :section="section" :store="store" :title="title" :sr-only-title="hideTitle" class="mb-d2" :class="variant === 'circles' && 'text-center'" />

      <!-- Fichas (avatar pequeño si hay imágenes) -->
      <nav
        v-if="variant === 'chips'"
        :aria-label="title"
        class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
        :data-cat-shape="withImages ? shape : undefined"
      >
        <NuxtLink v-for="c in roots" :key="c.id" :to="to(`/c/${c.slug}`)" class="chip" :class="withImages && '!py-1.5 !pl-1.5'">
          <CategoryThumb
            v-if="withImages"
            :category="c"
            :shape="shape"
            sizes="28px"
            class="flex h-7 w-7 shrink-0 items-center justify-center bg-primary-soft text-[10px] font-bold text-primary-text"
            :class="avatarClass"
          ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
          {{ c.name }}
        </NuxtLink>
      </nav>

      <!-- Tarjetas -->
      <nav v-else-if="variant === 'cards'" :aria-label="title" :data-cat-shape="withImages ? shape : undefined">
        <ul class="vy-cols grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          <li v-for="(c, i) in roots" :key="c.id">
            <!-- Forma tarjeta: imagen arriba y nombre abajo -->
            <NuxtLink
              v-if="asCard"
              :to="to(`/c/${c.slug}`)"
              class="vy-card group flex h-full flex-col overflow-hidden rounded-theme-lg border border-line bg-bg transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-[0_12px_28px_-16px_rgb(0_0_0/.35)]"
            >
              <CategoryThumb
                :category="c"
                shape="card"
                sizes="(min-width: 1280px) 300px, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                img-class="group-hover:scale-105"
                class="flex aspect-[4/3] w-full items-center justify-center font-heading text-3xl font-bold"
                :class="i % 2 ? 'bg-accent text-on-accent' : 'bg-primary-soft text-primary-text'"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
              <span class="flex min-w-0 flex-1 flex-col justify-center p-3 sm:p-4">
                <span class="block truncate font-heading font-semibold">{{ c.name }}</span>
                <span class="mt-0.5 flex items-center gap-1 text-xs text-muted">{{ viewProducts }} <ArrowUpRight class="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" /></span>
              </span>
            </NuxtLink>
            <NuxtLink
              v-else
              :to="to(`/c/${c.slug}`)"
              class="vy-card group flex h-full min-h-[96px] items-center gap-3 rounded-theme-lg border border-line bg-bg p-4 transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-[0_12px_28px_-16px_rgb(0_0_0/.35)]"
            >
              <CategoryThumb
                :category="c"
                :show="withImages"
                :shape="shape"
                sizes="56px"
                class="flex h-12 w-12 shrink-0 items-center justify-center bg-primary-soft font-heading text-base font-bold text-primary-text sm:h-14 sm:w-14"
                :class="withImages ? shapeClass : 'rounded-theme'"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
              <span class="min-w-0 flex-1">
                <span class="block truncate font-heading font-semibold">{{ c.name }}</span>
                <span class="mt-0.5 flex items-center gap-1 text-xs text-muted">{{ viewProducts }} <ArrowUpRight class="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" /></span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <!-- Círculos (o cuadrados / tarjetas según la forma) -->
      <nav v-else-if="variant === 'circles'" :aria-label="title" :data-cat-shape="withImages ? shape : undefined">
        <ul class="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:gap-6 sm:px-0">
          <li v-for="(c, i) in roots" :key="c.id" class="shrink-0">
            <NuxtLink
              :to="to(`/c/${c.slug}`)"
              class="group flex flex-col items-center gap-2 rounded-theme text-center"
              :class="asCard ? 'w-[132px] sm:w-[168px]' : 'w-[88px] sm:w-[104px]'"
            >
              <CategoryThumb
                :category="c"
                :show="withImages"
                :shape="shape"
                :sizes="asCard ? '168px' : '92px'"
                class="flex items-center justify-center font-heading text-xl font-bold ring-2 ring-transparent ring-offset-2 ring-offset-bg transition group-hover:ring-primary"
                :class="[
                  i % 2 ? 'bg-accent text-on-accent' : 'bg-primary-soft text-primary-text',
                  asCard ? `w-full ${shapeClass}` : withImages ? `h-[76px] w-[76px] sm:h-[92px] sm:w-[92px] ${shapeClass}` : 'h-[76px] w-[76px] rounded-full sm:h-[92px] sm:w-[92px]',
                ]"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
              <span class="line-clamp-2 text-sm font-medium leading-tight">{{ c.name }}</span>
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <!-- Bento: celdas de color con malla (cada tono con su paleta AA) -->
      <nav v-else-if="variant === 'bento'" :aria-label="title" :data-cat-shape="withImages ? shape : undefined">
        <ul class="vy-bento grid auto-rows-[9.5rem] grid-cols-2 gap-3 sm:auto-rows-[12rem] sm:gap-4 md:grid-cols-4">
          <li v-for="(c, i) in bentoCats" :key="c.id" :class="bentoSpan(i, bentoCats.length)">
            <NuxtLink :to="to(`/c/${c.slug}`)" class="vy-tile vy-card vy-tilt group flex h-full flex-col justify-between p-5 sm:p-6" :class="tileTone(i)">
              <span class="vy-zoom absolute inset-0 -z-10" aria-hidden="true"><BrandBackdrop :pattern="pattern === 'noise' ? 'noise' : 'none'" force="mesh" /></span>
              <!-- Forma tarjeta con imagen: la foto ocupa la parte de arriba y el nombre va debajo -->
              <template v-if="asCard && categoryImage(c)">
                <CategoryThumb
                  :category="c"
                  shape="card"
                  :sizes="bentoIsLarge(i, bentoCats.length) ? '(min-width: 768px) 50vw, 100vw' : '(min-width: 768px) 25vw, 50vw'"
                  img-class="group-hover:scale-105"
                  class="-mx-5 -mt-5 mb-3 min-h-0 flex-1 sm:-mx-6 sm:-mt-6"
                />
                <span class="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-bg/85 text-ink transition group-hover:bg-bg" aria-hidden="true">
                  <ArrowUpRight class="h-5 w-5 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              </template>
              <span v-else class="flex items-center justify-between">
                <CategoryThumb
                  v-if="withImages && !asCard"
                  :category="c"
                  :shape="shape"
                  :sizes="bentoIsLarge(i, bentoCats.length) ? '72px' : '48px'"
                  class="flex items-center justify-center bg-ink/10 font-heading text-sm font-bold"
                  :class="[shapeClass, bentoIsLarge(i, bentoCats.length) ? 'h-14 w-14 sm:h-[72px] sm:w-[72px]' : 'h-10 w-10 sm:h-12 sm:w-12']"
                ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
                <span v-else class="vy-eyebrow opacity-80" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
                <span class="flex h-10 w-10 items-center justify-center rounded-full bg-ink/10 transition group-hover:bg-ink/20" aria-hidden="true">
                  <ArrowUpRight class="h-5 w-5 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              </span>
              <span>
                <span class="block font-heading font-bold leading-[1.02] tracking-tight" :class="bentoIsLarge(i, bentoCats.length) ? 'text-3xl sm:text-5xl' : 'text-lg sm:text-2xl'">{{ c.name }}</span>
                <span v-if="bentoIsLarge(i, bentoCats.length)" class="mt-2 block text-sm opacity-85">{{ tileLabel }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <!-- Marquesina de fichas (avatar pequeño si hay imágenes) -->
      <nav v-else-if="variant === 'marquee'" :aria-label="title" class="-mx-4 sm:mx-0" :data-cat-shape="withImages ? shape : undefined">
        <VyMarquee :count="roots.length" gap="sm" speed="slow">
          <template #default="{ clone }">
            <li v-for="c in roots" :key="c.id">
              <NuxtLink
                :to="to(`/c/${c.slug}`)"
                :tabindex="clone ? -1 : undefined"
                class="vy-pill group inline-flex min-h-[52px] items-center gap-2 whitespace-nowrap rounded-full border border-line bg-bg px-5 font-heading text-lg font-semibold transition hover:border-primary hover:bg-primary hover:text-on-primary"
                :class="withImages && '!pl-2'"
              >
                <CategoryThumb
                  v-if="withImages"
                  :category="c"
                  :shape="shape"
                  sizes="36px"
                  class="flex h-9 w-9 shrink-0 items-center justify-center bg-primary-soft text-xs font-bold text-primary-text"
                  :class="avatarClass"
                ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
                {{ c.name }}<ArrowUpRight class="h-4 w-4 opacity-60 transition group-hover:opacity-100" aria-hidden="true" />
              </NuxtLink>
            </li>
          </template>
        </VyMarquee>
      </nav>

      <!-- Mosaicos -->
      <nav v-else :aria-label="title" :data-cat-shape="withImages ? shape : undefined">
        <ul class="vy-cols grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <li v-for="(c, i) in tileCats" :key="c.id" :class="tileBig(i) && 'col-span-2 lg:row-span-2'">
            <NuxtLink
              :to="to(`/c/${c.slug}`)"
              class="group relative isolate flex h-full flex-col justify-end overflow-hidden rounded-theme-lg p-4 sm:p-5"
              :class="[tileTone(i), asCard ? 'min-h-[188px] sm:min-h-[240px]' : 'min-h-[140px] sm:min-h-[180px]', tileBig(i) && (asCard ? 'lg:min-h-[496px]' : 'lg:min-h-[376px]')]"
            >
              <span class="absolute inset-0 -z-10 opacity-[.12] transition duration-500 group-hover:scale-110" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'diagonal' : pattern" /></span>
              <!-- Forma tarjeta con imagen: foto arriba, nombre abajo sobre el color del mosaico -->
              <CategoryThumb
                v-if="asCard && categoryImage(c)"
                :category="c"
                shape="card"
                :sizes="tileBig(i) ? '(min-width: 1024px) 50vw, 100vw' : '(min-width: 1024px) 25vw, 50vw'"
                img-class="group-hover:scale-105"
                class="-mx-4 -mt-4 mb-3 min-h-0 flex-1 sm:-mx-5 sm:-mt-5"
              />
              <!-- Círculo / cuadrado: avatar arriba (las que no tienen imagen, iniciales en la misma caja) -->
              <CategoryThumb
                v-else-if="withImages && !asCard"
                :category="c"
                :shape="shape"
                :sizes="tileBig(i) ? '112px' : '64px'"
                class="mb-auto flex items-center justify-center bg-ink/10 font-heading font-bold"
                :class="[shapeClass, tileBig(i) ? 'h-16 w-16 text-xl sm:h-20 sm:w-20 lg:h-28 lg:w-28 lg:text-3xl' : 'h-12 w-12 text-base sm:h-16 sm:w-16']"
              ><span aria-hidden="true">{{ initials(c.name) }}</span></CategoryThumb>
              <span v-else class="absolute -right-4 -top-6 -z-10 select-none font-heading text-8xl font-bold leading-none opacity-10" aria-hidden="true">{{ initials(c.name) }}</span>
              <span class="font-heading text-lg font-bold leading-tight sm:text-2xl" :class="[tileBig(i) && 'lg:text-4xl', withImages && !asCard && 'mt-3']">{{ c.name }}</span>
              <span class="mt-1 inline-flex items-center gap-1 text-sm opacity-85">{{ tileLabel }} <ArrowUpRight class="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" /></span>
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </div>
  </SectionShell>
</template>
