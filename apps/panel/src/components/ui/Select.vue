<script setup lang="ts" generic="T extends string | number | null">
import { ChevronDown } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

defineOptions({ inheritAttrs: false });

const model = defineModel<T>();
const props = defineProps<{
  options: { value: T; label: string; disabled?: boolean }[];
  placeholder?: string;
  invalid?: boolean;
  class?: string;
}>();

function onChange(e: Event) {
  const idx = (e.target as HTMLSelectElement).selectedIndex - (props.placeholder ? 1 : 0);
  const opt = props.options[idx];
  if (opt) model.value = opt.value;
}
</script>

<template>
  <div :class="cn('relative', props.class)">
    <select
      v-bind="$attrs"
      :aria-invalid="invalid || undefined"
      :class="
        cn(
          'h-9 w-full appearance-none rounded-lg border bg-surface pl-3 pr-9 text-sm text-fg shadow-sm transition-colors',
          'focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/60 disabled:opacity-60',
          invalid ? 'border-danger' : 'border-border',
        )
      "
      @change="onChange"
    >
      <option v-if="placeholder" value="" disabled :selected="model === null || model === undefined || model === ''">
        {{ placeholder }}
      </option>
      <option v-for="o in options" :key="String(o.value)" :disabled="o.disabled" :selected="o.value === model">
        {{ o.label }}
      </option>
    </select>
    <ChevronDown class="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
  </div>
</template>
