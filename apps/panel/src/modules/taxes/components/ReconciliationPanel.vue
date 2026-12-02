<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-vue-next';
import { computed } from 'vue';
import Card from '@/components/ui/Card.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import type { DocumentDifference, ExcludedItem, Gaps } from '../api';
import { useTaxesStore } from '../store';
import TaxLink from './TaxLink.vue';

/**
 * Conciliación con el libro: si la liquidación cuadra con la contabilidad, qué se dejó por fuera (IVA sin soporte
 * válido, con cómo arreglarlo), qué falta por contabilizar y diferencias entre el comprobante y el documento.
 */
const props = defineProps<{
  balanced: boolean;
  complete: boolean;
  messages: string[];
  gaps: Gaps;
  documentDifferences: DocumentDifference[];
  /** Filas libro vs. liquidación. */
  rows: { key: string; friendly: string; technical: string; ledger: number; liquidation: number }[];
  excluded?: ExcludedItem[];
}>();
const store = useTaxesStore();
const pendingCount = computed(() => (props.gaps.pendingPostings ?? 0) + (props.gaps.unpostedSalesDocuments ?? 0) + (props.gaps.unpostedPurchases ?? 0));
const excludedTotal = computed(() => (props.excluded ?? []).reduce((s, e) => s + e.amount, 0));
</script>

