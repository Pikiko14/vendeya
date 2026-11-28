<script setup lang="ts" generic="T extends string">
import { cn } from '@/lib/utils';

/** Control segmentado accesible (radiogroup) para tokens con pocas opciones. */
const model = defineModel<T>({ required: true });
defineProps<{ options: readonly T[]; labels: Record<T, string>; label: string; wrap?: boolean }>();
</script>

<template>
  <fieldset>
    <legend class="mb-1.5 text-[13px] font-medium text-fg">{{ label }}</legend>
    <div :class="cn('rounded-lg bg-muted p-0.5', wrap ? 'flex flex-wrap gap-0.5' : 'inline-flex max-w-full overflow-x-auto')" role="radiogroup" :aria-label="label">
      <button
        v-for="o in options"
        :key="o"
        type="button"
        role="radio"
        :aria-checked="model === o"
        :class="cn('whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs transition-colors', model === o ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted hover:text-fg')"
        @click="model = o"
      >
        <slot name="option" :value="o">{{ labels[o] }}</slot>
      </button>
    </div>
  </fieldset>
</template>
