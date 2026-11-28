<script setup lang="ts">
withDefaults(defineProps<{ rows?: number }>(), { rows: 5 });
</script>

<template>
  <div class="space-y-3" aria-busy="true" aria-label="Cargando">
    <div v-for="i in rows" :key="i" class="card flex items-center gap-3 p-4">
      <div class="skeleton h-10 w-10 rounded-full" />
      <div class="flex-1 space-y-2">
        <div class="skeleton h-4 w-2/3" />
        <div class="skeleton h-3 w-1/3" />
      </div>
    </div>
  </div>
</template>
