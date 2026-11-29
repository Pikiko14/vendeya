<script setup lang="ts">
import { computed } from 'vue';
import { GLYPHS, type GlyphRect, type GlyphShape } from './glyphs';

/** Esquema mínimo de cada variante de sección (dibujos fijos, no contenido del comercio). */
const props = defineProps<{ variant: string }>();
const shapes = computed<GlyphShape[]>(() => (GLYPHS as Record<string, GlyphShape[]>)[props.variant] ?? GLYPHS.grid);
const isRect = (x: GlyphShape): x is GlyphRect => Array.isArray(x);
</script>

<template>
  <svg viewBox="0 0 24 16" class="h-4 w-6" aria-hidden="true">
    <template v-for="(r, i) in shapes" :key="i">
      <rect v-if="isRect(r)" :x="r[0]" :y="r[1]" :width="r[2]" :height="r[3]" :rx="r[5] ?? 0.8" fill="currentColor" :fill-opacity="r[4]" />
      <path v-else :d="r.d" :fill="r.stroke ? 'none' : 'currentColor'" :stroke="r.stroke ? 'currentColor' : 'none'" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" :opacity="r.o" />
    </template>
  </svg>
</template>
