<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { BookOpen, Download, FileSpreadsheet, FileText, Scale, UserRound, Wallet } from 'lucide-vue-next';
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { accountingApi, accountingDay, currentMonth, monthBounds, type ReportResult, type TrialBalance } from '../api';
import AccountPicker from '../components/AccountPicker.vue';
import CostCenterPicker from '../components/CostCenterPicker.vue';
import HelpTip from '../components/HelpTip.vue';
import MonthPicker from '../components/MonthPicker.vue';
import ThirdPartyPicker from '../components/ThirdPartyPicker.vue';
import TrialBalanceTable from '../components/TrialBalanceTable.vue';
import { voucherTypeLabel } from '../labels';
import { useAccountingStore } from '../store';

type Tab = 'trial-balance' | 'journal' | 'ledger' | 'third-party' | 'export';
const TABS: Tab[] = ['trial-balance', 'journal', 'ledger', 'third-party', 'export'];

const route = useRoute();
const router = useRouter();
const store = useAccountingStore();
void store.ensureAccounts();

const tab = ref<Tab>(TABS.includes(route.query.tab as Tab) ? (route.query.tab as Tab) : 'trial-balance');
watch(tab, (t) => void router.replace({ query: { ...route.query, tab: t } }));
const tabs = computed(() => [
  { value: 'trial-balance' as const, label: 'Balance de prueba', icon: Scale },
  { value: 'journal' as const, label: store.accountantMode ? 'Libro diario' : 'Libro diario (todo en orden)', icon: BookOpen },
  { value: 'ledger' as const, label: store.accountantMode ? 'Libro mayor' : 'Mayor por cuenta', icon: Wallet },
  { value: 'third-party' as const, label: 'Auxiliar por tercero', icon: UserRound },
  { value: 'export' as const, label: 'Exportar', icon: FileSpreadsheet },
]);

const month = monthBounds(currentMonth());
/** `?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (enlaces del resumen del mes). */
const qday = (k: string) => (typeof route.query[k] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query[k] as string) ? (route.query[k] as string) : '');
const f = reactive({ period: (qday('desde') || currentMonth()).slice(0, 7), costCenterId: null as string | null, from: qday('desde') || month.from, to: qday('hasta') || month.to, accountId: null as string | null, thirdPartyId: null as string | null });
/** `?cuenta=1105` (código PUC) abre el mayor de esa cuenta en cuanto cargue el plan de cuentas. */
const cuenta = typeof route.query.cuenta === 'string' ? route.query.cuenta : '';
if (cuenta)
  watch(
    () => store.accounts,
    (list) => {
      const a = list.find((x) => x.code === cuenta);
      if (a && !f.accountId) f.accountId = a.id;
    },
    { immediate: true },
  );

const tb = shallowRef<TrialBalance | null>(null);
const report = shallowRef<ReportResult | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const downloading = ref('');

const needs = computed(() => (tab.value === 'ledger' && !f.accountId ? 'Elige una cuenta para ver su mayor.' : tab.value === 'third-party' && !f.thirdPartyId ? 'Elige un tercero para ver su auxiliar.' : null));
const rangeError = computed(() => (f.from && f.to && f.from > f.to ? 'La fecha inicial es posterior a la final' : null));

let seq = 0;
async function load() {
  error.value = null;
  if (tab.value === 'export' || needs.value || rangeError.value || !f.from || !f.to) {
    report.value = null;
    return;
  }
  const id = ++seq;
  loading.value = true;
  try {
    if (tab.value === 'trial-balance') {
      const r = await accountingApi.trialBalance({ period: f.period, costCenterId: f.costCenterId ?? undefined });
      if (id === seq) tb.value = r;
    } else {
      const r =
        tab.value === 'journal'
          ? await accountingApi.journal({ from: f.from, to: f.to })
          : tab.value === 'ledger'
            ? await accountingApi.ledger({ accountId: f.accountId!, from: f.from, to: f.to })
            : await accountingApi.thirdPartyReport({ thirdPartyId: f.thirdPartyId!, from: f.from, to: f.to });
      if (id === seq) report.value = r;
    }
  } catch (e) {
    if (id === seq) error.value = toApiError(e).message || 'No pudimos generar el reporte.';
  } finally {
    if (id === seq) loading.value = false;
  }
}
watch(
  () => [tab.value, f.period, f.costCenterId, f.from, f.to, f.accountId, f.thirdPartyId],
  () => {
    report.value = null;
    void load();
  },
  { immediate: true },
);

