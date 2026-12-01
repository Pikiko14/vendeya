<script setup lang="ts">
import { CheckCircle2, PencilLine, Search } from 'lucide-vue-next';
import { computed } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import { formatCents } from '../api';
import type { InvoiceSummary, SummaryDiff } from '../manualInvoice';

/**
 * Resumen de la factura. Muestra el estimado local (motor compartido, instantáneo) o, si está al día,
 * la vista previa del servidor, que es la fuente de verdad para emitir.
 */
const props = defineProps<{
  summary: InvoiceSummary | null;
  source: 'estimate' | 'server';
  diffs?: SummaryDiff[];
  skipped?: number;
  /** Factura manual: mostrar el estado vacío con accesos para agregar líneas. */
  manual?: boolean;
}>();
defineEmits<{ addProduct: []; freeLine: [] }>();

const announce = computed(() => (props.summary ? `${props.source === 'server' ? 'Total de la vista previa' : 'Total estimado'}: ${formatCents(props.summary.payable)}` : ''));
</script>

<template>
  <div>
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announce }}</p>

    <div v-if="!summary" class="rounded-lg border border-dashed border-border p-4 text-center">
      <p class="text-sm font-medium">Tu factura está vacía</p>
      <p class="mt-1 text-sm text-fg-muted">
        {{ manual ? 'Busca un producto del catálogo, escanea su código o escribe una línea libre. Verás el total al instante.' : 'Completa las líneas para ver el total.' }}
      </p>
      <div v-if="manual" class="mt-3 flex flex-wrap justify-center gap-2">
        <Button size="sm" @click="$emit('addProduct')"><Search class="h-4 w-4" /> Agregar producto</Button>
        <Button size="sm" variant="outline" @click="$emit('freeLine')"><PencilLine class="h-4 w-4" /> Línea libre</Button>
      </div>
    </div>

    <template v-else>
      <div class="mb-2 flex items-center justify-between gap-2">
        <Badge v-if="source === 'estimate'" variant="warning" dot>Estimado</Badge>
        <Badge v-else variant="success" dot>Vista previa del servidor</Badge>
        <span v-if="skipped" class="text-xs text-fg-muted">{{ skipped }} línea{{ skipped === 1 ? '' : 's' }} incompleta{{ skipped === 1 ? '' : 's' }} sin contar</span>
      </div>
      <dl class="space-y-1.5 text-sm">
        <div class="flex justify-between gap-3"><dt class="text-fg-muted">Productos (imp. incluido)</dt><dd class="tabular-nums">{{ formatCents(summary.gross) }}</dd></div>
        <div v-if="summary.discounts" class="flex justify-between gap-3"><dt class="text-fg-muted">Descuentos</dt><dd class="tabular-nums text-success">−{{ formatCents(summary.discounts) }}</dd></div>
        <div class="flex justify-between gap-3 border-t border-border pt-1.5"><dt class="text-fg-muted">Subtotal sin impuestos</dt><dd class="tabular-nums">{{ formatCents(summary.lineExtension) }}</dd></div>
        <div v-for="t in summary.taxes" :key="t.id" class="flex justify-between gap-3">
          <dt class="text-fg-muted">{{ t.label }} <span class="text-xs">sobre {{ formatCents(t.base) }}</span></dt>
          <dd class="tabular-nums">{{ formatCents(t.amount) }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 border-t border-border pt-2">
          <dt class="text-base font-semibold">{{ source === 'server' ? 'Total a pagar' : 'Total estimado' }}</dt>
          <dd class="text-lg font-semibold tabular-nums">{{ formatCents(summary.payable) }}</dd>
        </div>
        <template v-if="summary.withholdings.length">
          <div class="pt-2 text-xs font-medium uppercase tracking-wide text-fg-muted">Retenciones (informativas)</div>
          <div v-for="w in summary.withholdings" :key="w.id" class="flex justify-between gap-3 text-fg-muted">
            <dt>{{ w.label }} {{ w.detail }} <span class="text-xs">sobre {{ formatCents(w.base) }}</span></dt>
            <dd class="tabular-nums">−{{ formatCents(w.amount) }}</dd>
          </div>
          <div class="flex justify-between gap-3 font-medium">
            <dt>Neto si el cliente retiene</dt>
            <dd class="tabular-nums">{{ formatCents(summary.netAfterWithholdings) }}</dd>
          </div>
        </template>
      </dl>
      <p v-if="source === 'estimate'" class="mt-3 text-xs text-fg-muted">Calculado en tu navegador con las mismas reglas del servidor. Pide la vista previa para confirmar antes de emitir.</p>

      <template v-if="source === 'server' && diffs">
        <p v-if="!diffs.length" class="mt-3 flex items-center gap-1.5 text-xs text-success"><CheckCircle2 class="h-3.5 w-3.5" aria-hidden="true" /> Coincide al centavo con el estimado.</p>
        <Alert v-else variant="warning" class="mt-3" title="El servidor calculó distinto al estimado">
          <ul class="space-y-0.5 text-xs">
            <li v-for="d in diffs" :key="d.label">{{ d.label }}: estimado {{ formatCents(d.estimate) }} → servidor <strong>{{ formatCents(d.server) }}</strong></li>
          </ul>
          <p class="mt-1 text-xs">Se emitirá con los valores del servidor.</p>
        </Alert>
      </template>
    </template>
  </div>
</template>
