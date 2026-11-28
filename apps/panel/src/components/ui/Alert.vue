<script setup lang="ts">
import { computed, type Component } from 'vue';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

type Variant = 'info' | 'success' | 'warning' | 'danger';
const props = withDefaults(defineProps<{ variant?: Variant; title?: string; icon?: Component; class?: string }>(), { variant: 'info' });

const styles: Record<Variant, string> = {
  info: 'border-primary/20 bg-primary/5 text-fg [&_svg.alert-icon]:text-primary',
  success: 'border-success/25 bg-success/5 text-fg [&_svg.alert-icon]:text-success',
  warning: 'border-warning/30 bg-warning/5 text-fg [&_svg.alert-icon]:text-warning',
  danger: 'border-danger/25 bg-danger/5 text-fg [&_svg.alert-icon]:text-danger',
};
const defaults: Record<Variant, Component> = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle };
const iconCmp = computed(() => props.icon ?? defaults[props.variant]);
</script>

<template>
  <div :role="variant === 'danger' ? 'alert' : 'status'" :class="cn('flex gap-3 rounded-xl border p-3.5 text-sm', styles[variant], props.class)">
    <component :is="iconCmp" class="alert-icon mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p v-if="title" class="font-medium">{{ title }}</p>
      <div :class="title ? 'mt-0.5 text-fg-muted' : ''"><slot /></div>
    </div>
    <div v-if="$slots.action" class="shrink-0 self-center"><slot name="action" /></div>
  </div>
</template>
