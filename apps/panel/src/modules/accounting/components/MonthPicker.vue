<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { computed } from 'vue';
import Button from '@/components/ui/Button.vue';
import { currentMonth, monthNameCap, shiftMonth } from '../api';

/** Selector de mes (YYYY-MM) con flechas; no deja pasar del mes actual. */
const model = defineModel<string>({ required: true });
const props = withDefaults(defineProps<{ max?: string; label?: string }>(), { label: 'Mes' });
const max = computed(() => props.max ?? currentMonth());
const go = (d: number) => {
  const next = shiftMonth(model.value, d);
  if (next <= max.value) model.value = next;
};
</script>

<template>
  <div class="inline-flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5 shadow-sm" role="group" :aria-label="label">
    <Button variant="ghost" size="icon-sm" aria-label="Mes anterior" @click="go(-1)"><ChevronLeft class="h-4 w-4" /></Button>
    <label class="relative">
      <span class="sr-only">{{ label }}</span>
      <input
        type="month"
        :value="model"
        :max="max"
        class="h-8 w-[10.5rem] cursor-pointer rounded-md bg-transparent px-2 text-center text-sm font-medium text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :title="monthNameCap(model)"
        @change="($event.target as HTMLInputElement).value && ($event.target as HTMLInputElement).value <= max && (model = ($event.target as HTMLInputElement).value)"
      />
    </label>
    <Button variant="ghost" size="icon-sm" aria-label="Mes siguiente" :disabled="model >= max" @click="go(1)"><ChevronRight class="h-4 w-4" /></Button>
  </div>
</template>
