<script setup lang="ts">
import { sectionVariant } from '@vendeya/shared';
import type { StoreSection } from '~/types/api';

/** Galería de fotos del comercio (URLs firmadas por el API). Se oculta si no hay imágenes. Variantes: grid, mosaic, strip. */
const props = defineProps<{ section: StoreSection }>();
const variant = computed(() => sectionVariant(props.section));
const photos = computed(() => (props.section.items ?? []).filter((i): i is typeof i & { mediaUrl: string } => !!i.mediaUrl));
const title = computed(() => props.section.title || 'Galería');
/** Mosaico: patrón de tamaños que se repite (grande, normal, normal, alta, normal, ancha). */
const MOSAIC = ['col-span-2 row-span-2', '', '', 'row-span-2', '', 'col-span-2'];
</script>

<template>
  <SectionShell v-if="photos.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <h2 :id="`s-${section.id}`" class="section-title mb-d2">{{ title }}</h2>
      <p v-if="section.subtitle" class="-mt-2 mb-d2 text-muted">{{ section.subtitle }}</p>

      <ScrollRow v-if="variant === 'strip'" :label="title">
        <li v-for="(p, i) in photos" :key="i" class="w-[72%] shrink-0 sm:w-[38%] lg:w-[28%]">
          <figure class="overflow-hidden rounded-theme">
            <div class="aspect-[4/5]"><SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 72vw, 30vw" /></div>
            <figcaption v-if="p.body" class="mt-2 text-sm text-muted">{{ p.body }}</figcaption>
          </figure>
        </li>
      </ScrollRow>

      <ul v-else-if="variant === 'mosaic'" class="grid auto-rows-[120px] grid-cols-2 gap-2 sm:auto-rows-[160px] sm:grid-cols-4 sm:gap-3">
        <li v-for="(p, i) in photos" :key="i" class="group relative overflow-hidden rounded-theme" :class="MOSAIC[i % MOSAIC.length]">
          <SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 50vw, 25vw" class="transition duration-700 group-hover:scale-105" />
        </li>
      </ul>

      <ul v-else class="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
        <li v-for="(p, i) in photos" :key="i">
          <figure>
            <div class="aspect-square overflow-hidden rounded-theme"><SectionMedia :src="p.mediaUrl" :alt="p.title" sizes="(max-width: 640px) 50vw, 25vw" /></div>
            <figcaption v-if="p.body" class="mt-1.5 text-sm text-muted">{{ p.body }}</figcaption>
          </figure>
        </li>
      </ul>
    </div>
  </SectionShell>
</template>