const showBalance = computed(() => tab.value !== 'journal' && !!report.value?.rows.some((r) => r.balance !== undefined));

async function excel() {
  const map = {
    'trial-balance': { params: { period: f.period, costCenterId: f.costCenterId }, name: `balance-de-prueba-${f.period}.xlsx` },
    journal: { params: { from: f.from, to: f.to }, name: `libro-diario-${f.from}-a-${f.to}.xlsx` },
    ledger: { params: { accountId: f.accountId, from: f.from, to: f.to }, name: `libro-mayor-${f.from}-a-${f.to}.xlsx` },
    'third-party': { params: { thirdPartyId: f.thirdPartyId, from: f.from, to: f.to }, name: `auxiliar-tercero-${f.from}-a-${f.to}.xlsx` },
  } as const;
  if (tab.value === 'export') return;
  const r = map[tab.value];
  downloading.value = 'xlsx';
  try {
    await accountingApi.downloadReport(tab.value, r.params, r.name);
  } catch (e) {
    notifyError(e, 'No se pudo descargar el Excel');
  } finally {
    downloading.value = '';
  }
}
async function csv() {
  if (rangeError.value) return;
  downloading.value = 'csv';
  try {
    await accountingApi.downloadVouchersCsv(f.from, f.to);
  } catch (e) {
    notifyError(e, 'No se pudo descargar el CSV');
  } finally {
    downloading.value = '';
  }
}
</script>

