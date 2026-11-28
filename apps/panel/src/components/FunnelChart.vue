<script setup lang="ts">
import { computed } from 'vue';

/** Embudo horizontal: cada etapa con su barra relativa a la primera y el % de conversión. */
const props = defineProps<{ steps: { label: string; value: number }[]; label: string }>();
const top = computed(() => Math.max(1, props.steps[0]?.value ?? 1));
const pct = (v: number) => Math.round((v / top.value) * 1000) / 10;
</script>

<template>
  <ol class="space-y-2.5" :aria-label="label">
    <li v-for="(s, i) in steps" :key="s.label">
      <div class="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span class="font-medium text-fg">{{ s.label }}</span>
        <span class="tabular-nums text-fg-muted">
          {{ s.value.toLocaleString('es-CO') }}<span v-if="i > 0" class="ml-1.5 text-xs">({{ pct(s.value).toLocaleString('es-CO') }}%)</span>
        </span>
      </div>
      <div class="h-7 overflow-hidden rounded-lg bg-muted">
        <div class="h-full rounded-lg bg-gradient-to-r from-primary to-primary/70 transition-[width] duration-500" :style="{ width: `${Math.max(s.value > 0 ? 1.5 : 0, pct(s.value))}%` }" />
      </div>
    </li>
  </ol>
</template>
