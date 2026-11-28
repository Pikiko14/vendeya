<script setup lang="ts">
defineProps<{ compact?: boolean }>();
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <svg viewBox="0 0 32 32" class="h-7 w-7 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" class="fill-primary" />
      <path d="M9 10l7 13 7-13" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <span v-if="!compact" class="text-[15px] font-semibold tracking-tight text-fg">VendeYa</span>
  </span>
</template>
