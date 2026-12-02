<script setup lang="ts">
import { formatCOP, parseTaxPeriod } from '@vendeya/shared';
import { AlertTriangle, Download, Wallet } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { daysUntil, friendlyError, periodLabelCap, todayISO } from '../api';
import { currentBimester, SIMPLE_HIDDEN, taxesBApi, type SimpleAnnual, type SimpleAnticipo, type SimpleLiquidation } from '../api-b';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import UnverifiedBadge from '../components/UnverifiedBadge.vue';
import { useTaxesStore } from '../store';

/**
 * Régimen SIMPLE (solo si el perfil es SIMPLE): anticipo bimestral (formulario 2593: ingresos, rango en UVT, tarifa
 * del grupo, ICA consolidado por ciudad y el impuesto al consumo que se suma) y declaración anual (260) con los
 * anticipos pagados. Explica qué obligaciones no presentas en el SIMPLE.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const data = shallowRef<SimpleLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const downloading = ref(false);
const profileReady = ref(false);

const period = computed({
  get: () => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''),
  set: (p: string) => void router.push({ name: 'taxes-simple', params: { period: p } }),
});
const annual = computed(() => /^\d{4}$/.test(period.value));
const kind = computed({
  get: () => (annual.value ? 'annual' : 'anticipo'),
  set: (k: 'annual' | 'anticipo') => {
    const year = parseTaxPeriod(period.value)?.year ?? Number(todayISO().slice(0, 4));
    period.value = k === 'annual' ? String(Math.min(year, Number(todayISO().slice(0, 4)) - 1)) : currentBimester();
  },
});

async function load() {
  loading.value = true;
  error.value = null;
  await store.ensureProfileB();
  profileReady.value = true;
  if (!store.isSimple) {
    loading.value = false;
    return;
  }
  if (!period.value) return void router.replace({ name: 'taxes-simple', params: { period: currentBimester() } });
  try {
    data.value = await taxesBApi.simple(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular el SIMPLE de este periodo');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const anticipo = computed(() => (data.value?.obligation === 'SIMPLE_ANTICIPO' ? (data.value as SimpleAnticipo) : null));
const yearly = computed(() => (data.value?.obligation === 'SIMPLE_ANUAL' ? (data.value as SimpleAnnual) : null));
const favor = computed(() => !!yearly.value && yearly.value.result.saldoAFavor > 0 && !yearly.value.result.toPay);
const uvtRange = (r: { fromUvt: number; toUvt: number | null }) => (r.toUvt === null ? `desde ${r.fromUvt.toLocaleString('es-CO')} UVT` : `de ${r.fromUvt.toLocaleString('es-CO')} a ${r.toUvt.toLocaleString('es-CO')} UVT`);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`);

async function download() {
  downloading.value = true;
  try {
    await taxesBApi.downloadSimple(period.value);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('Régimen SIMPLE', 'Régimen Simple de Tributación · 2593 / 260')" description="Un solo impuesto que reúne renta, ICA y consumo: anticipo cada dos meses y una declaración al año.">
      <template v-if="store.isSimple && period" #actions>
        <PeriodPicker v-if="annual" v-model="period" obligation="SIMPLE_ANUAL" />
        <PeriodPicker v-else v-model="period" obligation="SIMPLE_ANTICIPO" />
      </template>
    </PageHeader>

    <div v-if="loading && !profileReady" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="!store.isSimple" :icon="Wallet" title="Tu negocio no está en el Régimen SIMPLE" description="Si te inscribiste en el SIMPLE, cámbialo en tus datos fiscales para ver tus anticipos y tu declaración anual." data-testid="simple-not-simple">
      <Button :to="{ name: 'settings-fiscal', query: { campo: 'taxRegime' } }">Ir a Datos fiscales</Button>
    </EmptyState>
    <template v-else>
      <Tabs v-model="kind" :tabs="[{ value: 'anticipo', label: store.term('Anticipo bimestral', 'Anticipo · 2593') }, { value: 'annual', label: store.term('Declaración del año', 'Declaración anual · 260') }]" label="Tipo de declaración" class="mb-4" />
      <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
      <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar el SIMPLE" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
      <div v-else-if="data" class="space-y-5">
        <TaxDisclaimer :text="data.disclaimer" />
        <Alert v-if="!data.group" variant="warning" title="Falta tu grupo del SIMPLE">
          Indica tu actividad en <RouterLink :to="{ name: 'settings-fiscal', query: { campo: 'simpleGroup' } }" class="font-medium text-primary hover:underline">tus datos fiscales</RouterLink> para calcular la tarifa.
        </Alert>
        <Alert v-if="anticipo?.exempt" variant="success" title="No pagas anticipos" data-testid="simple-exempt">Como persona natural con ingresos del año anterior de hasta 3.500 UVT solo presentas la declaración anual.</Alert>
        <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El periodo aún no termina: el valor puede cambiar.' }}</Alert>
        <Alert v-if="yearly && !yearly.dueDate" variant="warning" title="Fecha por cargar">Aún no está cargado el calendario de la declaración anual de {{ yearly.period }} (vence el año siguiente).</Alert>

        <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card data-testid="simple-summary">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-base font-semibold">{{ periodLabelCap(data.period) }}</h2>
                <div class="flex items-center gap-2">
                  <StatusBadge :status="data.declaration?.status" />
                  <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
                </div>
              </div>
            </template>
            <p v-if="data.groupLabel" class="mb-3 text-sm"><span class="text-fg-muted">Tu grupo:</span> {{ data.group }} · {{ data.groupLabel }}</p>

            <dl v-if="anticipo" class="space-y-1 text-sm" data-testid="simple-anticipo">
              <div class="flex justify-between"><dt>{{ store.term('Lo que vendiste en el bimestre', 'Ingresos brutos del bimestre') }}</dt><dd class="tabular-nums">{{ formatCOP(anticipo.totals.income) }}</dd></div>
              <div class="flex justify-between text-xs text-fg-muted">
                <dt>En UVT<template v-if="anticipo.totals.uvt"> (UVT {{ formatCOP(anticipo.totals.uvt) }})</template></dt>
                <dd class="tabular-nums">{{ anticipo.totals.incomeUvt.toLocaleString('es-CO', { maximumFractionDigits: 2 }) }} UVT</dd>
              </div>
              <div class="flex justify-between" data-testid="simple-rate">
                <dt>
                  Tarifa<template v-if="anticipo.totals.range"> ({{ uvtRange(anticipo.totals.range) }})</template>
                  <UnverifiedBadge v-if="anticipo.totals.range && !anticipo.totals.range.verified" class="ml-1" />
                </dt>
                <dd class="tabular-nums">{{ pct(anticipo.totals.ratePct) }}</dd>
              </div>
              <div class="flex justify-between"><dt>{{ store.term('Impuesto SIMPLE del bimestre', 'Impuesto SIMPLE (tarifa consolidada)') }}</dt><dd class="tabular-nums">{{ formatCOP(anticipo.totals.simple) }}</dd></div>
              <div class="flex justify-between pl-4 text-xs text-fg-muted">
                <dt class="flex items-center gap-1">
                  de eso, ICA de tus ciudades
                  <HelpTip title="ICA consolidado" text="En el SIMPLE el ICA ya está dentro de la tarifa: la DIAN lo reparte a cada municipio. No presentas la declaración de ICA en cada ciudad." />
                </dt>
                <dd class="tabular-nums">{{ formatCOP(anticipo.totals.icaTotal) }}</dd>
              </div>
              <div class="flex justify-between pl-4 text-xs text-fg-muted"><dt>y la parte nacional</dt><dd class="tabular-nums">{{ formatCOP(anticipo.totals.national) }}</dd></div>
              <div v-if="anticipo.totals.inc" class="flex justify-between"><dt>+ {{ store.term('Impuesto al consumo de comidas y bebidas', 'INC 8 % adicionado') }}</dt><dd class="tabular-nums">{{ formatCOP(anticipo.totals.inc) }}</dd></div>
              <div class="flex justify-between border-t border-border pt-1 text-base font-semibold" data-testid="simple-result">
                <dt>{{ store.term('Pagas de anticipo', 'Valor a pagar (casilla 30)') }}</dt>
                <dd class="tabular-nums">{{ formatCOP(anticipo.result.toPay) }}</dd>
              </div>
            </dl>

            <dl v-else-if="yearly" class="space-y-1 text-sm" data-testid="simple-annual">
              <div class="flex justify-between"><dt>{{ store.term('Lo que vendiste en el año', 'Ingresos brutos del año') }}</dt><dd class="tabular-nums">{{ formatCOP(yearly.totals.income) }}</dd></div>
              <div class="flex justify-between text-xs text-fg-muted"><dt>En UVT</dt><dd class="tabular-nums">{{ yearly.totals.incomeUvt.toLocaleString('es-CO', { maximumFractionDigits: 2 }) }} UVT</dd></div>
              <div class="flex justify-between"><dt>Tarifa del año</dt><dd class="tabular-nums">{{ pct(yearly.totals.ratePct) }}</dd></div>
              <div class="flex justify-between"><dt>{{ store.term('Impuesto SIMPLE del año', 'Impuesto SIMPLE') }}</dt><dd class="tabular-nums">{{ formatCOP(yearly.totals.simple) }}</dd></div>
              <div v-if="yearly.totals.inc" class="flex justify-between"><dt>+ {{ store.term('Impuesto al consumo del año', 'INC del año') }}</dt><dd class="tabular-nums">{{ formatCOP(yearly.totals.inc) }}</dd></div>
              <div class="flex justify-between"><dt>− {{ store.term('Anticipos que ya pagaste', 'Anticipos presentados') }}</dt><dd class="tabular-nums">{{ formatCOP(yearly.totals.anticipos) }}</dd></div>
              <div class="flex justify-between border-t border-border pt-1 text-base font-semibold" data-testid="simple-result">
                <dt>{{ favor ? store.term('Te queda a favor', 'Saldo a favor (casilla 41)') : store.term('Te falta pagar', 'Saldo a pagar (casilla 40)') }}</dt>
                <dd class="tabular-nums" :class="favor && 'text-success'">{{ formatCOP(favor ? yearly.result.saldoAFavor : yearly.result.toPay) }}</dd>
              </div>
            </dl>
            <div class="mt-4 flex flex-wrap gap-2">
              <Button v-if="data.form" variant="outline" size="sm" :loading="downloading" data-testid="simple-pdf" @click="download"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
            </div>
          </Card>
          <DeclarationPanel
            :obligation="data.obligation"
            :period="data.period"
            :period-end="data.to"
            :ended="data.ended"
            :due-date="data.dueDate"
            :days-left="daysUntil(data.dueDate)"
            :draft-amount-due="data.result.toPay"
            :draft-saldo-a-favor="yearly?.result.saldoAFavor ?? 0"
            :required="data.required"
            @changed="load"
          />
        </div>

        <Card v-if="anticipo?.ica.length" data-testid="simple-ica">
          <template #header><h2 class="text-base font-semibold">{{ store.term('ICA de cada ciudad (va dentro del anticipo)', 'Componente ICA consolidado por municipio') }}</h2></template>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[26rem] text-sm">
              <caption class="sr-only">ICA consolidado por ciudad</caption>
              <thead class="text-left text-xs text-fg-muted">
                <tr><th scope="col" class="py-1 pr-2 font-medium">Ciudad</th><th scope="col" class="py-1 pr-2 text-right font-medium">Ventas</th><th scope="col" class="py-1 pr-2 text-right font-medium">Tarifa</th><th scope="col" class="py-1 text-right font-medium">ICA</th></tr>
              </thead>
              <tbody class="divide-y divide-border">
                <tr v-for="c in anticipo.ica" :key="c.cityCode">
                  <th scope="row" class="py-1.5 pr-2 text-left font-normal">{{ c.name }}</th>
                  <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(c.income) }}</td>
                  <td class="py-1.5 pr-2 text-right tabular-nums">
                    <template v-if="c.perMil !== null">{{ c.perMil.toLocaleString('es-CO') }} ‰</template>
                    <Badge v-else variant="warning">Tarifa por cargar</Badge>
                  </td>
                  <td class="py-1.5 text-right tabular-nums">{{ formatCOP(c.amount) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card v-if="yearly" data-testid="simple-anticipos">
          <template #header><h2 class="text-base font-semibold">Anticipos del año</h2></template>
          <ul v-if="yearly.anticipos.length" class="divide-y divide-border text-sm">
            <li v-for="a in yearly.anticipos" :key="a.period" class="flex items-center gap-2 py-2">
              <RouterLink :to="{ name: 'taxes-simple', params: { period: a.period } }" class="min-w-0 flex-1 hover:underline">{{ periodLabelCap(a.period) }}</RouterLink>
              <span class="tabular-nums">{{ formatCOP(a.amount) }}</span>
              <StatusBadge :status="a.status" />
            </li>
          </ul>
          <p v-else class="text-sm text-fg-muted">No hay anticipos presentados en el año.</p>
        </Card>

        <Card data-testid="simple-hidden-card">
          <template #header><h2 class="text-base font-semibold">Lo que no presentas en el SIMPLE</h2></template>
          <ul class="space-y-2 text-sm">
            <li v-for="h in SIMPLE_HIDDEN" :key="h.key"><strong>{{ h.title }}.</strong> <span class="text-fg-muted">{{ h.text }}</span></li>
          </ul>
          <p class="mt-2 text-xs text-fg-muted">Si practicas ReteICA, esa declaración sigue: <RouterLink :to="{ name: 'taxes-reteica' }" class="font-medium text-primary hover:underline">ver ReteICA</RouterLink>.</p>
        </Card>

        <Card v-if="data.messages.length">
          <template #header><h2 class="text-base font-semibold">Para revisar con tu contador</h2></template>
          <ul class="space-y-1 text-sm"><li v-for="(m, i) in data.messages" :key="i" class="flex gap-2"><span aria-hidden="true">•</span><span>{{ m }}</span></li></ul>
        </Card>

        <FormCasillas v-if="data.form" :form="data.form" />
      </div>
    </template>
  </div>
</template>
