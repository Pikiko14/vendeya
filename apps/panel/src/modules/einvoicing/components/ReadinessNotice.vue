<script setup lang="ts">
import { AlertTriangle, ArrowRight, ChevronDown } from 'lucide-vue-next';
import { computed, ref, useId } from 'vue';
import { readinessSteps } from '../manualInvoice';

/** Aviso compacto (una línea, desplegable) con los pasos que faltan para emitir y su pantalla exacta. */
const props = defineProps<{ issues: string[] }>();
const open = ref(false);
const panelId = useId();
const steps = computed(() => {
  const list = readinessSteps(props.issues);
  return list.length ? list : readinessSteps(['Completa la habilitación ante la DIAN.']);
});
</script>

<template>
  <div class="rounded-lg border border-warning/30 bg-warning/5 text-sm" role="region" aria-label="La facturación aún no está lista">
    <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left" :aria-expanded="open" :aria-controls="panelId" @click="open = !open">
      <AlertTriangle class="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate">
        <span class="font-medium">La facturación aún no está lista</span>
        <span class="text-fg-muted"> · {{ steps.length }} paso{{ steps.length === 1 ? '' : 's' }} pendiente{{ steps.length === 1 ? '' : 's' }}. Puedes armar la factura, pero no emitirla.</span>
      </span>
      <span class="shrink-0 text-xs font-medium text-primary">{{ open ? 'Ocultar' : 'Ver qué falta' }}</span>
      <ChevronDown :class="['h-4 w-4 shrink-0 text-fg-muted transition-transform', open && 'rotate-180']" aria-hidden="true" />
    </button>
    <ol v-show="open" :id="panelId" class="space-y-1.5 border-t border-warning/20 px-3 py-2.5">
      <li v-for="(s, i) in steps" :key="i" class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span class="min-w-0 flex-1">{{ i + 1 }}. {{ s.text }}</span>
        <RouterLink :to="s.to" class="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">{{ s.label }} <ArrowRight class="h-3 w-3" aria-hidden="true" /></RouterLink>
      </li>
    </ol>
  </div>
</template>
