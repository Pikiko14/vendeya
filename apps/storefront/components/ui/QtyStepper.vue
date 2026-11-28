<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next';

const props = withDefaults(defineProps<{ modelValue: number; min?: number; max?: number; label?: string; size?: 'sm' | 'md' }>(), {
  min: 1,
  max: 9999,
  label: 'Cantidad',
  size: 'md',
});
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const set = (v: number) => {
  const n = Math.max(props.min, Math.min(props.max, Math.floor(Number.isFinite(v) ? v : props.min)));
  emit('update:modelValue', n);
};
const onInput = (e: Event) => {
  const v = parseInt((e.target as HTMLInputElement).value.replace(/\D/g, ''), 10);
  if (Number.isFinite(v)) set(v);
};
</script>

<template>
  <div class="inline-flex items-center rounded-theme border border-line bg-bg" role="group" :aria-label="label">
    <button
      type="button"
      class="flex items-center justify-center text-ink transition hover:bg-ink/5 disabled:opacity-40"
      :class="size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'"
      :disabled="modelValue <= min"
      :aria-label="`Disminuir ${label.toLowerCase()}`"
      @click="set(modelValue - 1)"
    >
      <Minus class="h-4 w-4" aria-hidden="true" />
    </button>
    <input
      :value="modelValue"
      inputmode="numeric"
      pattern="[0-9]*"
      class="w-12 border-0 bg-transparent text-center font-semibold tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
      :class="size === 'sm' ? 'h-9 text-sm' : 'h-11'"
      :aria-label="label"
      @change="onInput"
    />
    <button
      type="button"
      class="flex items-center justify-center text-ink transition hover:bg-ink/5 disabled:opacity-40"
      :class="size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'"
      :disabled="modelValue >= max"
      :aria-label="`Aumentar ${label.toLowerCase()}`"
      @click="set(modelValue + 1)"
    >
      <Plus class="h-4 w-4" aria-hidden="true" />
    </button>
  </div>
</template>
