<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

const props = defineProps<{ class?: string; label?: string }>();
</script>

<template>
  <span role="status" class="inline-flex items-center gap-2 text-fg-muted">
    <Loader2 :class="cn('h-5 w-5 animate-spin', props.class)" aria-hidden="true" />
    <span :class="label ? 'text-sm' : 'sr-only'">{{ label ?? 'Cargando…' }}</span>
  </span>
</template>
