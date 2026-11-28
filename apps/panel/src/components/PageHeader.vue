<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next';
import type { RouteLocationRaw } from 'vue-router';

defineProps<{ title: string; description?: string; back?: RouteLocationRaw; backLabel?: string }>();
</script>

<template>
  <div class="mb-6">
    <RouterLink v-if="back" :to="back" class="mb-3 inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
      <ArrowLeft class="h-4 w-4" aria-hidden="true" /> {{ backLabel ?? 'Volver' }}
    </RouterLink>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-xl font-semibold tracking-tight text-fg sm:text-2xl">{{ title }}</h1>
        <p v-if="description" class="mt-1 max-w-2xl text-sm text-fg-muted">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2"><slot name="actions" /></div>
    </div>
  </div>
</template>
