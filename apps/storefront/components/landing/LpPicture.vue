<script setup lang="ts">
/**
 * Captura del producto en AVIF/WebP con srcset (archivos en public/landing/{name}-{ancho}.{ext},
 * generados a partir de capturas reales del entorno de demostración).
 */
const props = withDefaults(
  defineProps<{
    name: string;
    alt: string;
    widths: number[];
    /** Proporción intrínseca (evita saltos de diseño). */
    width: number;
    height: number;
    sizes: string;
    eager?: boolean;
  }>(),
  { eager: false },
);
const set = (ext: string) => props.widths.map((w) => `/landing/${props.name}-${w}.${ext} ${w}w`).join(', ');
const fallback = computed(() => `/landing/${props.name}-${props.widths[Math.min(1, props.widths.length - 1)]}.webp`);
</script>

<template>
  <picture>
    <source type="image/avif" :srcset="set('avif')" :sizes="sizes" />
    <source type="image/webp" :srcset="set('webp')" :sizes="sizes" />
    <img
      :src="fallback"
      :alt="alt"
      :width="width"
      :height="height"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : 'auto'"
      decoding="async"
    />
  </picture>
</template>
