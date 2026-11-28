<script setup lang="ts">
defineProps<{ caption?: string }>();
</script>

<template>
  <div class="vy-table w-full overflow-x-auto">
    <table class="w-full border-collapse text-left text-sm">
      <caption v-if="caption" class="sr-only">{{ caption }}</caption>
      <slot />
    </table>
  </div>
</template>

<style scoped>
.vy-table :deep(th) {
  @apply whitespace-nowrap border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-fg-muted;
}
.vy-table :deep(td) {
  @apply border-b border-border px-4 py-3 align-middle text-fg;
}
.vy-table :deep(tbody tr) {
  @apply transition-colors hover:bg-muted/40;
}
.vy-table :deep(tbody tr:last-child td) {
  @apply border-b-0;
}
</style>
