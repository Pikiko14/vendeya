<script setup lang="ts">
import { AGING_BUCKETS, formatCOP } from '@vendeya/shared';
import { computed } from 'vue';
import Table from '@/components/ui/Table.vue';
import type { AgingReport } from '../api';

/** Antigüedad de las cuentas por pagar por proveedor: por vencer, 0–30, 31–60, 61–90 y más de 90 días. */
const props = defineProps<{ report: AgingReport }>();
const buckets = computed(() => (props.report.buckets?.length ? props.report.buckets : Object.entries(AGING_BUCKETS).map(([key, label]) => ({ key, label }))));
const n = (v: unknown) => (typeof v === 'number' ? v : 0);
</script>

<template>
  <p v-if="!report.rows.length" class="p-5 text-sm text-fg-muted">No le debes nada a ningún proveedor a esta fecha.</p>
  <Table v-else caption="Antigüedad de cuentas por pagar" data-testid="aging-table">
    <thead>
      <tr>
        <th>Proveedor</th>
        <th v-for="b in buckets" :key="b.key" class="text-right">{{ b.label }}</th>
        <th class="text-right">Total</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="r in report.rows" :key="r.thirdPartyId" :data-testid="`aging-row-${r.thirdPartyId}`">
        <td class="font-medium">
          <RouterLink :to="{ name: 'purchases-supplier', params: { thirdPartyId: r.thirdPartyId } }" class="hover:underline">{{ r.supplier }}</RouterLink>
          <span class="block text-xs font-normal text-fg-muted">{{ r.document }} · {{ r.invoices }} factura{{ r.invoices === 1 ? '' : 's' }}</span>
        </td>
        <td v-for="b in buckets" :key="b.key" :class="['text-right tabular-nums', n(r[b.key]) && b.key !== 'notDue' && b.key !== 'd0_30' ? 'text-danger' : '']">{{ n(r[b.key]) ? formatCOP(n(r[b.key])) : '—' }}</td>
        <td class="text-right font-semibold tabular-nums">{{ formatCOP(r.total) }}</td>
      </tr>
    </tbody>
    <tfoot>
      <tr class="font-semibold" data-testid="aging-totals">
        <td class="px-4 py-3">Total</td>
        <td v-for="b in buckets" :key="b.key" class="px-4 py-3 text-right tabular-nums">{{ formatCOP(n(report.totals[b.key])) }}</td>
        <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(n(report.totals.total)) }}</td>
      </tr>
    </tfoot>
  </Table>
</template>
