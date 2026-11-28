<script setup lang="ts">
import type { ThemeTokens } from '@vendeya/shared';
import { useId } from 'vue';

/** Patrón decorativo (lista blanca de dibujos; nunca SVG del comercio). Usa `currentColor`. */
withDefaults(defineProps<{ pattern: ThemeTokens['pattern']; scale?: number; opacity?: number }>(), { scale: 1, opacity: 0.1 });
const id = `pt-${useId()}`;
</script>

<template>
  <svg v-if="pattern !== 'none'" class="pointer-events-none absolute inset-0 h-full w-full" :style="{ opacity }" aria-hidden="true">
    <defs>
      <pattern v-if="pattern === 'dots'" :id="id" :width="18 * scale" :height="18 * scale" patternUnits="userSpaceOnUse">
        <circle :cx="2 * scale" :cy="2 * scale" :r="1.5 * scale" fill="currentColor" />
      </pattern>
      <pattern v-else-if="pattern === 'grid'" :id="id" :width="20 * scale" :height="20 * scale" patternUnits="userSpaceOnUse">
        <path :d="`M ${20 * scale} 0 L 0 0 0 ${20 * scale}`" fill="none" stroke="currentColor" :stroke-width="1 * scale" />
      </pattern>
      <pattern v-else-if="pattern === 'waves'" :id="id" :width="40 * scale" :height="16 * scale" patternUnits="userSpaceOnUse">
        <path :d="`M0 ${8 * scale} Q ${10 * scale} 0 ${20 * scale} ${8 * scale} T ${40 * scale} ${8 * scale}`" fill="none" stroke="currentColor" :stroke-width="1.5 * scale" />
      </pattern>
      <pattern v-else-if="pattern === 'diagonal'" :id="id" :width="12 * scale" :height="12 * scale" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" :y2="12 * scale" stroke="currentColor" :stroke-width="2 * scale" />
      </pattern>
      <pattern v-else :id="id" :width="36 * scale" :height="36 * scale" patternUnits="userSpaceOnUse">
        <circle :cx="18 * scale" :cy="18 * scale" :r="12 * scale" fill="none" stroke="currentColor" :stroke-width="1.2 * scale" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" :fill="`url(#${id})`" />
  </svg>
</template>
