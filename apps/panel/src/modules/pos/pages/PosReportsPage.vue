<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Download } from 'lucide-vue-next';
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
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
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { bogotaIso, daysAgoIso } from '@/modules/reports/api';
import { diffText, diffTone, hourSeries, methodTotals, posApi, reportKpis, type PosReport } from '../api';

const from = ref(daysAgoIso(6));
const to = ref(bogotaIso());
const report = shallowRef<PosReport | null>(null);
const failed = ref(false);

async function load() {
  if (from.value > to.value) return toast.error('La fecha inicial debe ser anterior a la final');
  report.value = null;
  failed.value = false;
  try {
    report.value = await posApi.report({ from: from.value, to: to.value });
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar el reporte del punto de venta');
  }
}
watch([from, to], load);
onMounted(load);

const kpis = computed(() => {
  if (!report.value) return [];
  const k = reportKpis(report.value);
  return [
    { label: 'Ventas', value: formatCOP(k.total) },
    { label: 'Tiquetes', value: k.salesCount.toLocaleString('es-CO') },
    { label: 'Tiquete promedio', value: formatCOP(k.avgTicket) },
    { label: 'Diferencias de caja', value: diffText(k.cashDifference), tone: diffTone(k.cashDifference) },
  ];
});
const hours = computed(() => hourSeries(report.value?.byHour));
const methods = computed(() => methodTotals(report.value?.byMethod));
const methodsTotal = computed(() => methods.value.reduce((s, m) => s + m.total, 0) || 1);
const registers = computed(() => (report.value?.byRegister ?? []).map((r) => ({ ...r, label: r.registerName ?? r.name ?? 'Caja', count: r.salesCount ?? r.sales ?? 0 })));
const cashiers = computed(() => (report.value?.byCashier ?? []).map((r) => ({ ...r, label: r.cashierName ?? r.name ?? 'Cajero', count: r.salesCount ?? r.sales ?? 0 })));

const exporting = ref(false);
async function exportXlsx() {
  exporting.value = true;
  try {
    await downloadFile('/pos/reports/export', `punto-de-venta-${from.value}-${to.value}.xlsx`, { from: from.value, to: to.value });
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  } finally {
    exporting.value = false;
  }
}
const presets = [
  { l: 'Hoy', f: () => bogotaIso() },
  { l: '7 días', f: () => daysAgoIso(6) },
  { l: 'Este mes', f: () => `${bogotaIso().slice(0, 8)}01` },
];
</script>

<template>
  <div>
    <PageHeader title="Reportes del punto de venta" description="Ventas de mostrador por caja, cajero, medio de pago y hora del día, con las diferencias de los arqueos." />
    <div class="mb-5 flex flex-wrap items-end gap-2">
      <div class="flex gap-1">
        <Button v-for="p in presets" :key="p.l" size="sm" :variant="from === p.f() && to === bogotaIso() ? 'secondary' : 'ghost'" @click="(from = p.f()), (to = bogotaIso())">{{ p.l }}</Button>
      </div>
      <Input v-model="from" type="date" aria-label="Desde" class="w-40" />
      <Input v-model="to" type="date" aria-label="Hasta" class="w-40" />
      <Button variant="outline" size="sm" class="ml-auto" :loading="exporting" @click="exportXlsx"><Download class="h-4 w-4" /> Exportar a Excel</Button>
    </div>

    <Alert v-if="failed" variant="danger" title="No pudimos cargar el reporte"><Button variant="link" size="sm" @click="load">Reintentar</Button></Alert>
    <div v-else-if="!report" class="grid grid-cols-2 gap-3 lg:grid-cols-4"><Skeleton v-for="i in 4" :key="i" class="h-20" /></div>
    <template v-else>
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card v-for="k in kpis" :key="k.label">
          <p class="text-xs text-fg-muted">{{ k.label }}</p>
          <p :class="cn('mt-1 text-xl font-semibold tabular-nums', k.tone)">{{ k.value }}</p>
        </Card>
      </div>

      <div class="mb-6 grid items-start gap-6 lg:grid-cols-3">
        <Card title="Ventas por hora del día" class="lg:col-span-2">
          <BarChart v-if="hours.length" :data="hours" :format="formatCOP" label="Ventas por hora del día" />
          <p v-else class="text-sm text-fg-muted">Sin ventas en el periodo.</p>
        </Card>
        <Card title="Por medio de pago">
          <p v-if="!methods.length" class="text-sm text-fg-muted">Sin pagos en el periodo.</p>
          <ul v-else class="space-y-3">
            <li v-for="m in methods" :key="m.method">
              <div class="mb-1 flex justify-between text-sm"><span class="font-medium">{{ m.label }}</span><span class="tabular-nums text-fg-muted">{{ formatCOP(m.total) }}</span></div>
              <div class="h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary" :style="{ width: `${Math.round((m.total / methodsTotal) * 100)}%` }" /></div>
            </li>
          </ul>
        </Card>
      </div>

      <div class="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Por caja" :padded="false">
          <p v-if="!registers.length" class="px-5 py-6 text-sm text-fg-muted">Sin ventas en el periodo.</p>
          <Table v-else caption="Ventas por caja" class="mt-4">
            <thead>
              <tr><th>Caja</th><th class="text-right">Tiquetes</th><th class="text-right">Ventas</th><th class="text-right">Diferencia</th></tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in registers" :key="r.registerId ?? r.id ?? i">
                <td>{{ r.label }}</td>
                <td class="text-right tabular-nums">{{ r.count }}</td>
                <td class="text-right tabular-nums">{{ formatCOP(r.total) }}</td>
                <td :class="cn('text-right tabular-nums', diffTone(r.cashDifference))">{{ r.cashDifference === undefined ? '—' : diffText(r.cashDifference) }}</td>
              </tr>
            </tbody>
          </Table>
        </Card>
        <Card title="Por cajero" :padded="false">
          <p v-if="!cashiers.length" class="px-5 py-6 text-sm text-fg-muted">Sin ventas en el periodo.</p>
          <Table v-else caption="Ventas por cajero" class="mt-4">
            <thead>
              <tr><th>Cajero</th><th class="text-right">Tiquetes</th><th class="text-right">Ventas</th><th class="text-right">Diferencia</th></tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in cashiers" :key="r.cashierId ?? r.id ?? i">
                <td>{{ r.label }}</td>
                <td class="text-right tabular-nums">{{ r.count }}</td>
                <td class="text-right tabular-nums">{{ formatCOP(r.total) }}</td>
                <td :class="cn('text-right tabular-nums', diffTone(r.cashDifference))">{{ r.cashDifference === undefined ? '—' : diffText(r.cashDifference) }}</td>
              </tr>
            </tbody>
          </Table>
        </Card>
      </div>
    </template>
  </div>
</template>
