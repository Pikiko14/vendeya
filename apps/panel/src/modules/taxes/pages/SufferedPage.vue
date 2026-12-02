<script setup lang="ts">
import { formatCOP, parseTaxPeriod, taxPeriodsOfYear } from '@vendeya/shared';
import { AlertTriangle, FileSpreadsheet } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { friendlyError, periodLabelCap, taxesApi, todayISO, type SufferedView } from '../api';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import { useTaxesStore } from '../store';

/**
 * Retenciones que te practicaron tus clientes: por periodo y por cliente. Son un anticipo de impuestos: la de renta
 * se descuenta en la declaración de renta, la de IVA en la casilla 85 del IVA (en su periodo o los dos siguientes)
 * y la de ICA en la del municipio.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();
const today = todayISO();
const year = Number(today.slice(0, 4));

const period = computed<string>({
  get: () => (typeof route.query.periodo === 'string' && route.query.periodo ? route.query.periodo : String(year)),
  set: (p) => void router.replace({ query: { ...route.query, periodo: p } }),
});
const options = computed(() => {
  const out: { value: string; label: string }[] = [];
  for (const y of [year, year - 1]) {
    out.push({ value: String(y), label: `Todo ${y}` });
    for (const b of taxPeriodsOfYear('IVA', y, 'BIMESTRAL').reverse()) if ((parseTaxPeriod(b)?.from ?? '') <= today) out.push({ value: b, label: `Bimestre: ${periodLabelCap(b)}` });
    for (const m of taxPeriodsOfYear('RETENCION', y).reverse()) if (m <= today.slice(0, 7)) out.push({ value: m, label: `Mes: ${periodLabelCap(m)}` });
  }
  if (!out.some((o) => o.value === period.value)) out.unshift({ value: period.value, label: periodLabelCap(period.value) });
  return out;
});

const data = shallowRef<SufferedView | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const downloading = ref(false);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await taxesApi.suffered(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos cargar las retenciones que te practicaron');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const cards = computed(() => {
  const d = data.value;
  if (!d) return [];
  return [
    {
      key: 'retefuente',
      label: store.term('De renta', 'Retención en la fuente (135515)'),
      amount: d.totals.retefuente,
      usage: d.usage?.retefuente ?? 'Se descuenta en tu declaración de renta del año.',
    },
    {
      key: 'reteiva',
      label: store.term('De IVA', 'ReteIVA (135517)'),
      amount: d.totals.reteiva,
      usage: d.usage?.reteiva ?? 'Se descuenta en tu declaración de IVA (casilla 85), en el periodo en que te la hicieron o en cualquiera de los dos siguientes.',
    },
    {
      key: 'reteica',
      label: store.term('De ICA', 'ReteICA (135518)'),
      amount: d.totals.reteica,
      usage: d.usage?.reteica ?? 'Se descuenta en tu declaración de industria y comercio del municipio.',
    },
  ];
});

const KIND = { RETEFUENTE: 'Renta', RETEIVA: 'IVA', RETEICA: 'ICA' } as Record<string, string>;

async function download() {
  downloading.value = true;
  try {
    await taxesApi.downloadSuffered(period.value);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('Retenciones que te practicaron', 'Retenciones sufridas')" description="Lo que tus clientes te descontaron al pagarte y le pagaron a la DIAN por ti. Es un anticipo de tus impuestos: no lo pierdes, lo descuentas.">
      <template #actions>
        <Button variant="outline" size="sm" :loading="downloading" @click="download"><FileSpreadsheet class="h-3.5 w-3.5" aria-hidden="true" /> Excel</Button>
      </template>
    </PageHeader>

    <FormField label="Periodo" for="tax-suffered-period" class="mb-4 sm:w-72"><Select id="tax-suffered-period" v-model="period" :options="options" /></FormField>

    <div v-if="loading" class="space-y-3"><div class="grid gap-3 sm:grid-cols-3"><Skeleton v-for="i in 3" :key="i" class="h-32" /></div><Skeleton class="h-40" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar las retenciones" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <section class="grid gap-3 sm:grid-cols-3" aria-label="Totales" data-testid="suffered-totals">
        <Card v-for="c in cards" :key="c.key" :data-testid="`suffered-${c.key}`">
          <p class="text-sm text-fg-muted">{{ c.label }}</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(c.amount) }}</p>
          <p class="mt-1 text-xs text-fg-muted">{{ c.usage }}</p>
        </Card>
      </section>
      <p class="text-sm">Total en {{ data.label }}: <strong class="tabular-nums">{{ formatCOP(data.totals.total) }}</strong></p>

      <Card v-if="data.ivaWindow?.length" data-testid="suffered-iva-window">
        <div class="flex items-start gap-2 text-sm">
          <HelpTip title="Ventana de la casilla 85" text="La retención de IVA que te hicieron se descuenta en la declaración de IVA del periodo en que te la practicaron o en cualquiera de los dos periodos siguientes. Si no la usas a tiempo, se pierde." />
          <p>
            La retención de IVA de este periodo la puedes descontar en tu declaración de IVA (casilla 85) de:
            <strong>{{ data.ivaWindow.map(periodLabelCap).join(', ') }}</strong>.
            <RouterLink :to="{ name: 'taxes-iva' }" class="ml-1 font-medium text-primary hover:underline">Ir al IVA</RouterLink>
          </p>
        </div>
      </Card>

      <Card data-testid="suffered-customers">
        <template #header><h2 class="text-base font-semibold">Por cliente</h2></template>
        <div v-if="data.byCustomer.length" class="overflow-x-auto">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">Retenciones por cliente</caption>
            <thead class="text-left text-xs text-fg-muted">
              <tr><th scope="col" class="py-1 font-medium">Cliente</th><th scope="col" class="py-1 text-right font-medium">Renta</th><th scope="col" class="py-1 text-right font-medium">IVA</th><th scope="col" class="py-1 text-right font-medium">ICA</th><th scope="col" class="py-1 text-right font-medium">Total</th></tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr v-for="c in data.byCustomer" :key="c.thirdPartyId ?? c.name">
                <th scope="row" class="py-1.5 text-left font-normal">{{ c.name }}<span v-if="c.document" class="block text-xs text-fg-muted">{{ c.document }}</span></th>
                <td class="py-1.5 text-right tabular-nums">{{ formatCOP(c.retefuente) }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ formatCOP(c.reteiva) }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ formatCOP(c.reteica) }}</td>
                <td class="py-1.5 text-right font-medium tabular-nums">{{ formatCOP(c.total) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="text-sm text-fg-muted">Ningún cliente te hizo retenciones en este periodo.</p>
        <p class="mt-3 text-xs text-fg-muted">Pídele a cada cliente su certificado de retención: es el soporte para descontarlas.</p>
      </Card>

      <Card v-if="data.items.length" data-testid="suffered-items">
        <template #header><h2 class="text-base font-semibold">Movimientos</h2></template>
        <ul class="divide-y divide-border text-sm">
          <li v-for="i in data.items" :key="`${i.voucherId}-${i.kind}`" class="flex flex-wrap items-center gap-2 py-2">
            <span class="min-w-0 flex-1">
              {{ i.description }}<span v-if="i.thirdPartyName" class="text-fg-muted"> · {{ i.thirdPartyName }}</span>
              <span class="block text-xs text-fg-muted">
                {{ accountingDay(i.date) }} · {{ KIND[i.kind] ?? i.kind }}<template v-if="store.accountantMode && i.accountCode"> ({{ i.accountCode }})</template> ·
                <TaxLink :to="i.links?.voucher">{{ i.voucher }}</TaxLink>
                <template v-if="i.links?.source"> · <TaxLink :to="i.links.source">Ver venta</TaxLink></template>
              </span>
            </span>
            <span class="tabular-nums">{{ formatCOP(i.amount) }}</span>
          </li>
        </ul>
      </Card>

      <TaxDisclaimer short />
    </div>
  </div>
</template>
