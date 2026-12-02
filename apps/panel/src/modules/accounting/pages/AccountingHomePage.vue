<script setup lang="ts">
import { BarChart3, Download, FilePlus2, Landmark, Wallet } from 'lucide-vue-next';
import { ref, shallowRef, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toApiError } from '@/lib/errors';
import { accountingApi, currentMonth, monthNameCap, type AccountingSettings, type MonthSummary } from '../api';
import MonthPicker from '../components/MonthPicker.vue';
import MonthSummaryView from '../components/MonthSummary.vue';
import SetupWizard from '../components/SetupWizard.vue';
import FiscalMissingNotices from '@/modules/fiscal/components/FiscalMissingNotices.vue';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const month = ref(currentMonth());
const summary = shallowRef<MonthSummary | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function load() {
  if (!store.configured) return;
  loading.value = true;
  error.value = null;
  try {
    summary.value = await accountingApi.summary(month.value);
  } catch (e) {
    summary.value = null;
    error.value = toApiError(e).message || 'No pudimos cargar el resumen del mes.';
  } finally {
    loading.value = false;
  }
}
watch([month, () => store.configured], load, { immediate: true });

/** Tras activar, el asistente sigue visible con el paso opcional de saldos iniciales. */
const openingStep = ref(false);
function onSetupDone(s: AccountingSettings) {
  openingStep.value = true;
  store.setSettings(s);
  void store.ensureAccounts(true);
}
</script>

<template>
  <div>
    <div v-if="!store.settings && !store.settingsError" class="space-y-3"><Skeleton class="h-8 w-60" /><Skeleton class="h-64" /></div>

    <template v-else-if="store.settings && (!store.settings.configured || openingStep)">
      <PageHeader title="Contabilidad" description="Tu contabilidad se hace sola con cada venta, pago y movimiento de inventario. Tú solo revisas." />
      <SetupWizard v-if="store.canManage" @done="onSetupDone" @close="openingStep = false" />
      <EmptyState v-else :icon="Landmark" title="La contabilidad aún no está configurada" description="Pídele al propietario, a un administrador o a tu contador que la active. Cuando esté lista verás aquí el resumen del mes." />
    </template>

    <template v-else-if="store.settings">
      <PageHeader :title="`Resumen de ${monthNameCap(month)}`" description="Cuánto vendiste, cuánto te costó y cuánto ganaste, calculado con tu contabilidad.">
        <template #actions>
          <MonthPicker v-model="month" label="Mes del resumen" />
        </template>
      </PageHeader>
      <FiscalMissingNotices v-if="store.settings.fiscalMissing?.length" class="mb-5" :items="store.settings.fiscalMissing" />
      <div v-if="loading && !summary" class="grid grid-cols-2 gap-3 lg:grid-cols-4"><Skeleton v-for="i in 4" :key="i" class="h-36" /></div>
      <Alert v-else-if="error" variant="warning" title="No pudimos cargar el resumen">
        {{ error }} <Button variant="link" size="sm" class="ml-1" @click="load">Reintentar</Button>
      </Alert>
      <div v-else-if="summary" :class="loading && 'opacity-60'">
        <MonthSummaryView :summary="summary" :month="month" />
        <div class="mt-6 flex flex-wrap gap-2">
          <Button variant="outline" :to="{ name: 'accounting-reports' }"><BarChart3 class="h-4 w-4" /> Ver reportes</Button>
          <Button variant="outline" :to="{ name: 'accounting-reports', query: { tab: 'export' } }"><Download class="h-4 w-4" /> Descargar para mi contador</Button>
          <Button v-if="store.canManage" variant="ghost" :to="{ name: 'accounting-voucher-new', query: { tipo: 'saldos-iniciales' } }"><Wallet class="h-4 w-4" /> Saldos iniciales</Button>
          <Button v-if="store.canManage" variant="ghost" :to="{ name: 'accounting-voucher-new' }"><FilePlus2 class="h-4 w-4" /> Registrar un gasto o ajuste</Button>
        </div>
      </div>
    </template>
  </div>
</template>
