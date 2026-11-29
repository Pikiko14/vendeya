<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection, StoreSectionItem } from '~/types/api';

/**
 * Beneficios (envíos, pagos, garantía...). Íconos de la lista blanca STORE_ICONS (utils/icons.ts;
 * alias antiguos incluidos): el comercio solo elige un nombre, nunca un SVG. Si el elemento tiene
 * imagen subida (mediaUrl firmada), se usa como ícono propio. Variantes: icons, strip, cards,
 * bento (celda protagonista de color + celdas combinadas) y marquee (franja en movimiento).
 */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const theme = useStoreTheme();
const pattern = computed(() => theme.value.tokens.pattern);
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const items = computed(() => (props.section.items ?? []).map((it, index) => ({ it, index })).filter(({ it }) => it.title));
const iconFor = (b: StoreSectionItem) => iconComponent(b.icon) ?? Sparkles;
const title = computed(() => props.section.title || 'Beneficios');
const cols = computed(() => (items.value.length >= 4 ? 'lg:grid-cols-4' : items.value.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'));
const band = computed(() => variant.value === 'strip' || variant.value === 'marquee');
const showHeader = computed(() => !!(props.section.title || props.section.eyebrow || props.section.subtitle || props.section.body) && !band.value);
const bentoList = computed(() => items.value.slice(0, 8));
const leadTone = computed(() => (props.section.background === 'primary' ? 'vy-bg-dark' : 'vy-bg-primary'));
</script>

<template>
  <SectionShell v-if="items.length" :section="section" :class="band ? '' : 'py-d4'" :data-variant="variant">
    <SectionHeader v-if="showHeader" :section="section" :store="store" :title="title" class="wrap mb-d2" />
    <h2 v-else :id="`s-${section.id}`" class="sr-only">{{ title }}</h2>

    <!-- Marquesina -->
    <div v-if="variant === 'marquee'" class="border-y border-line">
      <VyMarquee :count="items.length" gap="lg" :list-label="title">
        <template #default="{ clone }">
          <li v-for="{ it: b, index } in items" :key="b.id ?? index" class="inline-flex items-center gap-3 whitespace-nowrap py-5" v-bind="clone ? {} : pv.item(index)">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-on-primary" aria-hidden="true">
              <img v-if="b.mediaUrl" :src="b.mediaUrl" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
              <component :is="iconFor(b)" v-else class="h-5 w-5" />
            </span>
            <span class="font-heading text-lg font-semibold">{{ b.title }}</span>
            <span v-if="b.body" class="text-muted">{{ b.body }}</span>
          </li>
        </template>
      </VyMarquee>
    </div>

    <!-- Bento -->
    <ul v-else-if="variant === 'bento'" class="vy-bento wrap grid auto-rows-[minmax(11rem,auto)] grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
      <li
        v-for="({ it: b, index }, i) in bentoList"
        :key="b.id ?? index"
        class="vy-card vy-tile flex flex-col justify-between gap-6 p-5 sm:p-7"
        :class="[bentoSpan(i, bentoList.length), i === 0 ? leadTone : 'border border-line bg-surface']"
        v-bind="pv.item(index)"
      >
        <span v-if="i === 0" class="absolute inset-0 -z-10" aria-hidden="true"><BrandBackdrop :pattern="pattern === 'noise' ? 'noise' : 'none'" force="mesh" /></span>
        <span class="flex h-12 w-12 items-center justify-center overflow-hidden rounded-theme" :class="i === 0 ? 'bg-ink/10' : 'bg-primary text-on-primary'" aria-hidden="true">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
          <component :is="iconFor(b)" v-else class="h-6 w-6" />
        </span>
        <span>
          <span class="block font-heading font-bold leading-tight tracking-tight" :class="bentoIsLarge(i, bentoList.length) ? 'text-2xl sm:text-4xl' : 'text-lg'">{{ b.title }}</span>
          <span v-if="b.body" class="mt-1.5 block text-sm leading-relaxed text-muted" :class="bentoIsLarge(i, bentoList.length) && 'sm:text-base'">{{ b.body }}</span>
        </span>
      </li>
    </ul>

    <!-- Franja -->
    <div v-else-if="variant === 'strip'" class="border-y border-line">
      <ul class="wrap no-scrollbar flex snap-x gap-6 overflow-x-auto py-4 sm:justify-between sm:gap-4">
        <li v-for="{ it: b, index } in items" :key="b.id ?? index" class="flex shrink-0 snap-start items-center gap-3" v-bind="pv.item(index)">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" alt="" loading="lazy" decoding="async" class="h-6 w-6 shrink-0 rounded object-contain" />
          <component :is="iconFor(b)" v-else class="h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
          <span class="text-sm">
            <span class="font-semibold">{{ b.title }}</span>
            <span v-if="b.body" class="hidden text-muted md:inline"> · {{ b.body }}</span>
          </span>
        </li>
      </ul>
    </div>

    <!-- Tarjetas -->
    <ul v-else-if="variant === 'cards'" class="vy-cols wrap grid grid-cols-1 gap-3 sm:gap-4" :class="cols">
      <li v-for="{ it: b, index } in items" :key="b.id ?? index" class="vy-card rounded-theme-lg border border-line bg-bg p-d3 transition hover:border-primary/50" v-bind="pv.item(index)">
        <span class="mb-4 flex h-12 w-12 items-center justify-center overflow-hidden rounded-theme" :class="b.mediaUrl ? 'bg-surface' : 'bg-primary text-on-primary'" aria-hidden="true">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
          <component :is="iconFor(b)" v-else class="h-6 w-6" />
        </span>
        <p class="font-heading text-lg font-semibold leading-snug">{{ b.title }}</p>
        <p v-if="b.body" class="mt-1 text-sm leading-relaxed text-muted">{{ b.body }}</p>
      </li>
    </ul>

    <!-- Íconos -->
    <ul v-else class="vy-cols wrap grid grid-cols-1 gap-6 sm:gap-8" :class="cols">
      <li v-for="{ it: b, index } in items" :key="b.id ?? index" class="flex items-start gap-4 sm:flex-col sm:items-center sm:text-center" v-bind="pv.item(index)">
        <span class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-soft text-primary-text" aria-hidden="true">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
          <component :is="iconFor(b)" v-else class="h-6 w-6" />
        </span>
        <span>
          <span class="block font-heading font-semibold">{{ b.title }}</span>
          <span v-if="b.body" class="mt-1 block text-sm text-muted">{{ b.body }}</span>
        </span>
      </li>
    </ul>
  </SectionShell>
</template>
