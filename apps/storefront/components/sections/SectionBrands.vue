<script setup lang="ts">
import { sectionVariant } from '@vendeya/shared';
import type { StoreSection } from '~/types/api';

/** Marcas que maneja el comercio: logo (si lo subió) o el nombre como texto. Se oculta si está vacía. Variantes: row, grid. */
const props = defineProps<{ section: StoreSection }>();
const variant = computed(() => sectionVariant(props.section));
const brands = computed(() => (props.section.items ?? []).filter((i) => i.title || i.mediaUrl));
const title = computed(() => props.section.title || 'Marcas que manejamos');
</script>

<template>
  <SectionShell v-if="brands.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <h2 :id="`s-${section.id}`" :class="variant === 'row' ? 'vy-eyebrow mb-d2 text-center text-muted' : 'section-title mb-d2'">{{ title }}</h2>
      <ul v-if="variant === 'row'" class="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
        <li v-for="(b, i) in brands" :key="i" class="flex h-12 items-center">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="b.title" loading="lazy" decoding="async" class="max-h-12 w-auto max-w-[140px] object-contain opacity-80 grayscale transition hover:opacity-100 hover:grayscale-0" />
          <span v-else class="font-heading text-xl font-bold tracking-tight text-muted transition hover:text-ink">{{ b.title }}</span>
        </li>
      </ul>
      <ul v-else class="grid grid-cols-2 gap-px overflow-hidden rounded-theme-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        <li v-for="(b, i) in brands" :key="i" class="flex h-24 items-center justify-center bg-bg p-4 text-center">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="b.title" loading="lazy" decoding="async" class="max-h-12 w-auto max-w-full object-contain" />
          <span v-else class="font-heading text-base font-bold">{{ b.title }}</span>
        </li>
      </ul>
    </div>
  </SectionShell>
</template>