<template>
  <Card data-testid="reconciliation">
    <template #header>
      <div class="flex items-center gap-2">
        <h2 class="text-base font-semibold">{{ store.term('¿Cuadra con tu contabilidad?', 'Conciliación con el libro') }}</h2>
        <HelpTip title="Conciliación" text="Comparamos el borrador con lo que está en tu contabilidad. Si algo no cuadra, te decimos por qué y cómo arreglarlo antes de presentar." />
      </div>
    </template>

    <p v-if="complete" class="flex items-start gap-2 rounded-lg bg-success/5 p-3 text-sm" data-testid="recon-ok">
      <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> Todo cuadra: el borrador coincide con tu contabilidad y no hay nada pendiente.
    </p>
    <p v-else-if="balanced" class="flex items-start gap-2 rounded-lg bg-primary/5 p-3 text-sm" data-testid="recon-explained">
      <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> Cuadra con tu contabilidad; revisa lo que te mostramos abajo.
    </p>
    <p v-else class="flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-sm" data-testid="recon-unbalanced">
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" /> Hay diferencias sin explicar con tu contabilidad. Revísalas con tu contador antes de presentar.
    </p>

    <ul v-if="messages.length" class="mt-3 space-y-1 text-sm" data-testid="recon-messages">
      <li v-for="(m, i) in messages" :key="i" class="flex gap-2"><span aria-hidden="true">•</span><span>{{ m }}</span></li>
    </ul>

    <div class="mt-4 overflow-x-auto">
      <table class="w-full min-w-[24rem] text-sm">
        <caption class="sr-only">Contabilidad frente al borrador</caption>
        <thead class="text-left text-xs text-fg-muted">
          <tr>
            <th scope="col" class="py-1 pr-2 font-medium">Concepto</th>
            <th scope="col" class="py-1 pr-2 text-right font-medium">{{ store.term('En tu contabilidad', 'Libro') }}</th>
            <th scope="col" class="py-1 pr-2 text-right font-medium">{{ store.term('En el borrador', 'Liquidación') }}</th>
            <th scope="col" class="py-1 text-right font-medium">Diferencia</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          <tr v-for="r in rows" :key="r.key">
            <th scope="row" class="py-1.5 pr-2 text-left font-normal">{{ store.term(r.friendly, r.technical) }}</th>
            <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(r.ledger) }}</td>
            <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(r.liquidation) }}</td>
            <td :class="['py-1.5 text-right tabular-nums', r.ledger !== r.liquidation ? 'text-warning' : 'text-fg-muted']">{{ formatCOP(r.ledger - r.liquidation) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <section v-if="excluded?.length" class="mt-5" aria-labelledby="recon-excluded" data-testid="recon-excluded">
      <h3 id="recon-excluded" class="text-sm font-semibold">{{ store.term('IVA de compras que no puedes descontar', 'IVA descontable excluido por soporte') }} · {{ formatCOP(excludedTotal) }}</h3>
      <p class="mt-1 text-xs text-fg-muted">
        Para descontar el IVA de una compra necesitas un soporte válido: proveedor con NIT y número de factura o CUFE (o documento soporte aceptado). En caja menor: proveedor con NIT y la
        foto o el PDF del recibo. <strong>Cómo arreglarlo:</strong> abre la compra, completa el NIT del proveedor y el número de la factura (o adjunta el soporte) y vuelve a esta página.
      </p>
      <ul class="mt-2 divide-y divide-border rounded-lg border border-border">
        <li v-for="e in excluded" :key="e.voucherId" class="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0">
            <p class="font-medium">{{ e.description }}<span v-if="e.thirdPartyName" class="font-normal text-fg-muted"> · {{ e.thirdPartyName }}</span></p>
            <p class="text-xs text-fg-muted">{{ accountingDay(e.date) }} · <TaxLink :to="e.links?.voucher">{{ e.voucher }}</TaxLink></p>
            <p class="mt-1 text-xs text-warning">{{ e.reason }}</p>
          </div>
          <div class="flex shrink-0 flex-col items-start gap-1 sm:items-end">
            <span class="tabular-nums">{{ formatCOP(e.amount) }}</span>
            <TaxLink v-if="e.links?.source" :to="e.links.source" :label="`Corregir el soporte de ${e.description}`"><span class="text-xs">Corregir el soporte</span></TaxLink>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="pendingCount" class="mt-5 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm" data-testid="recon-pending">
      <h3 class="font-semibold">Falta contabilizar</h3>
      <ul class="mt-1 space-y-0.5 text-fg-muted">
        <li v-if="gaps.pendingPostings">{{ gaps.pendingPostings }} movimiento{{ gaps.pendingPostings === 1 ? '' : 's' }} pendiente{{ gaps.pendingPostings === 1 ? '' : 's' }} por contabilizar.</li>
        <li v-if="gaps.unpostedSalesDocuments">{{ gaps.unpostedSalesDocuments }} factura{{ gaps.unpostedSalesDocuments === 1 ? '' : 's' }} electrónica{{ gaps.unpostedSalesDocuments === 1 ? '' : 's' }} sin contabilizar.</li>
        <li v-if="gaps.unpostedPurchases">{{ gaps.unpostedPurchases }} compra{{ gaps.unpostedPurchases === 1 ? '' : 's' }} sin contabilizar.</li>
      </ul>
      <RouterLink :to="{ name: 'accounting-pending' }" class="mt-2 inline-block font-medium text-primary hover:underline">Revisar pendientes</RouterLink>
    </section>

    <section v-if="documentDifferences.length" class="mt-5" aria-labelledby="recon-diffs" data-testid="recon-diffs">
      <h3 id="recon-diffs" class="text-sm font-semibold">{{ store.term('El documento y la contabilidad no coinciden', 'Diferencias comprobante vs. documento') }}</h3>
      <ul class="mt-2 divide-y divide-border rounded-lg border border-border">
        <li v-for="d in documentDifferences" :key="d.voucherId" class="grid gap-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
          <div class="min-w-0">
            <p class="font-medium">{{ d.description }}</p>
            <p class="text-xs text-fg-muted">
              <TaxLink :to="d.links?.voucher">{{ d.voucher }}</TaxLink>
              <template v-if="d.links?.source"> · <TaxLink :to="d.links.source">Ver documento</TaxLink></template>
            </p>
          </div>
          <p class="text-xs tabular-nums sm:text-right">Documento {{ formatCOP(d.document) }} · Contabilidad {{ formatCOP(d.ledger) }} · <span class="text-warning">Diferencia {{ formatCOP(d.difference) }}</span></p>
        </li>
      </ul>
    </section>
  </Card>
</template>
