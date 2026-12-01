<script setup lang="ts">
import { EDOC_STATUS_LABELS, type EDocStatus } from '@vendeya/shared';
import { Check, Loader2, X } from 'lucide-vue-next';
import { computed } from 'vue';
import { cn } from '@/lib/utils';

/** Progreso de envío a la DIAN: En cola → Enviada → Aceptada (o Rechazada). */
const props = defineProps<{ status: EDocStatus | string }>();

const order = ['QUEUED', 'SENT', 'ACCEPTED'] as const;
const rejected = computed(() => props.status === 'REJECTED');
const idx = computed(() => (rejected.value ? 2 : Math.max(0, order.indexOf(props.status as (typeof order)[number]))));
const steps = computed(() =>
  order.map((s, i) => ({
    key: s,
    label: s === 'ACCEPTED' && rejected.value ? EDOC_STATUS_LABELS.REJECTED : EDOC_STATUS_LABELS[s],
    state: rejected.value && i === 2 ? 'error' : i < idx.value || props.status === 'ACCEPTED' ? 'done' : i === idx.value ? 'current' : 'todo',
  })),
);
</script>

<template>
  <ol class="flex items-center gap-2" :aria-label="`Estado del envío a la DIAN: ${EDOC_STATUS_LABELS[status as EDocStatus] ?? status}`">
    <li v-for="(s, i) in steps" :key="s.key" class="flex min-w-0 flex-1 items-center gap-2">
      <span
        :class="
          cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs',
            s.state === 'done' && 'border-success bg-success text-white',
            s.state === 'current' && 'border-primary text-primary',
            s.state === 'error' && 'border-danger bg-danger text-white',
            s.state === 'todo' && 'border-border text-fg-muted',
          )
        "
        :aria-current="s.state === 'current' ? 'step' : undefined"
      >
        <Check v-if="s.state === 'done'" class="h-4 w-4" aria-hidden="true" />
        <X v-else-if="s.state === 'error'" class="h-4 w-4" aria-hidden="true" />
        <Loader2 v-else-if="s.state === 'current'" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <span v-else aria-hidden="true">{{ i + 1 }}</span>
      </span>
      <span :class="cn('truncate text-sm', s.state === 'todo' ? 'text-fg-muted' : s.state === 'error' ? 'font-medium text-danger' : 'font-medium text-fg')">{{ s.label }}</span>
      <span v-if="i < steps.length - 1" class="hidden h-px flex-1 bg-border sm:block" aria-hidden="true" />
    </li>
  </ol>
</template>
