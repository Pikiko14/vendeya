<script setup lang="ts">
import type { TaxSubtotal, WithholdingResult } from '@vendeya/shared';
import { formatCents } from '../api';

/** Bloque de totales de un documento (centavos). Las retenciones son informativas. */
defineProps<{
  lineExtension: number;
  taxSubtotals: TaxSubtotal[];
  taxTotal: number;
  payable: number;
  withholdings?: WithholdingResult[];
  withholdingTotal?: number;
  netAfterWithholdings?: number;
  estimate?: boolean;
}>();

const taxName = (t: TaxSubtotal) => (t.scheme === 'INC' ? `INC ${t.rate} %` : t.rate ? `IVA ${t.rate} %` : 'IVA exento (0 %)');
const whName: Record<WithholdingResult['scheme'], string> = { RETEFUENTE: 'Retención en la fuente', RETEIVA: 'ReteIVA', RETEICA: 'ReteICA' };
</script>

<template>
  <dl class="space-y-1.5 text-sm">
    <div class="flex justify-between"><dt class="text-fg-muted">Subtotal sin impuestos</dt><dd class="tabular-nums">{{ formatCents(lineExtension) }}</dd></div>
    <div v-for="t in taxSubtotals" :key="`${t.scheme}-${t.rate}`" class="flex justify-between">
      <dt class="text-fg-muted">{{ taxName(t) }} <span class="text-xs">sobre {{ formatCents(t.base) }}</span></dt>
      <dd class="tabular-nums">{{ formatCents(t.tax) }}</dd>
    </div>
    <div v-if="!taxSubtotals.length && taxTotal" class="flex justify-between"><dt class="text-fg-muted">Impuestos</dt><dd class="tabular-nums">{{ formatCents(taxTotal) }}</dd></div>
    <div class="flex justify-between border-t border-border pt-2 text-base font-semibold">
      <dt>{{ estimate ? 'Total estimado' : 'Total a pagar' }}</dt>
      <dd class="tabular-nums">{{ formatCents(payable) }}</dd>
    </div>
    <template v-if="withholdings?.length">
      <div class="pt-2 text-xs font-medium uppercase tracking-wide text-fg-muted">Retenciones (informativas)</div>
      <div v-for="w in withholdings" :key="w.scheme" class="flex justify-between text-fg-muted">
        <dt>{{ whName[w.scheme] }} {{ w.rateLabel }} <span class="text-xs">sobre {{ formatCents(w.base) }}</span></dt>
        <dd class="tabular-nums">−{{ formatCents(w.amount) }}</dd>
      </div>
      <div v-if="netAfterWithholdings !== undefined" class="flex justify-between font-medium">
        <dt>Neto si el comprador retiene</dt>
        <dd class="tabular-nums">{{ formatCents(netAfterWithholdings) }}</dd>
      </div>
      <p class="text-xs text-fg-muted">Las retenciones las practica tu cliente al pagar; no cambian el total de la factura.</p>
    </template>
  </dl>
</template>
