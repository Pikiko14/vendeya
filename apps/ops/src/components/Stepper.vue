<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next';

/** Selector de cantidad con botones grandes (uso con una mano en la calle). */
const model = defineModel<number>({ required: true });
const props = withDefaults(defineProps<{ min?: number; max?: number; label?: string }>(), { min: 0, max: 9999, label: 'Cantidad' });

function set(v: number) {
  if (!Number.isFinite(v)) v = props.min;
  model.value = Math.min(props.max, Math.max(props.min, Math.round(v)));
}
</script>

<template>
  <div class="inline-flex items-center rounded-xl border border-border bg-surface" role="group" :aria-label="label">
    <button type="button" class="flex h-12 w-12 items-center justify-center rounded-l-xl text-fg active:bg-muted disabled:opacity-40" :disabled="model <= min" :aria-label="`Restar ${label.toLowerCase()}`" @click="set(model - 1)">
      <Minus class="h-5 w-5" />
    </button>
    <input
      :value="model"
      type="number"
      inputmode="numeric"
      class="h-12 w-14 border-x border-border bg-transparent text-center text-lg font-bold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      :aria-label="label"
      @change="set(Number(($event.target as HTMLInputElement).value))"
      @focus="($event.target as HTMLInputElement).select()"
    />
    <button type="button" class="flex h-12 w-12 items-center justify-center rounded-r-xl text-fg active:bg-muted disabled:opacity-40" :disabled="model >= max" :aria-label="`Sumar ${label.toLowerCase()}`" @click="set(model + 1)">
      <Plus class="h-5 w-5" />
    </button>
  </div>
</template>
