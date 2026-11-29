<script setup lang="ts">
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/** Galería de fotos del comercio (URLs firmadas por el API). Se oculta si no hay imágenes. Variantes: grid, mosaic, strip, bento. */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const photos = computed(() =>
  (props.section.items ?? []).map((it, index) => ({ it, index })).filter((p): p is { it: typeof p.it & { mediaUrl: string }; index: number } => !!p.it.mediaUrl),
);
const title = computed(() => props.section.title || 'Galería');
/** Mosaico: patrón de tamaños que se repite (grande, normal, normal, alta, normal, ancha). */
const MOSAIC = ['col-span-2 row-span-2', '', '', 'row-span-2', '', 'col-span-2'];
const bentoPhotos = computed(() => photos.value.slice(0, 10));
</script>

<template>
  <SectionShell v-if="photos.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <SectionHeader :section="section" :store="store" :title="title" class="mb-d2" />

      <ScrollRow v-if="variant === 'strip'" :label="title">
        <li v-for="{ it: p, index } in photos" :key="p.id ?? index" class="w-[72%] shrink-0 sm:w-[38%] lg:w-[28%]" v-bind="pv.item(index)">
          <figure class="vy-img overflow-hidden rounded-theme">
            <div class="aspect-[4/5]"><SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 72vw, 30vw" /></div>
            <figcaption v-if="p.body" class="mt-2 text-sm text-muted">{{ p.body }}</figcaption>
          </figure>
        </li>
      </ScrollRow>

      <ul v-else-if="variant === 'bento'" class="vy-bento grid auto-rows-[9rem] grid-cols-2 gap-3 sm:auto-rows-[13rem] sm:gap-4 md:grid-cols-4">
        <li v-for="({ it: p, index }, i) in bentoPhotos" :key="p.id ?? index" class="vy-img vy-tile group" :class="bentoSpan(i, bentoPhotos.length)" v-bind="pv.item(index)">
          <SectionMedia :src="p.mediaUrl" :alt="p.title" :sizes="bentoIsLarge(i, bentoPhotos.length) ? '(max-width: 768px) 100vw, 50vw' : '(max-width: 768px) 50vw, 25vw'" class="vy-zoom" />
          <span v-if="p.body" class="vy-shade pointer-events-none absolute inset-x-0 bottom-0 p-4 pt-10 text-sm font-medium text-white">{{ p.body }}</span>
        </li>
      </ul>

      <ul v-else-if="variant === 'mosaic'" class="vy-cols grid auto-rows-[120px] grid-cols-2 gap-2 sm:auto-rows-[160px] sm:grid-cols-4 sm:gap-3">
        <li v-for="({ it: p, index }, i) in photos" :key="p.id ?? index" class="vy-img group relative overflow-hidden rounded-theme" :class="MOSAIC[i % MOSAIC.length]" v-bind="pv.item(index)">
          <SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 50vw, 25vw" class="transition duration-700 group-hover:scale-105" />
        </li>
      </ul>

      <ul v-else class="vy-cols grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
        <li v-for="{ it: p, index } in photos" :key="p.id ?? index" v-bind="pv.item(index)">
          <figure>
            <div class="vy-img aspect-square overflow-hidden rounded-theme"><SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 50vw, 25vw" /></div>
            <figcaption v-if="p.body" class="mt-1.5 text-sm text-muted">{{ p.body }}</figcaption>
          </figure>
        </li>
      </ul>
    </div>
  </SectionShell>
</template>
