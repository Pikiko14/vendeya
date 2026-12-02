<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Download, HandCoins } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyError, purchasesApi, todayISO, type AgingReport, type PayablesSupplierRow, type PayablesView } from '../api';
import AgingTable from '../components/AgingTable.vue';
import PayDialog from '../components/PayDialog.vue';
import { usePurchasesStore } from '../store';

/** Cuentas por pagar: totales, proveedores con su vencimiento, pago (parcial o de varias facturas) y antigüedad. */
const store = usePurchasesStore();
const route = useRoute();
const router = useRouter();
const tab = ref<'suppliers' | 'aging'>(route.query.tab === 'edades' ? 'aging' : 'suppliers');
const estado = ref(typeof route.query.estado === 'string' ? route.query.estado : '');
const data = shallowRef<PayablesView | null>(null);
const error = ref<string | null>(null);
const loading = ref(false);
const pay = ref<PayablesSupplierRow | null>(null);
const payOpen = computed({ get: () => !!pay.value, set: (v: boolean) => !v && (pay.value = null) });

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await purchasesApi.payables(estado.value || undefined);
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar las cuentas por pagar');
  } finally {
    loading.value = false;
  }
}
watch(estado, (v) => {
  void router.replace({ query: { ...route.query, estado: v || undefined } });
  void load();
});
void load();

// Antigüedad
const agingDate = ref(todayISO());
const aging = shallowRef<AgingReport | null>(null);
const agingLoading = ref(false);
async function loadAging() {
  agingLoading.value = true;
  try {
    aging.value = await purchasesApi.aging(agingDate.value);
  } catch (e) {
    notifyError(e, 'No pudimos cargar la antigüedad');
  } finally {
    agingLoading.value = false;
  }
}
watch([tab, agingDate], () => tab.value === 'aging' && void loadAging(), { immediate: true });
const downloading = ref(false);
async function download() {
  downloading.value = true;
  try {
    await purchasesApi.downloadAging(agingDate.value);
  } catch (e) {
    notifyError(e, 'No se pudo descargar el Excel');
  } finally {
    downloading.value = false;
  }
}

const estadoOptions = [
  { value: '', label: 'Todas' },
  { value: 'por-vencer', label: 'Vencen esta semana' },
  { value: 'vencidas', label: 'Vencidas' },
];
const tabs = [
  { value: 'suppliers' as const, label: 'Por proveedor' },
  { value: 'aging' as const, label: 'Antigüedad (edades)' },
];
</script>

<template>
  <div>
    <PageHeader title="Por pagar" description="Lo que les debes a tus proveedores y cuándo vence. Puedes pagar una factura, abonar una parte o pagar varias a la vez." />

    <section aria-label="Totales" class="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-live="polite">
      <Card><p class="text-sm text-fg-muted">Total por pagar</p><p class="mt-1 text-2xl font-semibold tabular-nums" data-testid="pay-total">{{ formatCOP(data?.totals.total ?? 0) }}</p></Card>
      <Card><p class="text-sm text-fg-muted">Vence esta semana</p><p class="mt-1 text-2xl font-semibold tabular-nums text-warning" data-testid="pay-soon">{{ formatCOP(data?.totals.dueThisWeek ?? 0) }}</p></Card>
      <Card><p class="text-sm text-fg-muted">Vencidas</p><p :class="cn('mt-1 text-2xl font-semibold tabular-nums', (data?.totals.overdue ?? 0) > 0 && 'text-danger')" data-testid="pay-overdue">{{ formatCOP(data?.totals.overdue ?? 0) }}</p></Card>
    </section>

    <Tabs v-model="tab" :tabs="tabs" label="Vistas de por pagar" class="mb-4" />

    <template v-if="tab === 'suppliers'">
      <div class="mb-3 flex items-center gap-2">
        <Select v-model="estado" :options="estadoOptions" aria-label="Filtrar por vencimiento" class="w-56" />
      </div>
      <Alert v-if="error" variant="danger" title="No pudimos cargar">{{ error }} <Button variant="link" size="sm" @click="load">Reintentar</Button></Alert>
      <div v-else-if="!data" class="space-y-2"><Skeleton v-for="i in 3" :key="i" class="h-16" /></div>
      <Card v-else-if="!data.suppliers.length"><EmptyState :icon="HandCoins" title="No hay cuentas por pagar" :description="estado ? 'Ningún proveedor con ese vencimiento.' : 'Estás al día con tus proveedores.'" /></Card>
      <ul v-else :class="['space-y-2', loading && 'opacity-60']" data-testid="pay-suppliers">
        <li v-for="s in data.suppliers" :key="s.thirdPartyId">
          <Card>
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div class="min-w-0 flex-1">
                <RouterLink :to="{ name: 'purchases-supplier', params: { thirdPartyId: s.thirdPartyId } }" class="font-medium hover:underline">{{ s.supplier?.name ?? 'Proveedor' }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ s.invoices }} factura{{ s.invoices === 1 ? '' : 's' }}<template v-if="s.nextDueDate"> · próximo vencimiento {{ accountingDay(s.nextDueDate) }}</template></p>
                <div class="mt-1 flex flex-wrap gap-1">
                  <Badge v-if="s.overdue" variant="danger">Vencido {{ formatCOP(s.overdue) }}</Badge>
                  <Badge v-if="s.dueThisWeek" variant="warning">Vence esta semana {{ formatCOP(s.dueThisWeek) }}</Badge>
                </div>
              </div>
              <p class="text-lg font-semibold tabular-nums">{{ formatCOP(s.balance) }}</p>
              <Button v-if="store.canManage" size="sm" :data-testid="`pay-${s.thirdPartyId}`" @click="pay = s"><HandCoins class="h-4 w-4" /> Pagar</Button>
            </div>
          </Card>
        </li>
      </ul>
    </template>

    <Card v-else :padded="false">
      <div class="flex flex-wrap items-end gap-3 border-b border-border p-4">
        <label class="text-sm">
          <span class="mb-1 block font-medium">Fecha de corte</span>
          <Input v-model="agingDate" type="date" class="w-44" aria-label="Fecha de corte" />
        </label>
        <Button variant="outline" :loading="downloading" @click="download"><Download class="h-4 w-4" /> Descargar Excel</Button>
      </div>
      <div v-if="agingLoading && !aging" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-10" /></div>
      <AgingTable v-else-if="aging" :report="aging" />
    </Card>

    <PayDialog v-model:open="payOpen" :third-party-id="pay?.thirdPartyId ?? null" :supplier-name="pay?.supplier?.name" @paid="load" />
  </div>
</template>