<template>
  <div>
    <PageHeader title="Reportes contables" description="Los libros que te pide tu contador, listos para ver o descargar en Excel.">
      <template v-if="tab !== 'export'" #actions>
        <Button variant="outline" :loading="downloading === 'xlsx'" :disabled="!!needs || !!rangeError" @click="excel"><Download class="h-4 w-4" /> Descargar Excel</Button>
      </template>
    </PageHeader>

    <Tabs v-model="tab" :tabs="tabs" label="Reportes contables" class="mb-4" />

    <Card class="mb-4">
      <div v-if="tab === 'trial-balance'" class="flex flex-col gap-4 sm:flex-row sm:items-end">
        <FormField label="Mes"><MonthPicker v-model="f.period" label="Mes del balance" /></FormField>
        <FormField label="Centro de costo" for="acc-rep-cc" class="sm:w-64"><CostCenterPicker id="acc-rep-cc" v-model="f.costCenterId" placeholder="Todos" /></FormField>
        <HelpTip topic="trialBalance" class="sm:mb-2" />
      </div>
      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="Desde" for="acc-rep-from" :error="rangeError"><Input id="acc-rep-from" v-model="f.from" type="date" :invalid="!!rangeError" /></FormField>
        <FormField label="Hasta" for="acc-rep-to"><Input id="acc-rep-to" v-model="f.to" type="date" /></FormField>
        <FormField v-if="tab === 'ledger'" label="Cuenta" for="acc-rep-acc" class="lg:col-span-2"><AccountPicker id="acc-rep-acc" v-model="f.accountId" summaries /></FormField>
        <FormField v-if="tab === 'third-party'" label="Tercero" for="acc-rep-tp" class="lg:col-span-2"><ThirdPartyPicker id="acc-rep-tp" v-model="f.thirdPartyId" /></FormField>
      </div>
    </Card>

    <Card v-if="tab === 'export'" title="Exportar movimientos (CSV)" description="Un archivo plano que importan la mayoría de programas contables (Siigo, World Office, Alegra, Helisa…).">
      <p class="text-sm text-fg-muted">Columnas: <code class="rounded bg-muted px-1 text-xs">fecha, comprobante, cuenta, tercero, centro_costo, debito, credito, detalle</code>. Valores en pesos enteros.</p>
      <Button class="mt-4" :loading="downloading === 'csv'" :disabled="!!rangeError" @click="csv"><FileText class="h-4 w-4" /> Descargar CSV del {{ f.from }} al {{ f.to }}</Button>
    </Card>

    <template v-else>
      <Alert v-if="needs" variant="info">{{ needs }}</Alert>
      <Alert v-else-if="error" variant="warning" title="No pudimos generar el reporte">{{ error }} <Button variant="link" size="sm" class="ml-1" @click="load">Reintentar</Button></Alert>
      <Card v-else-if="loading" :padded="true"><Skeleton v-for="i in 6" :key="i" class="mb-2 h-9" /></Card>

      <Card v-else-if="tab === 'trial-balance' && tb" :padded="false">
        <EmptyState v-if="!tb.rows.length" :icon="Scale" title="Sin movimientos en este mes" description="Cuando registres ventas o movimientos, aparecerán aquí." />
        <div v-else class="p-4"><TrialBalanceTable :data="tb" /></div>
      </Card>

      <Card v-else-if="report" :padded="false">
        <EmptyState v-if="!report.rows.length" :icon="BookOpen" title="Sin movimientos en estas fechas" description="Prueba con otro rango de fechas." />
        <template v-else>
          <div v-if="report.byAccount?.length" class="border-b border-border p-4">
            <p class="mb-2 text-sm font-medium text-fg">Saldos por cuenta</p>
            <ul class="space-y-1 text-sm">
              <li v-for="a in report.byAccount" :key="a.accountId" class="flex flex-wrap justify-between gap-2">
                <span>{{ store.label(a) }}</span>
                <span class="tabular-nums text-fg-muted">Inicial {{ formatCOP(a.opening) }} · Final <span class="font-medium text-fg">{{ formatCOP(a.closing) }}</span></span>
              </li>
            </ul>
          </div>
          <div v-if="report.openingBalance !== undefined" class="flex justify-between border-b border-border px-4 py-3 text-sm">
            <span class="text-fg-muted">Saldo inicial</span><span class="font-medium tabular-nums">{{ formatCOP(report.openingBalance) }}</span>
          </div>
          <Table caption="Reporte contable">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Movimiento</th>
                <th v-if="tab !== 'ledger'">Cuenta</th>
                <th v-if="tab !== 'third-party'" class="hidden lg:table-cell">Tercero</th>
                <th class="hidden md:table-cell">Detalle</th>
                <th class="text-right">Débito</th>
                <th class="text-right">Crédito</th>
                <th v-if="showBalance" class="text-right">Saldo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in report.rows" :key="i">
                <td class="whitespace-nowrap">{{ r.date ? accountingDay(r.date) : '' }}</td>
                <td class="whitespace-nowrap">
                  <RouterLink v-if="r.voucherId" :to="{ name: 'accounting-voucher', params: { id: r.voucherId } }" class="text-primary hover:underline">{{ r.voucherNumber ? `#${r.voucherNumber}` : 'Ver' }}</RouterLink>
                  <span v-else>{{ r.voucherNumber ?? '' }}</span>
                  <span v-if="r.voucherType" class="block text-xs text-fg-muted">{{ voucherTypeLabel(r.voucherType, store.accountantMode) }}</span>
                </td>
                <td v-if="tab !== 'ledger'">{{ r.accountCode ? store.label({ code: r.accountCode, name: r.accountName ?? '' }) : r.accountName }}</td>
                <td v-if="tab !== 'third-party'" class="hidden lg:table-cell">{{ r.thirdPartyName ?? '—' }}</td>
                <td class="hidden max-w-xs truncate md:table-cell">{{ r.description ?? '' }}</td>
                <td class="text-right tabular-nums">{{ r.debit ? formatCOP(r.debit) : '' }}</td>
                <td class="text-right tabular-nums">{{ r.credit ? formatCOP(r.credit) : '' }}</td>
                <td v-if="showBalance" class="text-right tabular-nums">{{ r.balance !== undefined ? formatCOP(r.balance) : '' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-semibold">
                <td class="px-4 py-3">Totales</td>
                <td />
                <td v-if="tab !== 'ledger'" />
                <td v-if="tab !== 'third-party'" class="hidden lg:table-cell" />
                <td class="hidden md:table-cell" />
                <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(report.totals.debit) }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(report.totals.credit) }}</td>
                <td v-if="showBalance" class="px-4 py-3 text-right tabular-nums">{{ report.closingBalance !== undefined ? formatCOP(report.closingBalance) : '' }}</td>
              </tr>
            </tfoot>
          </Table>
        </template>
      </Card>
    </template>
  </div>
</template>
