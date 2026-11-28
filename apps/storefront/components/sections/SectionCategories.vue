<script setup lang="ts">
import type { StoreInfo, StoreSection } from '~/types/api';

const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const { to } = useStoreLinks();
const roots = computed(() => props.store.categories.filter((c) => !c.parentId));
const theme = useStoreTheme();
</script>

<template>
  <section v-if="roots.length" class="wrap py-d4" :aria-label="section.title || 'Categorías'">
    <h2 v-if="theme.tokens.template !== 'wholesale'" class="section-title mb-d2">{{ section.title || 'Categorías' }}</h2>
    <h2 v-else class="sr-only">{{ section.title || 'Categorías' }}</h2>
    <nav class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      <NuxtLink v-for="c in roots" :key="c.id" :to="to(`/c/${c.slug}`)" class="chip">
        {{ c.name }}
      </NuxtLink>
    </nav>
  </section>
</template>
