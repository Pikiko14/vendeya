<script setup lang="ts">
import { formatCOP, formatDate } from '@vendeya/shared';
import { Download, PackageX, Warehouse } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import BarChart from '@/components/BarChart.vue';
import FunnelChart from '@/components/FunnelChart.vue';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { downloadFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { CHANNEL_LABELS } from '@/modules/orders/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { daysAgoIso, bogotaIso, reportsApi, shortDay, type SalesDay, type SalesDimension, type SalesGroup } from './api';

const auth = useAuthStore();
const tab = ref<'sales' | 'inventory' | 'catalog' | 'campaigns'>('sales');
const from = ref(daysAgoIso(29));
const to = ref(bogotaIso());
const by = ref<SalesDimension>('TOTAL');
const days = ref<SalesDay[] | null>(null);
const groups = ref<SalesGroup[] | null>(null);

async function loadSales() {
  if (from.value > to.value) return toast.error('La fecha inicial debe ser anterior a la final');
  days.value = null;
  groups.value = null;
  try {
    days.value = await reportsApi.salesByDay(from.value, to.value);
    if (by.value !== 'TOTAL') groups.value = await reportsApi.salesBy(from.value, to.value, by.value);
  } catch (e) {
    notifyError(e, 'No pudimos cargar el reporte');
    days.value = [];
  }
}
watch([from, to, by], loadSales);
onMounted(loadSales);

const totals = computed(() => {
  const d = days.value ?? [];
  const revenue = d.reduce((s, x) => s + x.revenue, 0);
  const cost = d.reduce((s, x) => s + x.cost, 0);
  const orders = d.reduce((s, x) => s + x.orders, 0);
  return { revenue, cost, margin: revenue - cost, marginPct: revenue ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : 0, orders, avg: orders ? Math.round(revenue / orders) : 0 };
});
const chart = computed(() => (days.value ?? []).map((d) => ({ label: shortDay(d.date), value: d.revenue, secondary: d.cost })));
const groupLabel = (g: SalesGroup) => (by.value === 'CHANNEL' ? (CHANNEL_LABELS[g.key as keyof typeof CHANNEL_LABELS] ?? g.key) : (g.label ?? g.key));

// Inventario
const valuation = ref<Awaited<ReturnType<typeof reportsApi.valuation>> | null>(null);
const noMove = ref<Awaited<ReturnType<typeof reportsApi.noMovement>> | null>(null);
const noMoveDays = ref(30);
watch(
  [tab, noMoveDays],
  async ([t]) => {
    if (t !== 'inventory') return;
    try {
      [valuation.value, noMove.value] = await Promise.all([valuation.value ?? reportsApi.valuation(), reportsApi.noMovement(noMoveDays.value)]);
    } catch (e) {
      notifyError(e);
    }
  },
);

// Catálogo
const funnel = ref<Awaited<ReturnType<typeof reportsApi.funnel>> | null>(null);
watch([tab, from, to], async ([t]) => {
  if (t !== 'catalog') return;
  try {
    funnel.value = await reportsApi.funnel(from.value, to.value);
  } catch (e) {
    notifyError(e);
  }
});

// Campañas
const campaigns = ref<Awaited<ReturnType<typeof reportsApi.campaigns>> | null>(null);
watch(tab, async (t) => {
  if (t !== 'campaigns' || campaigns.value) return;
  try {
    campaigns.value = await reportsApi.campaigns();
  } catch (e) {
    notifyError(e);
  }
});

const exporting = ref(false);
async function exportReport(report: 'sales' | 'valuation' | 'no-movement') {
  exporting.value = true;
  try {
    await downloadFile('/reports/export', `reporte-${report}-${from.value}-${to.value}.xlsx`, { report, from: from.value, to: to.value, by: by.value });
  } catch (e) {
    notifyError(e, 'No se pudo exportar');
  } finally {
    exporting.value = false;
  }
}

const presets = [
  { l: 'Hoy', f: 0 },
  { l: '7 días', f: 6 },
  { l: '30 días', f: 29 },
  { l: '90 días', f: 89 },
];
</script>

<template>
  <div class="page-container">
    <PageHeader title="Reportes" description="Ventas con margen, inventario, embudo del catálogo y campañas. Cifras en pesos, hora de Colombia." />
    <Tabs
      v-model="tab"
      :tabs="[
        { value: 'sales', label: 'Ventas' },
        { value: 'inventory', label: 'Inventario' },
        { value: 'catalog', label: 'Catálogo' },
        { value: 'campaigns', label: 'Campañas' },
      ]"
      class="mb-5"
    />

    <div v-if="tab !== 'inventory' && tab !== 'campaigns'" class="mb-5 flex flex-wrap items-end gap-2">
      <div class="flex gap-1">
        <Button v-for="p in presets" :key="p.l" size="sm" :variant="from === daysAgoIso(p.f) && to === bogotaIso() ? 'secondary' : 'ghost'" @click="(from = daysAgoIso(p.f)), (to = bogotaIso())">{{ p.l }}</Button>
      </div>
      <Input v-model="from" type="date" aria-label="Desde" class="w-40" />
      <Input v-model="to" type="date" aria-label="Hasta" class="w-40" />
      <Select
        v-if="tab === 'sales'"
        v-model="by"
        :options="[
          { value: 'TOTAL', label: 'Por día' },
          { value: 'LOCATION', label: 'Por sede' },
          { value: 'CHANNEL', label: 'Por canal' },
          { value: 'PRODUCT', label: 'Por producto' },
          { value: 'SELLER', label: 'Por vendedor' },
        ]"
        aria-label="Agrupar por"
        class="w-40"
      />
      <Button v-if="tab === 'sales' && auth.hasRole('OWNER', 'ADMIN')" variant="outline" size="sm" class="ml-auto" :loading="exporting" @click="exportReport('sales')"><Download class="h-4 w-4" /> Exportar Excel</Button>
    </div>

    <template v-if="tab === 'sales'">
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><p class="text-xs text-fg-muted">Ventas</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(totals.revenue) }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Margen</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(totals.margin) }}</p><p class="text-xs text-fg-muted">{{ totals.marginPct.toLocaleString('es-CO') }}%</p></Card>
        <Card><p class="text-xs text-fg-muted">Pedidos</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ totals.orders.toLocaleString('es-CO') }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Ticket promedio</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(totals.avg) }}</p></Card>
      </div>
      <Card title="Ventas y costo por día">
        <Skeleton v-if="!days" class="h-48" />
        <p v-else-if="!days.length" class="py-10 text-center text-sm text-fg-muted">Sin ventas en el periodo.</p>
        <BarChart v-else :data="chart" :format="formatCOP" label="Ventas por día" secondary-label="Costo" />
        <p class="mt-2 flex items-center gap-4 text-xs text-fg-muted"><span class="inline-flex items-center gap-1"><span class="h-2 w-3 rounded-sm bg-primary" /> Ventas</span><span class="inline-flex items-center gap-1"><span class="h-2 w-3 rounded-sm bg-primary/25" /> Costo</span></p>
      </Card>
      <Card v-if="by !== 'TOTAL'" :title="`Ventas ${by === 'LOCATION' ? 'por sede' : by === 'CHANNEL' ? 'por canal' : by === 'PRODUCT' ? 'por producto' : 'por vendedor'}`" :padded="false" class="mt-6">
        <Skeleton v-if="!groups" class="m-5 h-32" />
        <p v-else-if="!groups.length" class="px-5 py-6 text-sm text-fg-muted">Sin datos.</p>
        <Table v-else caption="Ventas agrupadas" class="mt-4">
          <thead><tr><th>Nombre</th><th class="text-right">Pedidos</th><th class="text-right">Unidades</th><th class="text-right">Ventas</th><th class="text-right">Margen</th><th class="text-right">%</th></tr></thead>
          <tbody>
            <tr v-for="g in groups" :key="g.key">
              <td class="font-medium">{{ groupLabel(g) }}</td>
              <td class="text-right tabular-nums">{{ g.orders.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ g.units.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(g.revenue) }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(g.margin) }}</td>
              <td :class="['text-right tabular-nums', g.marginPct < 0 ? 'text-danger' : 'text-fg-muted']">{{ g.marginPct.toLocaleString('es-CO') }}%</td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </template>

    <div v-else-if="tab === 'inventory'" class="space-y-6">
      <Card>
        <template #header><p class="flex items-center gap-2 text-[15px] font-semibold text-fg"><Warehouse class="h-4 w-4" aria-hidden="true" /> Valorización del inventario</p></template>
        <template v-if="auth.hasRole('OWNER', 'ADMIN')" #actions><Button variant="outline" size="sm" :loading="exporting" @click="exportReport('valuation')"><Download class="h-4 w-4" /> Excel</Button></template>
        <Skeleton v-if="!valuation" class="h-32" />
        <template v-else>
          <p class="text-3xl font-semibold tabular-nums">{{ formatCOP(valuation.totalValue) }}</p>
          <p class="text-sm text-fg-muted">{{ valuation.totalUnits.toLocaleString('es-CO') }} unidades a costo promedio</p>
          <ul class="mt-4 space-y-2">
            <li v-for="l in valuation.locations" :key="l.locationId">
              <div class="mb-1 flex justify-between text-sm"><span>{{ l.name }}</span><span class="tabular-nums text-fg-muted">{{ formatCOP(l.value) }} · {{ l.units.toLocaleString('es-CO') }} u.</span></div>
              <div class="h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary" :style="{ width: `${valuation.totalValue ? (l.value / valuation.totalValue) * 100 : 0}%` }" /></div>
            </li>
          </ul>
        </template>
      </Card>
      <Card :padded="false">
        <template #header><p class="flex items-center gap-2 text-[15px] font-semibold text-fg"><PackageX class="h-4 w-4" aria-hidden="true" /> Productos sin movimiento</p></template>
        <template #actions>
          <Select v-model="noMoveDays" :options="[{ value: 30, label: '30 días' }, { value: 60, label: '60 días' }, { value: 90, label: '90 días' }, { value: 180, label: '180 días' }]" aria-label="Días sin ventas" class="w-32" />
          <Button v-if="auth.hasRole('OWNER', 'ADMIN')" variant="outline" size="sm" :loading="exporting" @click="exportReport('no-movement')"><Download class="h-4 w-4" /> Excel</Button>
        </template>
        <Skeleton v-if="!noMove" class="m-5 h-32" />
        <p v-else-if="!noMove.length" class="px-5 py-6 text-sm text-fg-muted">Todos los productos se han vendido en el periodo.</p>
        <Table v-else caption="Productos sin ventas" class="mt-4">
          <thead><tr><th>Producto</th><th class="text-right">Unidades</th><th class="text-right">Capital inmovilizado</th></tr></thead>
          <tbody>
            <tr v-for="p in noMove" :key="p.id">
              <td><RouterLink :to="{ name: 'product', params: { id: p.id } }" class="font-medium hover:underline">{{ p.name }}</RouterLink></td>
              <td class="text-right tabular-nums">{{ p.onHand.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(p.value) }}</td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </div>

    <Card v-else-if="tab === 'catalog'" title="Embudo del catálogo público" description="Visitas → carritos → checkout → pedidos del catálogo.">
      <Skeleton v-if="!funnel" class="h-40" />
      <template v-else>
        <FunnelChart
          :steps="[
            { label: 'Visitas', value: funnel.visits },
            { label: 'Agregaron al carrito', value: funnel.carts },
            { label: 'Iniciaron checkout', value: funnel.checkouts },
            { label: 'Pedidos', value: funnel.orders },
          ]"
          label="Embudo del catálogo"
        />
        <p class="mt-4 text-sm">Conversión: <span class="font-semibold">{{ funnel.conversionPct.toLocaleString('es-CO') }}%</span></p>
      </template>
    </Card>

    <Card v-else title="Campañas enviadas" :padded="false">
      <Skeleton v-if="!campaigns" class="m-5 h-32" />
      <p v-else-if="!campaigns.length" class="px-5 py-6 text-sm text-fg-muted">Sin campañas enviadas.</p>
      <Table v-else caption="Campañas" class="mt-4">
        <thead><tr><th>Campaña</th><th>Enviada</th><th class="text-right">Destinatarios</th><th class="text-right">Leídos</th><th class="text-right">Fallidos</th><th class="text-right">Costo estimado</th></tr></thead>
        <tbody>
          <tr v-for="c in campaigns" :key="c.id">
            <td><RouterLink :to="{ name: 'campaign', params: { id: c.id } }" class="font-medium hover:underline">{{ c.name }}</RouterLink></td>
            <td class="text-fg-muted">{{ c.sentAt ? formatDate(c.sentAt) : '—' }}</td>
            <td class="text-right tabular-nums">{{ c.recipientsCount.toLocaleString('es-CO') }}</td>
            <td class="text-right tabular-nums">{{ (c.byStatus.READ ?? 0).toLocaleString('es-CO') }}</td>
            <td class="text-right tabular-nums">{{ (c.byStatus.FAILED ?? 0).toLocaleString('es-CO') }}</td>
            <td class="text-right tabular-nums">{{ formatCOP(c.estimatedCost) }}</td>
          </tr>
        </tbody>
      </Table>
    </Card>
  </div>
</template>
