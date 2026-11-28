<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';

const props = withDefaults(defineProps<{ price: number | null | undefined; compareAt?: number | null; from?: boolean; size?: 'sm' | 'md' | 'lg' }>(), {
  compareAt: null,
  from: false,
  size: 'md',
});
const discount = computed(() =>
  props.compareAt && props.price && props.compareAt > props.price ? Math.round((1 - props.price / props.compareAt) * 100) : 0,
);
</script>

<template>
  <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
    <span class="font-bold text-ink tabular-nums" :class="size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'sm' ? 'text-sm' : 'text-base'">
      <span v-if="from" class="text-xs font-medium text-muted">Desde </span>{{ formatCOP(price) }}
    </span>
    <template v-if="discount > 0">
      <span class="text-muted line-through tabular-nums" :class="size === 'lg' ? 'text-base' : 'text-xs'">
        <span class="sr-only">Antes </span>{{ formatCOP(compareAt) }}
      </span>
      <span class="badge-sale">-{{ discount }}%</span>
    </template>
  </div>
</template>
