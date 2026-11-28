<script setup lang="ts">
import { cn } from '@/lib/utils';

const model = defineModel<boolean>({ default: false });
defineProps<{ id?: string; disabled?: boolean; label?: string; description?: string; /** Usa `label` solo como nombre accesible (sin texto visible). */ hideLabel?: boolean }>();
</script>

<template>
  <div class="flex items-start gap-3">
    <button
      :id="id"
      type="button"
      role="switch"
      :aria-checked="model"
      :aria-label="label && (hideLabel || !$slots.default) ? label : undefined"
      :disabled="disabled"
      :class="
        cn(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
          'disabled:cursor-not-allowed disabled:opacity-50',
          model ? 'bg-primary' : 'bg-border',
        )
      "
      @click="model = !model"
    >
      <span
        :class="cn('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', model ? 'translate-x-[18px]' : 'translate-x-0.5')"
      />
    </button>
    <label v-if="(label && !hideLabel) || $slots.default" :for="id" class="cursor-pointer select-none">
      <span class="block text-sm font-medium text-fg"><slot>{{ label }}</slot></span>
      <span v-if="description" class="block text-xs text-fg-muted">{{ description }}</span>
    </label>
  </div>
</template>
