<script setup lang="ts">
import type { ThemeTokens } from '@vendeya/shared';
import { computed, useId } from 'vue';

/**
 * Patrón decorativo (lista blanca de dibujos; nunca SVG del comercio). Usa `currentColor`; los
 * patrones de color (malla y aurora) usan `colors` si se pasan (p. ej. principal y acento).
 * Todo es estático: la animación real vive en la tienda y respeta «reducir movimiento».
 */
const props = withDefaults(defineProps<{ pattern: ThemeTokens['pattern']; scale?: number; opacity?: number; colors?: string[] }>(), { scale: 1, opacity: 0.1, colors: () => [] });
const id = `pt-${useId()}`;
/** Malla y aurora son fondos de color: se ven más fuertes que los patrones de líneas. */
const GLOW = new Set<ThemeTokens['pattern']>(['mesh', 'aurora']);
const effOpacity = computed(() => (GLOW.has(props.pattern) ? Math.min(0.95, props.opacity * 4) : props.pattern === 'noise' ? Math.min(0.6, props.opacity * 1.6) : props.opacity));
const color = (i: number) => (props.colors.length ? props.colors[i % props.colors.length]! : 'currentColor');
/** Manchas de la malla: centro (fracción del área), radio y color. */
const MESH = [
  { cx: 0.12, cy: 0.18, r: 0.65 },
  { cx: 0.88, cy: 0.28, r: 0.55 },
  { cx: 0.55, cy: 1, r: 0.7 },
] as const;
/** Bandas de la aurora (transformaciones fijas en el espacio de la caja). */
const AURORA = ['translate(.45 .3) rotate(-14) scale(.85 .16)', 'translate(.6 .55) rotate(-8) scale(.9 .13)', 'translate(.35 .8) rotate(-18) scale(.7 .12)'] as const;
</script>

<template>
  <svg v-if="pattern !== 'none'" class="pointer-events-none absolute inset-0 h-full w-full" :style="{ opacity: effOpacity }" preserveAspectRatio="none" aria-hidden="true" :data-pattern="pattern">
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
      <pattern v-else-if="pattern === 'circles'" :id="id" :width="36 * scale" :height="36 * scale" patternUnits="userSpaceOnUse">
        <circle :cx="18 * scale" :cy="18 * scale" :r="12 * scale" fill="none" stroke="currentColor" :stroke-width="1.2 * scale" />
      </pattern>
      <template v-else-if="pattern === 'mesh'">
        <radialGradient v-for="(m, i) in MESH" :id="`${id}-${i}`" :key="i" :cx="m.cx" :cy="m.cy" :r="m.r">
          <stop offset="0" :stop-color="color(i)" stop-opacity="0.9" />
          <stop offset="1" :stop-color="color(i)" stop-opacity="0" />
        </radialGradient>
      </template>
      <template v-else-if="pattern === 'aurora'">
        <radialGradient v-for="(tr, i) in AURORA" :id="`${id}-${i}`" :key="i" cx="0" cy="0" r="1" :gradientTransform="tr">
          <stop offset="0" :stop-color="color(i)" stop-opacity="0.85" />
          <stop offset="0.6" :stop-color="color(i)" stop-opacity="0.25" />
          <stop offset="1" :stop-color="color(i)" stop-opacity="0" />
        </radialGradient>
      </template>
      <filter v-else :id="id" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" :baseFrequency="0.9 / scale" numOctaves="2" stitchTiles="stitch" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.4 0 0 0 -0.35" result="a" />
        <feFlood flood-color="currentColor" />
        <feComposite in2="a" operator="in" />
      </filter>
    </defs>
    <template v-if="pattern === 'mesh'">
      <rect v-for="(_, i) in MESH" :key="i" width="100%" height="100%" :fill="`url(#${id}-${i})`" />
    </template>
    <template v-else-if="pattern === 'aurora'">
      <rect v-for="(_, i) in AURORA" :key="i" width="100%" height="100%" :fill="`url(#${id}-${i})`" />
    </template>
    <rect v-else-if="pattern === 'noise'" width="100%" height="100%" :filter="`url(#${id})`" />
    <rect v-else width="100%" height="100%" :fill="`url(#${id})`" />
  </svg>
</template>
