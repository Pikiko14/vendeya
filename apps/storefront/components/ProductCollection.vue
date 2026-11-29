<script setup lang="ts">
import type { ProductCard } from '~/types/api';

const props = withDefaults(
  defineProps<{ items: ProductCard[]; template?: string; cardStyle?: string; loading?: boolean; skeletons?: number; editorial?: boolean; eagerFirst?: number }>(),
  { template: 'grid', cardStyle: 'shadow', loading: false, skeletons: 8, editorial: false, eagerFirst: 0 },
);

const theme = useStoreTheme();
// gridColumns / imageRatio en 'auto' conservan el comportamiento histórico de cada plantilla.
const gridClass = computed(() => productGridClass(props.template, theme.value.tokens.gridColumns));
const ratioFor = (feature: boolean) => productImageRatio(props.template, theme.value.tokens.imageRatio, feature);
const skeletonRatio = computed(() => ratioFor(false));
</script>

<template>
  <div aria-live="polite" :aria-busy="loading">
    <!-- Skeletons -->
    <template v-if="loading && !items.length">
      <ul v-if="template === 'wholesale'" class="divide-y divide-line" aria-hidden="true">
        <li v-for="n in skeletons" :key="n" class="flex items-center gap-3 py-3">
          <div class="skeleton h-14 w-14" />
          <div class="flex-1 space-y-2"><div class="skeleton h-3.5 w-2/3" /><div class="skeleton h-3 w-1/3" /></div>
          <div class="skeleton h-9 w-40" />
        </li>
      </ul>
      <div v-else :class="gridClass" aria-hidden="true">
        <div v-for="n in skeletons" :key="n" :class="template === 'menu' ? 'flex gap-3 p-3' : 'space-y-2'">
          <template v-if="template === 'menu'">
            <div class="flex-1 space-y-2"><div class="skeleton h-4 w-3/4" /><div class="skeleton h-3 w-1/3" /></div>
            <div class="skeleton h-24 w-24" />
          </template>
          <template v-else>
            <div class="skeleton w-full" :style="{ aspectRatio: skeletonRatio }" />
            <div class="skeleton h-3.5 w-3/4" />
            <div class="skeleton h-3.5 w-1/3" />
          </template>
        </div>
      </div>
      <span class="sr-only">Cargando productos…</span>
    </template>

    <template v-else-if="items.length">
      <ul v-if="template === 'wholesale'" class="divide-y divide-line" :class="loading && 'opacity-60 transition'">
        <WholesaleRow v-for="p in items" :key="p.id" :product="p" />
      </ul>
      <ul v-else class="vy-cols" :class="[gridClass, loading && 'opacity-60 transition']">
        <li
          v-for="(p, i) in items"
          :key="p.id"
          class="animate-fade-up"
          :class="editorial && template === 'boutique' && i === 0 ? 'col-span-2 lg:row-span-2' : ''"
        >
          <ProductCard :product="p" :template="template" :card-style="cardStyle" :eager="i < eagerFirst" :feature="editorial && i === 0" :ratio="ratioFor(editorial && i === 0)" class="h-full" />
        </li>
      </ul>
    </template>

    <slot v-else name="empty" />
  </div>
</template>
