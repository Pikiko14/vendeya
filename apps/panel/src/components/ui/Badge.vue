<script setup lang="ts">
import { cn } from '@/lib/utils';

type Variant = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'outline';
const props = withDefaults(defineProps<{ variant?: Variant; class?: string; dot?: boolean }>(), { variant: 'default' });

const variants: Record<Variant, string> = {
  default: 'bg-muted text-fg-muted',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  outline: 'border border-border text-fg-muted',
};
</script>

<template>
  <span :class="cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', variants[variant], props.class)">
    <span v-if="dot" class="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
    <slot />
  </span>
</template>
