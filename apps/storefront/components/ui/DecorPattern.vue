<script setup lang="ts">
/**
 * Fondo decorativo del token `pattern` (SVG en línea, sin imágenes externas). Usa currentColor,
 * así que hereda el color del texto de la sección; la opacidad la define quien lo usa.
 * mesh / aurora / noise (patrones de vanguardia) se dibujan con BrandBackdrop: aquí, en espacios
 * decorativos pequeños, se ven como malla estática o grano.
 */
const props = withDefaults(defineProps<{ pattern?: string; scale?: number }>(), { pattern: 'none', scale: 1 });
const modern = computed(() => props.pattern === 'mesh' || props.pattern === 'aurora' || props.pattern === 'noise');
const id = `vyp-${useId()}`;
const size = computed(() => {
  const base: Record<string, number> = { dots: 22, grid: 32, waves: 48, diagonal: 18, circles: 56 };
  return Math.round((base[props.pattern] ?? 24) * props.scale);
});
</script>

<template>
  <BrandBackdrop v-if="modern" :pattern="pattern === 'aurora' ? 'mesh' : pattern" />
  <svg v-else-if="pattern !== 'none' && size" class="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
    <defs>
      <pattern :id="id" :width="size" :height="pattern === 'waves' ? size / 2 : size" patternUnits="userSpaceOnUse">
        <circle v-if="pattern === 'dots'" :cx="size / 2" :cy="size / 2" r="1.5" fill="currentColor" />
        <path v-else-if="pattern === 'grid'" :d="`M ${size} 0 L 0 0 0 ${size}`" fill="none" stroke="currentColor" stroke-width="1" />
        <path
          v-else-if="pattern === 'waves'"
          :d="`M0 ${size / 4} Q ${size / 4} 0 ${size / 2} ${size / 4} T ${size} ${size / 4}`"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
        />
        <path v-else-if="pattern === 'diagonal'" :d="`M-2 2 L2 -2 M0 ${size} L${size} 0 M${size - 2} ${size + 2} L${size + 2} ${size - 2}`" stroke="currentColor" stroke-width="1.2" />
        <template v-else-if="pattern === 'circles'">
          <circle :cx="size / 2" :cy="size / 2" :r="size / 2 - 6" fill="none" stroke="currentColor" stroke-width="1.2" />
          <circle :cx="size / 2" :cy="size / 2" :r="size / 4 - 2" fill="none" stroke="currentColor" stroke-width="1" />
        </template>
      </pattern>
    </defs>
    <rect width="100%" height="100%" :fill="`url(#${id})`" />
  </svg>
</template>
