<script setup lang="ts">
import type { Component } from 'vue';

/** Ícono de la lista blanca (STORE_ICONS + alias antiguos). Nombre desconocido → `fallback` o nada. */
const props = defineProps<{ name?: string | null; fallback?: Component | null }>();
const comp = computed(() => iconComponent(props.name) ?? props.fallback ?? null);
</script>

<template>
  <component :is="comp" v-if="comp" aria-hidden="true" />
</template>
