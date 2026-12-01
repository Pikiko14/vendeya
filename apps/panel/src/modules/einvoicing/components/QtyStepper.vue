<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

/** Cantidad entera con botones − / + (el campo sigue siendo editable a mano). */
const model = defineModel<number | null>({ required: true });
const props = withDefaults(defineProps<{ id?: string; label: string; invalid?: boolean; min?: number; max?: number }>(), { min: 1, max: 99999 });

function step(d: number) {
  const n = Math.floor(Number(model.value ?? 0)) + d;
  model.value = Math.min(props.max, Math.max(props.min, Number.isFinite(n) ? n : props.min));
}
function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  model.value = v === '' ? null : Number(v);
}
</script>

<template>
  <div
    :class="
      cn(
        'flex h-9 w-full items-center rounded-lg border bg-surface shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/60',
        invalid ? 'border-danger' : 'border-border',
      )
    "
    role="group"
    :aria-label="label"
  >
    <button type="button" tabindex="-1" class="flex h-full w-8 shrink-0 items-center justify-center rounded-l-lg text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-40" :disabled="Number(model ?? 0) <= min" :aria-label="`Restar una unidad (${label})`" @click="step(-1)">
      <Minus class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
    <input
      :id="id"
      :value="model ?? ''"
      type="number"
      inputmode="numeric"
      :min="min"
      :max="max"
      step="1"
      :aria-label="label"
      :aria-invalid="invalid || undefined"
      class="h-full w-full min-w-0 bg-transparent text-center text-sm tabular-nums text-fg [appearance:textfield] focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      @input="onInput"
      @keydown.up.prevent="step(1)"
      @keydown.down.prevent="step(-1)"
    />
    <button type="button" tabindex="-1" class="flex h-full w-8 shrink-0 items-center justify-center rounded-r-lg text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-40" :disabled="Number(model ?? 0) >= max" :aria-label="`Sumar una unidad (${label})`" @click="step(1)">
      <Plus class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </div>
</template>
