<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, ChevronDown, Download, FileSpreadsheet } from 'lucide-vue-next';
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
import {
  currentIvaPeriod,
  daysUntil,
  friendlyError,
  IVA_KIND_LABELS,
  IVA_TAB_KINDS,
  itemAmounts,
  liquidationSteps,
  periodLabelCap,
  taxesApi,
  todayISO,
  type IvaLiquidation,
  type IvaTab,
} from '../api';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import ReconciliationPanel from '../components/ReconciliationPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import { useTaxesStore } from '../store';

/**
 * IVA del periodo (formulario 300): liquidación en lenguaje sencillo, detalle por comprobante con enlace al documento
 * de origen, conciliación con el libro, borrador casilla por casilla, descargas y registro de la declaración.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const data = shallowRef<IvaLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const tab = ref<IvaTab>('sales');
const expanded = ref<Set<string>>(new Set());
const downloading = ref<'pdf' | 'xlsx' | null>(null);

const period = computed({
  get: () => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''),
  set: (p: string) => void router.push({ name: 'taxes-iva', params: { period: p } }),
});

async function resolveDefault() {
  await Promise.all([store.ensureProfile(), store.ensureProfileB()]);
  // Régimen SIMPLE: el IVA se declara una vez al año (periodo AAAA).
  const p = store.isSimple ? todayISO().slice(0, 4) : currentIvaPeriod(store.profile?.periodicity);
  await router.replace({ name: 'taxes-iva', params: { period: p } });
}

async function load() {
  if (!period.value) return void resolveDefault();
  loading.value = true;
  error.value = null;
  try {
    data.value = await taxesApi.iva(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular el IVA de este periodo');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const steps = computed(() => (data.value ? liquidationSteps(data.value.totals, store.accountantMode).filter((s) => s.key === 'generated' || s.key === 'deductible' || s.amount) : []));
const favor = computed(() => (data.value ? data.value.result.saldoAFavor > 0 && !data.value.result.toPay : false));

const tabs = computed(() => {
  const d = data.value?.details ?? [];
  const count = (t: IvaTab) => d.filter((i) => IVA_TAB_KINDS[t].includes(i.kind)).length;
  return [
    { value: 'sales' as const, label: store.term('Ventas', 'Ventas y devoluciones'), count: count('sales') },
    { value: 'purchases' as const, label: store.term('Compras y gastos', 'Compras y devoluciones'), count: count('purchases') },
    { value: 'reteiva' as const, label: store.term('Te retuvieron', 'ReteIVA sufrida'), count: count('reteiva') },
    ...(count('manual') ? [{ value: 'manual' as const, label: 'Manuales', count: count('manual') }] : []),
  ];
});
const items = computed(() => (data.value?.details ?? []).filter((i) => IVA_TAB_KINDS[tab.value].includes(i.kind)));
function toggle(id: string) {
  const s = new Set(expanded.value);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  expanded.value = s;
}

const reconRows = computed(() => {
  const r = data.value?.reconciliation;
  if (!r) return [];
  return [
    { key: 'gen', friendly: 'IVA que cobraste', technical: 'IVA generado (240801)', ledger: r.ledger.generated, liquidation: r.liquidation.generated },
    { key: 'ded', friendly: 'IVA de tus compras', technical: 'IVA descontable (240802)', ledger: r.ledger.deductible, liquidation: r.liquidation.deductible },
    { key: 'rete', friendly: 'Retenciones de IVA que te hicieron', technical: 'ReteIVA sufrida (135517)', ledger: r.ledger.reteIva, liquidation: r.liquidation.reteIva },
  ];
});
const reteIvaPeriods = computed(() => data.value?.reteIvaWindow.filter((w) => w.included).map((w) => w.period));

async function download(format: 'pdf' | 'xlsx') {
  downloading.value = format;
  try {
    await taxesApi.downloadIva(period.value, format);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = null;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('IVA del periodo', 'IVA · formulario 300')" description="Lo que le debes a la DIAN por IVA: el que cobraste en tus ventas menos el que pagaste en tus compras.">
      <template #actions>
        <PeriodPicker v-if="period" v-model="period" obligation="IVA" :periodicity="data?.periodicity ?? store.profile?.periodicity" />
      </template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /><Skeleton class="h-64" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar el IVA" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" />

      <Alert v-if="!data.matchesProfile" variant="warning" title="Este periodo no es el de tu periodicidad">
        Tu perfil dice que declaras {{ data.periodicityLabel ?? 'con otra periodicidad' }}. Revisa en
        <RouterLink :to="{ name: 'settings-fiscal', query: { campo: 'ivaPeriodicity' } }" class="font-medium text-primary hover:underline">tus datos fiscales</RouterLink>.
      </Alert>
      <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El periodo aún no termina: el valor puede cambiar con nuevas ventas y compras.' }}</Alert>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card data-testid="iva-liquidation">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">{{ periodLabelCap(data.period) }}</h2>
              <div class="flex items-center gap-2">
                <StatusBadge :status="data.declaration?.status" />
                <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
              </div>
            </div>
          </template>
          <dl class="space-y-2 text-sm">
            <div v-for="s in steps" :key="s.key" class="flex items-start justify-between gap-3" :data-testid="`iva-step-${s.key}`">
              <dt class="flex items-center gap-1">
                <span class="w-4 text-center font-semibold text-fg-muted" aria-hidden="true">{{ s.sign === '+' ? '' : '−' }}</span>
                {{ s.label }} <HelpTip :title="s.label" :text="s.help" />
              </dt>
              <dd class="tabular-nums">{{ s.sign === '−' ? '−' : '' }}{{ formatCOP(s.amount) }}</dd>
            </div>
            <div class="flex items-start justify-between gap-3 border-t border-border pt-2 text-base font-semibold" data-testid="iva-result">
              <dt>{{ favor ? store.term('Te queda saldo a favor', 'Saldo a favor (casilla 93)') : store.term('Le pagas a la DIAN', 'Total saldo a pagar (casilla 88)') }}</dt>
              <dd :class="['tabular-nums', favor ? 'text-success' : '']">{{ formatCOP(favor ? data.result.saldoAFavor : data.result.toPay) }}</dd>
            </div>
          </dl>
          <p class="mt-2 text-xs text-fg-muted">
            Exacto: {{ formatCOP(favor ? data.totals.saldoAFavor : data.totals.toPay) }}. La DIAN pide los valores redondeados a miles.
            <template v-if="favor"> El saldo a favor se descuenta en tu siguiente declaración.</template>
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" :loading="downloading === 'pdf'" data-testid="iva-pdf" @click="download('pdf')"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
            <Button variant="outline" size="sm" :loading="downloading === 'xlsx'" data-testid="iva-xlsx" @click="download('xlsx')"><FileSpreadsheet class="h-3.5 w-3.5" aria-hidden="true" /> Excel para tu contador</Button>
          </div>
        </Card>

        <DeclarationPanel
          obligation="IVA"
          :period="data.period"
          :period-end="data.to"
          :ended="data.ended"
          :due-date="data.dueDate"
          :days-left="daysUntil(data.dueDate)"
          :draft-amount-due="data.result.toPay"
          :draft-saldo-a-favor="data.result.saldoAFavor"
          :rete-iva-periods="reteIvaPeriods"
          @changed="load"
        />
      </div>

      <Card v-if="data.reteIvaWindow.some((w) => w.suffered)" data-testid="iva-reteiva-window">
        <template #header>
          <div class="flex items-center gap-1">
            <h2 class="text-base font-semibold">{{ store.term('Retenciones de IVA que puedes descontar', 'ReteIVA imputable (casilla 85)') }}</h2>
            <HelpTip title="Retenciones de IVA" text="Puedes descontarlas en el periodo en que te las hicieron o en cualquiera de los dos siguientes. VendeYa usa las que aún no has descontado." />
          </div>
        </template>
        <ul class="divide-y divide-border text-sm">
          <li v-for="w in data.reteIvaWindow" :key="w.period" class="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{{ periodLabelCap(w.period) }}<span v-if="w.reason" class="block text-xs text-fg-muted">{{ w.reason }}</span></span>
            <span class="tabular-nums">{{ formatCOP(w.available) }} <Badge :variant="w.included ? 'success' : 'outline'" class="ml-1">{{ w.included ? 'Se descuenta aquí' : 'No se incluye' }}</Badge></span>
          </li>
        </ul>
      </Card>

      <ReconciliationPanel
        :balanced="data.reconciliation.balanced"
        :complete="data.reconciliation.complete"
        :messages="data.reconciliation.messages"
        :gaps="data.reconciliation.gaps"
        :document-differences="data.reconciliation.documentDifferences"
        :rows="reconRows"
        :excluded="data.excluded"
      />

      <Card data-testid="iva-details">
        <template #header>
          <h2 class="text-base font-semibold">{{ store.term('¿De dónde sale?', 'Detalle por comprobante') }}</h2>
          <p class="text-sm text-fg-muted">Cada venta, compra o retención que suma o resta en este IVA. Toca una para ver de dónde viene.</p>
        </template>
        <Tabs v-model="tab" :tabs="tabs" label="Tipo de movimiento" />
        <ul v-if="items.length" class="mt-3 divide-y divide-border rounded-lg border border-border" data-testid="iva-items">
          <li v-for="i in items" :key="i.voucherId" class="p-3 text-sm" :data-testid="`iva-item-${i.voucherId}`">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div class="min-w-0">
                <p class="font-medium">{{ i.description }}<span v-if="i.thirdPartyName" class="font-normal text-fg-muted"> · {{ i.thirdPartyName }}</span></p>
                <p class="text-xs text-fg-muted">
                  {{ accountingDay(i.date) }} · {{ store.term(IVA_KIND_LABELS[i.kind].friendly, IVA_KIND_LABELS[i.kind].technical) }} ·
                  <TaxLink :to="i.links?.voucher" :label="`Movimiento contable ${i.voucher}`">{{ i.voucher }}</TaxLink>
                  <template v-if="i.links?.source"> · <TaxLink :to="i.links.source">Ver documento</TaxLink></template>
                </p>
              </div>
              <div class="flex flex-wrap gap-x-3 gap-y-1 sm:justify-end">
                <span v-for="a in itemAmounts(i, store.accountantMode)" :key="a.key" :class="['tabular-nums', a.muted ? 'text-warning' : '']">
                  <span class="text-xs text-fg-muted">{{ a.label }}</span> {{ formatCOP(a.amount) }}
                </span>
              </div>
            </div>
            <p v-if="i.excludedReason" class="mt-1 text-xs text-warning">{{ i.excludedReason }}</p>
            <ul v-if="i.warnings?.length" class="mt-1 space-y-0.5 text-xs text-warning"><li v-for="(w, k) in i.warnings" :key="k">{{ w }}</li></ul>
            <button
              v-if="i.byRate?.length"
              type="button"
              class="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              :aria-expanded="expanded.has(i.voucherId)"
              :aria-controls="`iva-rates-${i.voucherId}`"
              @click="toggle(i.voucherId)"
            >
              Ver por tarifa <ChevronDown :class="['h-3 w-3 transition-transform', expanded.has(i.voucherId) && 'rotate-180']" aria-hidden="true" />
            </button>
            <table v-if="expanded.has(i.voucherId)" :id="`iva-rates-${i.voucherId}`" class="mt-2 w-full text-xs">
              <thead class="text-left text-fg-muted"><tr><th scope="col" class="font-medium">Tarifa</th><th scope="col" class="text-right font-medium">Base</th><th scope="col" class="text-right font-medium">IVA</th></tr></thead>
              <tbody>
                <tr v-for="r in i.byRate" :key="r.bucket">
                  <td>{{ r.rate !== null && r.rate !== undefined ? `${r.rate} %` : r.bucket }}</td>
                  <td class="text-right tabular-nums">{{ formatCOP(r.base) }}</td>
                  <td class="text-right tabular-nums">{{ formatCOP(r.iva) }}</td>
                </tr>
              </tbody>
            </table>
          </li>
        </ul>
        <p v-else class="mt-3 text-sm text-fg-muted">No hay movimientos de este tipo en el periodo.</p>
      </Card>

      <FormCasillas v-if="data.form" :form="data.form" />
      <Alert v-else variant="warning" title="Sin formulario">No hay una versión del formulario 300 configurada para este periodo.</Alert>

      <p v-if="store.accountantMode && data.previousBalance && data.previousBalance.source !== 'NONE'" class="text-xs text-fg-muted">
        Saldo a favor anterior ({{ formatCOP(data.previousBalance.amount) }}) tomado {{ data.previousBalance.source === 'DECLARATION' ? 'de la declaración presentada' : 'del cálculo' }} de {{ data.previousBalance.period ? periodLabelCap(data.previousBalance.period) : 'el periodo anterior' }}.
      </p>
    </div>
  </div>
</template>
