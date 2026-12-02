<script setup lang="ts">
import { formatCOP, ICA_PERIODICITIES } from '@vendeya/shared';
import { AlertTriangle, Building2, CalendarX2, Download } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { daysUntil, friendlyError, periodLabelCap } from '../api';
import { defaultIcaPeriod, establishmentCities, ICA_REGIME_LABELS, SIMPLE_HIDDEN, taxesBApi, type Establishment, type IcaLiquidation } from '../api-b';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import UnverifiedBadge from '../components/UnverifiedBadge.vue';
import { useAccountingStore } from '@/modules/accounting/store';
import { useTaxesStore } from '../store';

/**
 * ICA por municipio: ingresos atribuidos por establecimiento (sede → ciudad), tarifa por mil de su actividad, avisos
 * y tableros, sobretasa bomberil, retenciones de ICA que te hicieron y saldo anterior = valor a pagar o saldo a favor.
 * Borrador genérico de la declaración municipal y registro de la presentación y el pago (con `jurisdiction`).
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const establishments = shallowRef<Establishment[] | null>(null);
const estError = ref<string | null>(null);
const data = shallowRef<IcaLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const downloading = ref(false);

const cityCode = computed(() => (typeof route.params.cityCode === 'string' ? route.params.cityCode : ''));
const periodParam = computed(() => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''));
const cities = computed(() => establishmentCities(establishments.value ?? []));
const city = computed(() => cities.value.find((c) => c.code === cityCode.value) ?? null);

const cityModel = computed({
  get: () => cityCode.value,
  set: (c: string) => {
    const per = cities.value.find((x) => x.code === c)?.periodicity;
    void router.push({ name: 'taxes-ica', params: { cityCode: c, period: defaultIcaPeriod(per, undefined, accounting.settings?.startDate) } });
  },
});
const period = computed({
  get: () => periodParam.value,
  set: (p: string) => void router.push({ name: 'taxes-ica', params: { cityCode: cityCode.value, period: p } }),
});

async function loadEstablishments() {
  if (establishments.value) return;
  try {
    const r = await taxesBApi.establishments();
    establishments.value = r?.establishments ?? [];
  } catch (e) {
    estError.value = friendlyError(e, 'No pudimos cargar tus establecimientos');
    establishments.value = [];
  }
}

const accounting = useAccountingStore();

async function load() {
  loading.value = true;
  await accounting.ensure().catch(() => undefined);
  error.value = null;
  void store.ensureProfileB();
  await loadEstablishments();
  if (!cities.value.length) {
    loading.value = false;
    return;
  }
  if (!cityCode.value || !periodParam.value) {
    const c = city.value ?? cities.value[0]!;
    return void router.replace({ name: 'taxes-ica', params: { cityCode: c.code, period: periodParam.value || defaultIcaPeriod(c.periodicity, undefined, accounting.settings?.startDate) } });
  }
  try {
    data.value = await taxesBApi.ica(cityCode.value, periodParam.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular el ICA de esta ciudad');
  } finally {
    loading.value = false;
  }
}
watch(() => [cityCode.value, periodParam.value] as const, load, { immediate: true });

const cityOptions = computed(() => cities.value.map((c) => ({ value: c.code, label: c.name })));
const favor = computed(() => !!data.value && data.value.result.saldoAFavor > 0 && !data.value.result.toPay);
const perMil = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n.toLocaleString('es-CO')} ‰`);

/** Pasos de la liquidación en lenguaje sencillo. */
const steps = computed(() => {
  const t = data.value?.totals;
  if (!t) return [];
  const n = store.term;
  return [
    { key: 'base', label: n('Lo que vendiste en la ciudad (sin devoluciones)', 'Base gravable'), amount: t.base, sign: '' },
    { key: 'ica', label: n('Impuesto según la tarifa de tu actividad', 'Impuesto de industria y comercio'), amount: t.ica, sign: '+' },
    ...(t.avisos ? [{ key: 'avisos', label: n('Avisos y letreros a la calle', 'Avisos y tableros'), amount: t.avisos, sign: '+' }] : []),
    ...(t.bomberil ? [{ key: 'bomberil', label: n('Sobretasa de bomberos', 'Sobretasa bomberil'), amount: t.bomberil, sign: '+' }] : []),
    { key: 'cargo', label: n('Total del impuesto', 'Total impuesto a cargo'), amount: t.totalCargo, sign: '=' },
    ...(t.retenciones ? [{ key: 'ret', label: n('Retenciones de ICA que te hicieron tus clientes', 'ReteICA sufrida (13551801)'), amount: t.retenciones, sign: '−' }] : []),
    ...(t.previousBalance ? [{ key: 'prev', label: n('Saldo a favor que traías', 'Saldo a favor del periodo anterior'), amount: t.previousBalance, sign: '−' }] : []),
  ];
});

