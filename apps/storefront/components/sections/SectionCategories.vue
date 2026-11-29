<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import { initials } from '~/utils/availability';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Categorías raíz. Variantes: chips (fichas), cards (tarjetas), circles (círculos), tiles (mosaicos
 * de color), bento (celdas de distintos tamaños con malla de color) y marquee (fichas en movimiento).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const { to } = useStoreLinks();
const roots = computed(() => props.store.categories.filter((c) => !c.parentId));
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
</script>

<template>
  <SectionShell v-if="roots.length" :section="section" class="py-d4" :class="section.background && section.background !== 'default' && 'py-d6'">
    <div class="wrap">
      <SectionHeader :section="section" :store="store" :title="title" :sr-only-title="hideTitle" class="mb-d2" :class="variant === 'circles' && 'text-center'" />

      <!-- Fichas -->
      <nav v-if="variant === 'chips'" :aria-label="title" class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <NuxtLink v-for="c in roots" :key="c.id" :to="to(`/c/${c.slug}`)" class="chip">{{ c.name }}</NuxtLink>
      </nav>

      <!-- Tarjetas -->
      <nav v-else-if="variant === 'cards'" :aria-label="title">
        <ul class="vy-cols grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          <li v-for="c in roots" :key="c.id">
            <NuxtLink
              :to="to(`/c/${c.slug}`)"
              class="vy-card group flex h-full min-h-[96px] items-center gap-3 rounded-theme-lg border border-line bg-bg p-4 transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-[0_12px_28px_-16px_rgb(0_0_0/.35)]"
            >
              <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-theme bg-primary-soft font-heading text-base font-bold text-primary-text" aria-hidden="true">{{ initials(c.name) }}</span>
              <span class="min-w-0 flex-1">
                <span class="block truncate font-heading font-semibold">{{ c.name }}</span>
                <span class="mt-0.5 flex items-center gap-1 text-xs text-muted">{{ viewProducts }} <ArrowUpRight class="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" /></span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <!-- Círculos -->
      <nav v-else-if="variant === 'circles'" :aria-label="title">
        <ul class="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:gap-6 sm:px-0">
          <li v-for="(c, i) in roots" :key="c.id" class="shrink-0">
            <NuxtLink :to="to(`/c/${c.slug}`)" class="group flex w-[88px] flex-col items-center gap-2 rounded-theme text-center sm:w-[104px]">
              <span
                class="relative flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-full font-heading text-xl font-bold ring-2 ring-transparent ring-offset-2 ring-offset-bg transition group-hover:ring-primary sm:h-[92px] sm:w-[92px]"
                :class="i % 2 ? 'bg-accent text-on-accent' : 'bg-primary-soft text-primary-text'"
                aria-hidden="true"
              >{{ initials(c.name) }}</span>
              <span class="line-clamp-2 text-sm font-medium leading-tight">{{ c.name }}</span>
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <!-- Bento: celdas de color con malla (cada tono con su paleta AA) -->
      <nav v-else-if="variant === 'bento'" :aria-label="title">
        <ul class="vy-bento grid auto-rows-[9.5rem] grid-cols-2 gap-3 sm:auto-rows-[12rem] sm:gap-4 md:grid-cols-4">
          <li v-for="(c, i) in bentoCats" :key="c.id" :class="bentoSpan(i, bentoCats.length)">
            <NuxtLink :to="to(`/c/${c.slug}`)" class="vy-tile vy-card vy-tilt group flex h-full flex-col justify-between p-5 sm:p-6" :class="tileTone(i)">
              <span class="vy-zoom absolute inset-0 -z-10" aria-hidden="true"><BrandBackdrop :pattern="pattern === 'noise' ? 'noise' : 'none'" force="mesh" /></span>
              <span class="flex items-center justify-between">
                <span class="vy-eyebrow opacity-80" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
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

      <!-- Marquesina de fichas -->
      <nav v-else-if="variant === 'marquee'" :aria-label="title" class="-mx-4 sm:mx-0">
        <VyMarquee :count="roots.length" gap="sm" speed="slow">
          <template #default="{ clone }">
            <li v-for="c in roots" :key="c.id">
              <NuxtLink
                :to="to(`/c/${c.slug}`)"
                :tabindex="clone ? -1 : undefined"
                class="vy-pill group inline-flex min-h-[52px] items-center gap-2 whitespace-nowrap rounded-full border border-line bg-bg px-5 font-heading text-lg font-semibold transition hover:border-primary hover:bg-primary hover:text-on-primary"
              >
                {{ c.name }}<ArrowUpRight class="h-4 w-4 opacity-60 transition group-hover:opacity-100" aria-hidden="true" />
              </NuxtLink>
            </li>
          </template>
        </VyMarquee>
      </nav>

      <!-- Mosaicos -->
      <nav v-else :aria-label="title">
        <ul class="vy-cols grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <li v-for="(c, i) in roots.slice(0, 8)" :key="c.id" :class="i === 0 && roots.length > 2 && 'col-span-2 lg:row-span-2'">
            <NuxtLink
              :to="to(`/c/${c.slug}`)"
              class="group relative isolate flex h-full min-h-[140px] flex-col justify-end overflow-hidden rounded-theme-lg p-4 sm:min-h-[180px] sm:p-5"
              :class="[tileTone(i), i === 0 && roots.length > 2 && 'lg:min-h-[376px]']"
            >
              <span class="absolute inset-0 -z-10 opacity-[.12] transition duration-500 group-hover:scale-110" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'diagonal' : pattern" /></span>
              <span class="absolute -right-4 -top-6 -z-10 select-none font-heading text-8xl font-bold leading-none opacity-10" aria-hidden="true">{{ initials(c.name) }}</span>
              <span class="font-heading text-lg font-bold leading-tight sm:text-2xl" :class="i === 0 && roots.length > 2 && 'lg:text-4xl'">{{ c.name }}</span>
              <span class="mt-1 inline-flex items-center gap-1 text-sm opacity-85">{{ tileLabel }} <ArrowUpRight class="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" /></span>
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </div>
  </SectionShell>
</template>
