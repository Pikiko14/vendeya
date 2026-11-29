<script setup lang="ts">
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Marcas que maneja el comercio: logo (si lo subió) o el nombre como texto (con ícono opcional de
 * la lista blanca). Se oculta si está vacía. Variantes: row, grid, marquee (cinta continua de logos).
 */
const props = defineProps<{ section: StoreSection; store?: StoreInfo }>();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const brands = computed(() => (props.section.items ?? []).map((it, index) => ({ it, index })).filter(({ it }) => it.title || it.mediaUrl));
const title = computed(() => props.section.title || 'Marcas que manejamos');
</script>

<template>
  <SectionShell v-if="brands.length" :section="section" class="py-d4" :class="(section.background ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <SectionHeader
        :section="section"
        :store="store"
        :title="title"
        :title-class="variant === 'grid' ? 'section-title' : 'vy-eyebrow text-center text-muted'"
        icon-class="h-4 w-4"
        class="mb-d2"
        :class="variant !== 'grid' && 'text-center'"
      />
      <div v-if="variant === 'marquee'" class="-mx-4 sm:mx-0">
        <VyMarquee :count="brands.length" gap="lg" speed="slow" :list-label="title">
          <template #default="{ clone }">
            <li v-for="{ it: b, index } in brands" :key="b.id ?? index" class="flex h-16 shrink-0 items-center" v-bind="clone ? {} : pv.item(index)">
              <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="clone ? '' : b.title" loading="lazy" decoding="async" class="max-h-12 w-auto max-w-[150px] object-contain opacity-75 grayscale transition hover:opacity-100 hover:grayscale-0" />
              <span v-else class="inline-flex items-center gap-2 whitespace-nowrap font-heading text-2xl font-bold tracking-tight text-muted transition hover:text-ink"><StoreIcon :name="b.icon" class="h-6 w-6" />{{ b.title }}</span>
            </li>
          </template>
        </VyMarquee>
      </div>
      <ul v-else-if="variant === 'row'" class="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
        <li v-for="{ it: b, index } in brands" :key="b.id ?? index" class="flex h-12 items-center" v-bind="pv.item(index)">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="b.title" loading="lazy" decoding="async" class="max-h-12 w-auto max-w-[140px] object-contain opacity-80 grayscale transition hover:opacity-100 hover:grayscale-0" />
          <span v-else class="inline-flex items-center gap-2 font-heading text-xl font-bold tracking-tight text-muted transition hover:text-ink"><StoreIcon :name="b.icon" class="h-5 w-5" />{{ b.title }}</span>
        </li>
      </ul>
      <ul v-else class="vy-cols grid grid-cols-2 gap-px overflow-hidden rounded-theme-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        <li v-for="{ it: b, index } in brands" :key="b.id ?? index" class="flex h-24 items-center justify-center bg-bg p-4 text-center" v-bind="pv.item(index)">
          <img v-if="b.mediaUrl" :src="b.mediaUrl" :alt="b.title" loading="lazy" decoding="async" class="max-h-12 w-auto max-w-full object-contain" />
          <span v-else class="inline-flex items-center gap-2 font-heading text-base font-bold"><StoreIcon :name="b.icon" class="h-5 w-5 text-primary-text" />{{ b.title }}</span>
        </li>
      </ul>
    </div>
  </SectionShell>
</template>
