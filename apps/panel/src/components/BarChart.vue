<script setup lang="ts">
import { computed, ref } from 'vue';

/**
 * Gráfico de barras ligero en SVG (sin librerías). Accesible: incluye una tabla oculta con los datos.
 */
const props = withDefaults(
  defineProps<{
    data: { label: string; value: number; secondary?: number }[];
    format?: (n: number) => string;
    height?: number;
    label: string;
    secondaryLabel?: string;
  }>(),
  { height: 180, format: (n: number) => n.toLocaleString('es-CO') },
);

const W = 600;
const pad = { top: 12, right: 8, bottom: 28, left: 8 };
const max = computed(() => Math.max(1, ...props.data.map((d) => Math.max(d.value, d.secondary ?? 0))));
const slot = computed(() => (W - pad.left - pad.right) / Math.max(props.data.length, 1));
const barW = computed(() => Math.min(42, slot.value * 0.62));
const innerH = computed(() => props.height - pad.top - pad.bottom);
const y = (v: number) => pad.top + innerH.value - (v / max.value) * innerH.value;
const hover = ref<number | null>(null);
const showEvery = computed(() => Math.ceil(props.data.length / 10));
</script>

<template>
  <figure class="w-full">
    <div class="relative">
      <svg :viewBox="`0 0 ${W} ${height}`" class="h-auto w-full" role="img" :aria-label="label" preserveAspectRatio="none">
        <line v-for="t in [0.25, 0.5, 0.75, 1]" :key="t" :x1="pad.left" :x2="W - pad.right" :y1="pad.top + innerH * (1 - t)" :y2="pad.top + innerH * (1 - t)" class="stroke-border" stroke-dasharray="3 4" />
        <g v-for="(d, i) in data" :key="i" @mouseenter="hover = i" @mouseleave="hover = null">
          <rect :x="pad.left + slot * i" :y="pad.top" :width="slot" :height="innerH" fill="transparent" />
          <rect
            v-if="d.secondary !== undefined"
            :x="pad.left + slot * i + (slot - barW) / 2"
            :y="y(d.secondary)"
            :width="barW"
            :height="Math.max(0, pad.top + innerH - y(d.secondary))"
            rx="3"
            class="fill-primary/25"
          />
          <rect
            :x="pad.left + slot * i + (slot - barW) / 2 + (d.secondary !== undefined ? barW * 0.2 : 0)"
            :y="y(d.value)"
            :width="d.secondary !== undefined ? barW * 0.6 : barW"
            :height="Math.max(d.value > 0 ? 2 : 0, pad.top + innerH - y(d.value))"
            rx="3"
            :class="hover === i ? 'fill-primary' : 'fill-primary/80'"
          />
          <text v-if="i % showEvery === 0" :x="pad.left + slot * i + slot / 2" :y="height - 8" text-anchor="middle" class="fill-fg-muted text-[11px]">{{ d.label }}</text>
        </g>
      </svg>
      <div
        v-if="hover !== null && data[hover]"
        class="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs shadow-pop"
        :style="{ left: `${((pad.left + slot * hover + slot / 2) / W) * 100}%` }"
      >
        <p class="font-medium text-fg">{{ data[hover]!.label }}</p>
        <p class="tabular-nums text-fg">{{ format(data[hover]!.value) }}</p>
        <p v-if="data[hover]!.secondary !== undefined" class="tabular-nums text-fg-muted">{{ secondaryLabel }}: {{ format(data[hover]!.secondary!) }}</p>
      </div>
    </div>
    <table class="sr-only">
      <caption>{{ label }}</caption>
      <tbody>
        <tr v-for="(d, i) in data" :key="i"><th>{{ d.label }}</th><td>{{ format(d.value) }}</td></tr>
      </tbody>
    </table>
  </figure>
</template>
