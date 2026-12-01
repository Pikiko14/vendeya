<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { computed } from 'vue';
import { parsePesos } from '@/pos/logic';

/** Campo de pesos enteros: muestra "$20.000" y guarda 20000. */
const model = defineModel<number>({ required: true });
defineProps<{ id?: string; label?: string; placeholder?: string; large?: boolean }>();
const shown = computed(() => (model.value ? formatCOP(model.value) : ''));
function onInput(e: Event) {
  const el = e.target as HTMLInputElement;
  model.value = parsePesos(el.value);
  el.value = shown.value;
}
</script>

<template>
  <input
    :id="id"
    :value="shown"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    class="input tabular-nums"
    :class="large && 'text-right text-2xl font-bold'"
    :placeholder="placeholder ?? '$0'"
    :aria-label="label"
    @focus="($event.target as HTMLInputElement).select()"
    @input="onInput"
  />
</template>
