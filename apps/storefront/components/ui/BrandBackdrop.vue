<script setup lang="ts">
/**
 * Fondo de marca de vanguardia según el token `pattern`: malla de degradados (mesh), manchas de
 * color difuminadas y animadas (aurora; estáticas con reduced motion / motion none) y grano (noise,
 * SVG feTurbulence en un data: URI definido UNA vez en el CSS). Los colores salen de --c-mesh-*,
 * calculados con contraste AA para el texto de la sección (utils/visual.ts → meshStops).
 * `force` dibuja una malla/aurora aunque el patrón sea otro (variantes que la necesitan siempre).
 */
const props = withDefaults(defineProps<{ pattern?: string; force?: 'mesh' | 'aurora' | null }>(), { pattern: 'none', force: null });
const kind = computed(() => (props.pattern === 'aurora' ? 'aurora' : props.pattern === 'mesh' ? 'mesh' : props.force));
const grain = computed(() => props.pattern === 'noise');
</script>

<template>
  <div v-if="kind || grain" class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    <div v-if="kind === 'mesh'" class="vy-mesh" />
    <div v-else-if="kind === 'aurora'" class="vy-aurora"><i /><i /><i /></div>
    <div v-if="grain" class="vy-noise" />
  </div>
</template>
