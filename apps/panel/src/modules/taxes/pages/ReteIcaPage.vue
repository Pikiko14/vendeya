<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, Building2, CalendarX2, Download, Wand2 } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import { toast } from '@/stores/toast';
import { daysUntil, friendlyError, periodLabelCap } from '../api';
import { defaultReteIcaPeriod, establishmentCities, taxesBApi, type CityRow, type Establishment, type ReteIcaLiquidation } from '../api-b';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import ReconciliationPanel from '../components/ReconciliationPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import UnverifiedBadge from '../components/UnverifiedBadge.vue';
import { useTaxesStore } from '../store';

/**
 * ReteICA practicada por ciudad (bimestral o mensual según la ciudad): lo que les retuviste de ICA a tus proveedores,
 * la regla de la ciudad (Medellín: 1,8 ‰ fija y base de 15 UVT) con la acción de alinear Compras, conciliación con
 * la cuenta 2368, borrador genérico y registro de la declaración municipal.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const establishments = shallowRef<Establishment[] | null>(null);
const cityRows = shallowRef<CityRow[]>([]);
const data = shallowRef<ReteIcaLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const aligning = ref(false);
const downloading = ref(false);

const cityCode = computed(() => (typeof route.params.cityCode === 'string' ? route.params.cityCode : ''));
const periodParam = computed(() => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''));
const cities = computed(() => establishmentCities(establishments.value ?? []));
const reteIcaPeriodicity = (code: string) => cityRows.value.find((c) => c.cityCode === code)?.reteIca?.periodicity ?? 'BIMESTRAL';

const cityModel = computed({
  get: () => cityCode.value,
  set: (c: string) => void router.push({ name: 'taxes-reteica', params: { cityCode: c, period: defaultReteIcaPeriod(reteIcaPeriodicity(c)) } }),
});
const period = computed({
  get: () => periodParam.value,
  set: (p: string) => void router.push({ name: 'taxes-reteica', params: { cityCode: cityCode.value, period: p } }),
});

async function loadRefs() {
  if (establishments.value) return;
  const [e, c] = await Promise.all([taxesBApi.establishments().catch(() => null), taxesBApi.cities().catch(() => [])]);
  establishments.value = e?.establishments ?? [];
  cityRows.value = Array.isArray(c) ? c : [];
}

async function load() {
  loading.value = true;
  error.value = null;
  await loadRefs();
  const code = cityCode.value || cities.value[0]?.code;
  if (!code) {
    loading.value = false;
    return;
  }
  if (!cityCode.value || !periodParam.value) return void router.replace({ name: 'taxes-reteica', params: { cityCode: code, period: periodParam.value || defaultReteIcaPeriod(reteIcaPeriodicity(code)) } });
  try {
    data.value = await taxesBApi.reteica(cityCode.value, periodParam.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular la ReteICA de esta ciudad');
  } finally {
    loading.value = false;
  }
}
watch(() => [cityCode.value, periodParam.value] as const, load, { immediate: true });

const cityOptions = computed(() => {
  const opts = cities.value.map((c) => ({ value: c.code, label: c.name }));
  if (cityCode.value && !opts.some((o) => o.value === cityCode.value)) opts.push({ value: cityCode.value, label: data.value?.jurisdictionName ?? cityCode.value });
  return opts;
});
const canAlign = computed(() => store.canManage && !!data.value && !data.value.rule.ok && !!data.value.rule.suggestedPerMil);

async function align() {
  aligning.value = true;
  try {
    const r = await taxesBApi.alignReteIca(cityCode.value);
    toast.success('Compras quedó con la tarifa de la ciudad', `${r.cityName}: ${r.reteIcaPerMil.toLocaleString('es-CO')} por mil${r.reteIcaMinGoodsUvt ? ` desde ${r.reteIcaMinGoodsUvt} UVT` : ''}.`);
    await load();
  } catch (e) {
    toast.error('No se pudo ajustar la tarifa', friendlyError(e));
  } finally {
    aligning.value = false;
  }
}

async function download() {
  downloading.value = true;
  try {
    await taxesBApi.downloadReteIca(cityCode.value, period.value);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('ReteICA que practicas', 'ReteICA practicada · declaración municipal')" description="Lo que les retuviste de ICA a tus proveedores al pagarles. Se declara y se paga a la ciudad.">
      <template #actions>
        <div v-if="cityOptions.length" class="flex flex-wrap items-center gap-2">
          <Select id="tax-reteica-city" v-model="cityModel" :options="cityOptions" aria-label="Ciudad" class="min-w-[10rem]" />
          <PeriodPicker v-if="period" v-model="period" obligation="RETEICA" :periodicity="data?.periodicity ?? reteIcaPeriodicity(cityCode)" />
        </div>
      </template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="!cityOptions.length" :icon="Building2" title="Registra tus establecimientos" description="La ReteICA se declara en la ciudad de cada sede. Registra tus establecimientos para verla.">
      <Button :to="{ name: 'settings-locations' }">Completar mis sedes</Button>
    </EmptyState>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar la ReteICA" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" />
      <Alert v-if="!data.agent" variant="info" title="No practicas ReteICA">
        Según tu configuración de Compras no les retienes ICA a tus proveedores. Si esto cambió, actualízalo en
        <RouterLink :to="{ name: 'purchases-settings' }" class="font-medium text-primary hover:underline">Compras → Configuración</RouterLink>.
      </Alert>
      <Alert v-if="data.calendarMessage" variant="warning" :icon="CalendarX2" title="Calendario de la ciudad sin cargar" data-testid="reteica-calendar-missing">{{ data.calendarMessage }}</Alert>
      <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El periodo aún no termina: el valor puede cambiar.' }}</Alert>

      <Card data-testid="reteica-rule">
        <template #header><h2 class="text-base font-semibold">Regla de {{ data.jurisdictionName }}</h2></template>
        <p class="text-sm">
          <template v-if="data.rule.mode === 'FLAT'">Tarifa fija de <strong>{{ data.rule.flatPerMil?.toLocaleString('es-CO') }} por mil</strong><template v-if="data.rule.minBaseUvt"> en pagos desde {{ data.rule.minBaseUvt }} UVT</template>, sin importar la actividad del proveedor.</template>
          <template v-else-if="data.rule.mode === 'ACTIVITY'">Se retiene con la tarifa de ICA de la actividad de cada proveedor: revísala proveedor por proveedor.</template>
          <template v-else>Aún no tenemos cargada la regla de ReteICA de esta ciudad.</template>
          <UnverifiedBadge v-if="data.rule.mode && !data.rule.verified" class="ml-1" :source="data.rule.source" />
        </p>
        <p v-if="data.rule.agents" class="mt-1 text-xs text-fg-muted">Quién retiene: {{ data.rule.agents }}</p>
        <p class="mt-1 text-xs text-fg-muted">Tu tarifa en Compras: {{ data.rule.merchantPerMil ? `${data.rule.merchantPerMil.toLocaleString('es-CO')} por mil` : 'sin tarifa' }}.</p>
        <div v-if="!data.rule.ok" class="mt-3 flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm sm:flex-row sm:items-center" data-testid="reteica-rule-warning">
          <AlertTriangle class="hidden h-4 w-4 shrink-0 text-warning sm:block" aria-hidden="true" />
          <p class="min-w-0 flex-1">{{ data.rule.message }}</p>
          <Button v-if="canAlign" size="sm" :loading="aligning" data-testid="reteica-align" @click="align">
            <Wand2 class="h-3.5 w-3.5" aria-hidden="true" /> Usar {{ data.rule.suggestedPerMil?.toLocaleString('es-CO') }} por mil en Compras
          </Button>
        </div>
      </Card>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card data-testid="reteica-summary">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">{{ data.jurisdictionName }} · {{ periodLabelCap(data.period) }}</h2>
              <div class="flex items-center gap-2">
                <StatusBadge :status="data.declaration?.status" />
                <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
              </div>
            </div>
          </template>
          <p v-if="!data.required" class="mb-3 rounded-lg bg-success/5 p-3 text-sm">No practicaste ReteICA en este periodo: no tienes que presentar la declaración.</p>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between"><dt>{{ store.term('Pagos a los que les retuviste', 'Base') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.base) }}</dd></div>
            <div class="flex justify-between"><dt>{{ store.term('Retuviste', 'ReteICA practicada') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.practiced) }}</dd></div>
            <div v-if="data.totals.annulled" class="flex justify-between"><dt>{{ store.term('Devuelto por anulaciones', 'ReteICA anulada') }}</dt><dd class="tabular-nums">−{{ formatCOP(data.totals.annulled) }}</dd></div>
            <div class="flex justify-between border-t border-border pt-1 text-base font-semibold" data-testid="reteica-result">
              <dt>{{ store.term('Le pagas a la ciudad', 'Total a pagar (casilla 21)') }}</dt>
              <dd class="tabular-nums">{{ formatCOP(data.result.toPay) }}</dd>
            </div>
          </dl>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button v-if="data.form" variant="outline" size="sm" :loading="downloading" @click="download"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
          </div>
        </Card>
        <DeclarationPanel
          obligation="RETEICA"
          :period="data.period"
          :period-end="data.to"
          :ended="data.ended"
          :due-date="data.dueDate"
          :days-left="daysUntil(data.dueDate)"
          :draft-amount-due="data.result.toPay"
          :required="data.required"
          :jurisdiction="data.jurisdiction"
          :jurisdiction-name="data.jurisdictionName"
          @changed="load"
        />
      </div>

      <ReconciliationPanel
        :balanced="data.reconciliation.balanced"
        :complete="data.reconciliation.balanced"
        :messages="data.messages"
        :gaps="{ pendingPostings: 0 }"
        :document-differences="[]"
        :rows="[{ key: 'total', friendly: 'ReteICA por pagar', technical: 'Pasivo 2368', ledger: data.reconciliation.ledger, liquidation: data.reconciliation.liquidation }]"
      />

      <Card data-testid="reteica-details">
        <template #header><h2 class="text-base font-semibold">{{ store.term('¿A quién le retuviste?', 'Detalle por comprobante') }}</h2></template>
        <ul v-if="data.details.length" class="divide-y divide-border">
          <li v-for="(d, i) in data.details" :key="`${d.voucherId}-${i}`" class="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:justify-between">
            <div class="min-w-0">
              <p class="font-medium">{{ d.thirdPartyName ?? d.label }}</p>
              <p class="text-xs text-fg-muted">
                {{ accountingDay(d.date) }} · <TaxLink :to="d.links?.voucher">{{ d.voucher }}</TaxLink>
                <template v-if="d.links?.source"> · <TaxLink :to="d.links.source">Ver compra</TaxLink></template>
              </p>
            </div>
            <p class="text-right text-xs tabular-nums">
              Base {{ formatCOP(d.base) }}<template v-if="d.rate !== null"> · {{ (d.rate * 10).toLocaleString('es-CO', { maximumFractionDigits: 3 }) }} ‰</template> ·
              <strong :class="d.amount < 0 && 'text-fg-muted'">{{ formatCOP(d.amount) }}</strong>
            </p>
          </li>
        </ul>
        <p v-else class="text-sm text-fg-muted">No hay retenciones de ICA en el periodo.</p>
      </Card>

      <FormCasillas v-if="data.form" :form="data.form" />
    </div>
  </div>
</template>