async function download() {
  downloading.value = true;
  try {
    await taxesBApi.downloadIca(cityCode.value, period.value);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('ICA por ciudad', 'Industria y comercio · declaración municipal')" description="El impuesto que le pagas a cada ciudad donde vendes, según lo que vendió cada sede y la tarifa de tu actividad.">
      <template #actions>
        <div v-if="cities.length" class="flex flex-wrap items-center gap-2">
          <Select id="tax-ica-city" v-model="cityModel" :options="cityOptions" aria-label="Ciudad" class="min-w-[10rem]" data-testid="ica-city" />
          <PeriodPicker v-if="period" v-model="period" obligation="ICA" :periodicity="data?.periodicity ?? city?.periodicity" />
        </div>
      </template>
    </PageHeader>

    <Alert v-if="store.isSimple" variant="info" title="Estás en el Régimen SIMPLE" class="mb-4" data-testid="ica-simple">
      {{ SIMPLE_HIDDEN.find((h) => h.key === 'ICA')!.text }}
      <RouterLink :to="{ name: 'taxes-simple' }" class="font-medium text-primary hover:underline">Ver el anticipo del SIMPLE</RouterLink>
    </Alert>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
    <EmptyState
      v-else-if="!cities.length"
      :icon="Building2"
      title="Registra tus establecimientos"
      :description="estError ?? 'Para calcular el ICA necesitamos saber en qué ciudad está cada sede y cuál es su actividad (CIIU).'"
      data-testid="ica-no-establishments"
    >
      <Button :to="{ name: 'settings-locations' }">Completar mis sedes</Button>
    </EmptyState>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar el ICA" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" />
      <Alert v-if="!data.city.loaded" variant="warning" title="Ciudad sin investigar: datos por cargar" data-testid="ica-city-missing">
        Aún no tenemos las tarifas, el calendario ni el formulario de {{ data.jurisdictionName }}. Pídele a tu contador la tarifa de tu actividad; no calculamos el borrador hasta que estén cargados.
      </Alert>
      <Alert v-else-if="!data.city.verified" variant="warning" title="Datos de la ciudad por validar con tu contador" data-testid="ica-city-unverified">
        Los datos de {{ data.jurisdictionName }} no se han verificado contra la norma oficial: tu contador debe confirmarlos antes de declarar.
        <template v-if="store.accountantMode && data.city.source"> Fuente: {{ data.city.source }}.</template>
      </Alert>
      <Alert v-if="data.calendarMessage" variant="warning" :icon="CalendarX2" title="Calendario de la ciudad sin cargar" data-testid="ica-calendar-missing">{{ data.calendarMessage }}</Alert>
      <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El periodo aún no termina: el valor puede cambiar.' }}</Alert>
      <Alert v-if="data.attribution.unassignedIncome || data.attribution.notAttributed" variant="warning" title="Ingresos sin sede" data-testid="ica-unassigned">
        <template v-if="data.attribution.unassignedIncome">{{ formatCOP(data.attribution.unassignedIncome) }} de ingresos sin sede (o de sedes sin establecimiento) se sumaron al establecimiento principal. </template>
        <template v-if="data.attribution.notAttributed">{{ formatCOP(data.attribution.notAttributed) }} no se pudieron asignar a ninguna ciudad. </template>
        <RouterLink :to="{ name: 'settings-locations' }" class="font-medium text-primary hover:underline">Revisa los datos fiscales de tus sedes</RouterLink>
      </Alert>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card data-testid="ica-summary">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">{{ data.jurisdictionName }} · {{ periodLabelCap(data.period) }}</h2>
              <div class="flex items-center gap-2">
                <StatusBadge :status="data.declaration?.status" />
                <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
                <UnverifiedBadge v-if="data.dueDate && data.dueDateVerified === false" text="Fecha por validar" />
              </div>
            </div>
          </template>
          <p class="mb-3 text-sm" data-testid="ica-regime">
            {{ store.term(ICA_REGIME_LABELS[data.regime.key].friendly, ICA_REGIME_LABELS[data.regime.key].technical) }}, {{ ICA_PERIODICITIES[data.periodicity].friendly.toLowerCase() }}.
            <Badge v-if="data.regime.confirmed" variant="success">Confirmado por tu contador</Badge>
            <Badge v-else variant="warning">Sugerido · por confirmar</Badge>
            <span v-if="!data.regime.confirmed && data.regime.suggestion?.reason" class="block text-xs text-fg-muted">{{ data.regime.suggestion.reason }}</span>
          </p>
          <p v-if="!data.required && !store.isSimple" class="mb-3 rounded-lg bg-success/5 p-3 text-sm">Con tu régimen en {{ data.jurisdictionName }} no presentas declaración de ICA.</p>
          <ol class="space-y-1.5 text-sm" data-testid="ica-steps">
            <li v-for="s in steps" :key="s.key" class="flex items-baseline justify-between gap-2" :class="s.sign === '=' && 'border-t border-border pt-1.5 font-medium'">
              <span><span class="inline-block w-4 text-fg-muted" aria-hidden="true">{{ s.sign }}</span> {{ s.label }}</span>
              <span class="tabular-nums">{{ formatCOP(s.amount) }}</span>
            </li>
          </ol>
          <dl class="mt-3 border-t border-border pt-2">
            <div class="flex items-baseline justify-between text-base font-semibold" data-testid="ica-result">
              <dt>{{ favor ? store.term('Te queda a favor', 'Saldo a favor (casilla 41)') : store.term('Le pagas a la ciudad', 'Saldo a pagar (casilla 40)') }}</dt>
              <dd class="tabular-nums" :class="favor && 'text-success'">{{ formatCOP(favor ? data.result.saldoAFavor : data.result.toPay) }}</dd>
            </div>
          </dl>
          <p v-if="data.bomberil.applies && data.bomberil.pct" class="mt-2 text-xs text-fg-muted">Sobretasa bomberil: {{ data.bomberil.pct }} % del impuesto.</p>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button v-if="data.form" variant="outline" size="sm" :loading="downloading" data-testid="ica-pdf" @click="download"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
            <Button variant="ghost" size="sm" :to="{ name: 'taxes-reteica', params: { cityCode: data.jurisdiction } }">ReteICA que practicaste en {{ data.jurisdictionName }}</Button>
          </div>
        </Card>

        <DeclarationPanel
          obligation="ICA"
          :period="data.period"
          :period-end="data.to"
          :ended="data.ended"
          :due-date="data.dueDate"
          :days-left="daysUntil(data.dueDate)"
          :draft-amount-due="data.result.toPay"
          :draft-saldo-a-favor="data.result.saldoAFavor"
          :required="data.required"
          :jurisdiction="data.jurisdiction"
          :jurisdiction-name="data.jurisdictionName"
          @changed="load"
        />
      </div>

      <Card data-testid="ica-establishments">
        <template #header>
          <h2 class="flex items-center gap-1 text-base font-semibold">
            {{ store.term('Lo que vendió cada sede', 'Ingresos atribuidos por establecimiento') }}
            <HelpTip title="Atribución" :text="data.attribution.explanation || 'Los ingresos de cada sede van a la ciudad de su establecimiento. Lo que no tiene sede va al establecimiento principal.'" />
          </h2>
        </template>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">Ingresos y tarifa por establecimiento</caption>
            <thead class="text-left text-xs text-fg-muted">
              <tr>
                <th scope="col" class="py-1 pr-2 font-medium">Establecimiento</th>
                <th scope="col" class="py-1 pr-2 font-medium">Actividad</th>
                <th scope="col" class="py-1 pr-2 text-right font-medium">{{ store.term('Tarifa', 'Tarifa por mil') }}</th>
                <th scope="col" class="py-1 pr-2 text-right font-medium">Ventas</th>
                <th scope="col" class="py-1 pr-2 text-right font-medium">Devoluciones</th>
                <th scope="col" class="py-1 text-right font-medium">Base</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr v-for="e in data.establishments" :key="e.establishmentId">
                <th scope="row" class="py-1.5 pr-2 text-left font-normal">
                  {{ e.name }}
                  <span class="block text-xs text-fg-muted"><template v-if="e.isMain">Principal</template><template v-if="e.isMain && e.avisos"> · </template><template v-if="e.avisos">Con avisos</template></span>
                </th>
                <td class="py-1.5 pr-2">{{ e.ciiu ?? 'Sin definir' }}<span v-if="e.rate" class="block text-xs text-fg-muted">{{ e.rate.label }}</span></td>
                <td class="py-1.5 pr-2 text-right tabular-nums">
                  {{ perMil(e.rate?.perMil) }}
                  <span v-if="e.rate && (!e.rate.verified || e.rate.residual)" class="mt-0.5 flex justify-end gap-1">
                    <Badge v-if="e.rate.residual" variant="outline">Demás actividades</Badge>
                    <UnverifiedBadge v-if="!e.rate.verified" :source="e.rate.source" />
                  </span>
                </td>
                <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(e.income) }}</td>
                <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(e.returns) }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ formatCOP(e.base) }}</td>
              </tr>
              <tr v-if="!data.establishments.length"><td colspan="6" class="py-2 text-fg-muted">Sin establecimientos activos en esta ciudad.</td></tr>
            </tbody>
          </table>
        </div>
        <p v-if="data.reteIcaSuffered.length" class="mt-3 text-xs text-fg-muted">
          Retenciones de ICA que te hicieron {{ data.reteIcaSuffered.length }} cliente{{ data.reteIcaSuffered.length === 1 ? '' : 's' }}: {{ formatCOP(data.totals.retenciones) }} (se descuentan).
        </p>
        <p v-if="data.previousBalance.amount" class="mt-1 text-xs text-fg-muted">Saldo a favor de {{ periodLabelCap(data.previousBalance.period) }}: {{ formatCOP(data.previousBalance.amount) }}.</p>
      </Card>

      <Card v-if="data.messages.length" data-testid="ica-messages">
        <template #header><h2 class="text-base font-semibold">Para revisar con tu contador</h2></template>
        <ul class="space-y-1 text-sm">
          <li v-for="(m, i) in data.messages" :key="i" class="flex gap-2"><span aria-hidden="true">•</span><span>{{ m }}</span></li>
        </ul>
      </Card>

      <FormCasillas v-if="data.form" :form="data.form" />
      <p v-else class="text-sm text-fg-muted" data-testid="ica-no-form">Sin formulario: los datos de {{ data.jurisdictionName }} aún no están cargados.</p>
    </div>
  </div>
</template>
