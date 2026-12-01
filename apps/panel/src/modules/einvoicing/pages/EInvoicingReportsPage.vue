<script setup lang="ts">
import { Download } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import BarChart from '@/components/BarChart.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { downloadFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { bogotaIso, daysAgoIso, shortDay } from '@/modules/reports/api';
import { einvoicingApi, formatCents, type EInvoicingReport } from '../api';

const from = ref(daysAgoIso(29));
const to = ref(bogotaIso());
const report = ref<EInvoicingReport | null>(null);
const failed = ref(false);

async function load() {
  if (from.value > to.value) return toast.error('La fecha inicial debe ser anterior a la final');
  report.value = null;
  failed.value = false;
  try {
    report.value = await einvoicingApi.report(from.value, to.value);
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar el reporte de facturación');
  }
}
watch([from, to], load);
onMounted(load);

const kpis = computed(() => {
  const r = report.value;
  if (!r) return [];
  return [
    { label: 'Facturado', value: formatCents(r.invoicedTotal), hint: `${r.documents} documento(s)` },
    { label: 'IVA generado', value: formatCents(r.ivaTotal) },
    { label: 'Impuesto al consumo', value: formatCents(r.incTotal) },
    { label: 'Notas crédito', value: formatCents(r.creditNotesTotal), tone: 'text-danger' },
    { label: 'Notas débito', value: formatCents(r.debitNotesTotal) },
    { label: 'Rechazos DIAN', value: String(r.rejected), tone: r.rejected ? 'text-danger' : '' },
  ];
});
const chart = computed(() => (report.value?.byDay ?? []).map((d) => ({ label: shortDay(d.date), value: d.total })));
const taxName = (t: EInvoicingReport['byTax'][number]) => (t.scheme === 'INC' || t.scheme === '04' ? `INC ${t.rate} %` : t.rate ? `IVA ${t.rate} %` : 'Exento / excluido');

const exporting = ref(false);
async function exportXlsx() {
  exporting.value = true;
  try {
    await downloadFile('/einvoicing/reports/export', `facturacion-${from.value}-${to.value}.xlsx`, { from: from.value, to: to.value });
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  } finally {
    exporting.value = false;
  }
}
const presets = [
  { l: 'Este mes', f: () => `${bogotaIso().slice(0, 8)}01` },
  { l: '30 días', f: () => daysAgoIso(29) },
  { l: '90 días', f: () => daysAgoIso(89) },
];
</script>

<template>
  <div>
    <PageHeader title="Reportes de facturación" description="Lo facturado ante la DIAN en el periodo, con impuestos y notas. Útil para tu declaración de IVA." />
    <div class="mb-5 flex flex-wrap items-end gap-2">
      <div class="flex gap-1">
        <Button v-for="p in presets" :key="p.l" size="sm" :variant="from === p.f() && to === bogotaIso() ? 'secondary' : 'ghost'" @click="(from = p.f()), (to = bogotaIso())">{{ p.l }}</Button>
      </div>
      <Input v-model="from" type="date" aria-label="Desde" class="w-40" />
      <Input v-model="to" type="date" aria-label="Hasta" class="w-40" />
      <Button variant="outline" size="sm" class="ml-auto" :loading="exporting" @click="exportXlsx"><Download class="h-4 w-4" /> Exportar a Excel</Button>
    </div>

    <Alert v-if="failed" variant="danger" title="No pudimos cargar el reporte"><Button variant="link" size="sm" @click="load">Reintentar</Button></Alert>
    <div v-else-if="!report" class="grid grid-cols-2 gap-3 lg:grid-cols-3"><Skeleton v-for="i in 6" :key="i" class="h-20" /></div>
    <template v-else>
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Card v-for="k in kpis" :key="k.label">
          <p class="text-xs text-fg-muted">{{ k.label }}</p>
          <p :class="['mt-1 text-xl font-semibold tabular-nums', k.tone]">{{ k.value }}</p>
          <p v-if="k.hint" class="text-xs text-fg-muted">{{ k.hint }}</p>
        </Card>
      </div>
      <div class="grid items-start gap-6 lg:grid-cols-3">
        <Card title="Facturado por día" class="lg:col-span-2">
          <BarChart v-if="chart.length" :data="chart" :format="formatCents" label="Total facturado por día" />
          <p v-else class="text-sm text-fg-muted">Sin facturas en el periodo.</p>
        </Card>
        <Card title="Por impuesto" :padded="false">
          <p v-if="!report.byTax.length" class="px-5 py-6 text-sm text-fg-muted">Sin impuestos en el periodo.</p>
          <Table v-else caption="Impuestos del periodo" class="mt-4">
            <thead>
              <tr><th>Tarifa</th><th class="text-right">Base</th><th class="text-right">Impuesto</th></tr>
            </thead>
            <tbody>
              <tr v-for="t in report.byTax" :key="`${t.scheme}-${t.rate}`">
                <td>{{ taxName(t) }}</td>
                <td class="text-right tabular-nums">{{ formatCents(t.base) }}</td>
                <td class="text-right tabular-nums">{{ formatCents(t.tax) }}</td>
              </tr>
            </tbody>
          </Table>
        </Card>
      </div>
    </template>
  </div>
</template>
