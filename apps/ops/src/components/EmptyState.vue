<script setup lang="ts">
import type { Component } from 'vue';

defineProps<{ icon: Component; title: string; description?: string }>();
</script>

<template>
  <div class="flex flex-col items-center px-6 py-12 text-center">
    <div class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-fg-muted">
      <component :is="icon" class="h-7 w-7" aria-hidden="true" />
    </div>
    <p class="text-lg font-semibold">{{ title }}</p>
    <p v-if="description" class="mt-1 max-w-xs text-sm text-fg-muted">{{ description }}</p>
    <div class="mt-4"><slot /></div>
  </div>
</template>
