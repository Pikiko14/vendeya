<script setup lang="ts">
import { cn } from '@/lib/utils';

defineOptions({ inheritAttrs: false });
const model = defineModel<string | null | undefined>();
const props = defineProps<{ invalid?: boolean; class?: string; rows?: number }>();
</script>

<template>
  <textarea
    v-bind="$attrs"
    :rows="rows ?? 3"
    :value="model ?? ''"
    :aria-invalid="invalid || undefined"
    :class="
      cn(
        'w-full rounded-lg border bg-surface px-3 py-2 text-sm text-fg shadow-sm placeholder:text-fg-muted/70',
        'focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/60 disabled:opacity-60',
        invalid ? 'border-danger' : 'border-border',
        props.class,
      )
    "
    @input="model = ($event.target as HTMLTextAreaElement).value"
  />
</template>
