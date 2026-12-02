<script setup lang="ts">
import { formatCOP, TAX_B_MESSAGES } from '@vendeya/shared';
import { AlertTriangle, Download } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { daysUntil, friendlyError, periodLabelCap } from '../api';
import { bagsText, currentBimester, taxesBApi, type IncLiquidation } from '../api-b';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import ReconciliationPanel from '../components/ReconciliationPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import { useTaxesStore } from '../store';

/**
 * Impuesto nacional al consumo (8 % de restaurantes, cafeterías y bares) y bolsas plásticas del bimestre, formulario
 * 310: liquidación, quién es responsable (3.500 UVT, franquicias), conciliación con el libro y borrador.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const data = shallowRef<IncLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const downloading = ref(false);

const period = computed({
  get: () => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''),
  set: (p: string) => void router.push({ name: 'taxes-inc', params: { period: p } }),
});

async function load() {
  if (!period.value) return void router.replace({ name: 'taxes-inc', params: { period: currentBimester() } });
  loading.value = true;
  error.value = null;
  void store.ensureProfileB();
  try {
    data.value = await taxesBApi.inc(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular el impuesto al consumo');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const pb = computed(() => store.profileB);
const thresholdUvt = computed(() => pb.value?.incSuggestion?.thresholdUvt ?? 3500);
const reconRows = computed(() => {
  const r = data.value?.reconciliation;
  if (!r) return [];
  return [
    { key: 'inc', friendly: 'Impuesto al consumo', technical: 'INC por pagar (24950501)', ledger: r.ledger.inc, liquidation: r.liquidation.inc },
    { key: 'bags', friendly: 'Impuesto de bolsas', technical: 'Bolsas plásticas (24950502)', ledger: r.ledger.bags, liquidation: r.liquidation.bags },
  ];
});
const details = computed(() => (data.value?.details ?? []).filter((d) => d.inc || d.bagsTax || d.bags));

async function download() {
  downloading.value = true;
  try {
    await taxesBApi.downloadInc(period.value);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('Impuesto al consumo', 'Impuesto nacional al consumo · formulario 310')" description="El 8 % de las comidas y bebidas que vendes (restaurantes, cafeterías y bares) y el impuesto de las bolsas plásticas, cada dos meses.">
      <template #actions><PeriodPicker v-if="period" v-model="period" obligation="INC" /></template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar el impuesto al consumo" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" />
      <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El bimestre aún no termina: el valor puede cambiar.' }}</Alert>
      <Alert v-if="data.taxRegime === 'SIMPLE'" variant="info" title="Estás en el Régimen SIMPLE" data-testid="inc-simple">
        El impuesto al consumo de comidas y bebidas se suma a tu anticipo del SIMPLE (formulario 2593), no va en este formulario. Las bolsas plásticas sí se declaran aquí.
      </Alert>
      <Alert v-if="!data.responsible && !data.plasticBagsEnabled" variant="info" title="No tienes impuesto al consumo" data-testid="inc-not-responsible">
        {{ TAX_B_MESSAGES.NOT_INC_RESPONSIBLE }} Si esto cambió, actualízalo en <RouterLink :to="{ name: 'settings-fiscal', query: { campo: 'incResponsible' } }" class="font-medium text-primary hover:underline">tus datos fiscales</RouterLink>.
      </Alert>

      <Card data-testid="inc-thresholds">
        <template #header>
          <h2 class="flex items-center gap-1 text-base font-semibold">
            ¿Quién cobra impuesto al consumo?
            <HelpTip title="Impuesto al consumo" text="Restaurantes, cafeterías, bares y similares cobran 8 % en lugar de IVA sobre las comidas y bebidas que venden." />
          </h2>
        </template>
        <ul class="space-y-1 text-sm">
          <li>• Personas jurídicas (empresas) que venden comidas y bebidas: siempre.</li>
          <li>• Personas naturales: si sus ingresos del año anterior llegan a <strong>{{ thresholdUvt.toLocaleString('es-CO') }} UVT</strong><template v-if="pb?.incSuggestion?.thresholdPesos"> ({{ formatCOP(pb.incSuggestion.thresholdPesos) }})</template> o si tienen más de un local.</li>
          <li>• {{ TAX_B_MESSAGES.INC_FRANCHISE }}</li>
          <li>• Las bolsas plásticas pagan su propio impuesto aunque no seas responsable.</li>
        </ul>
        <p v-if="pb" class="mt-2 text-sm" data-testid="inc-your-case">
          <Badge :variant="pb.incResponsible ? 'primary' : 'outline'">{{ pb.incResponsible ? 'Eres responsable' : 'No eres responsable' }}</Badge>
          <span class="ml-1 text-fg-muted">{{ pb.incResponsibleConfirmed ? 'Lo confirmaste en tus datos tributarios.' : pb.incSuggestion.reason }}</span>
        </p>
      </Card>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card data-testid="inc-summary">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">{{ periodLabelCap(data.period) }}</h2>
              <div class="flex items-center gap-2">
                <StatusBadge :status="data.declaration?.status" />
                <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
              </div>
            </div>
          </template>
          <p v-if="!data.required" class="mb-3 rounded-lg bg-success/5 p-3 text-sm">No tuviste impuesto al consumo ni bolsas en este bimestre: no tienes que presentar el formulario 310.</p>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between"><dt>{{ store.term('Ventas de comidas y bebidas', 'Base gravada al 8 % (casilla 27)') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.base) }}</dd></div>
            <div class="flex justify-between"><dt>{{ store.term('Impuesto al consumo (8 %)', 'INC generado (casilla 34)') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.inc) }}</dd></div>
            <div class="flex justify-between" data-testid="inc-bags">
              <dt>{{ store.term('Bolsas plásticas', 'Impuesto a las bolsas plásticas') }} <span class="text-xs text-fg-muted">({{ bagsText(data.totals.bags, data.totals.bagRate) }})</span></dt>
              <dd class="tabular-nums">{{ formatCOP(data.totals.bagsTax) }}</dd>
            </div>
            <div class="flex justify-between border-t border-border pt-1 text-base font-semibold" data-testid="inc-result">
              <dt>{{ store.term('Le pagas a la DIAN', 'Total a pagar (casilla 52)') }}</dt>
              <dd class="tabular-nums">{{ formatCOP(data.result.toPay) }}</dd>
            </div>
          </dl>
          <p v-if="data.totals.bags" class="mt-2 text-xs text-fg-muted">
            <RouterLink :to="{ name: 'taxes-bags', params: { period: data.period } }" class="font-medium text-primary hover:underline">Ver de dónde salen las bolsas</RouterLink>
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button v-if="data.form" variant="outline" size="sm" :loading="downloading" data-testid="inc-pdf" @click="download"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
          </div>
        </Card>
        <DeclarationPanel
          obligation="INC"
          :period="data.period"
          :period-end="data.to"
          :ended="data.ended"
          :due-date="data.dueDate"
          :days-left="daysUntil(data.dueDate)"
          :draft-amount-due="data.result.toPay"
          :required="data.required"
          @changed="load"
        />
      </div>

      <ReconciliationPanel
        :balanced="data.reconciliation.balanced"
        :complete="data.reconciliation.balanced && !data.reconciliation.documentDifferences.length"
        :messages="data.messages"
        :gaps="{ pendingPostings: 0 }"
        :document-differences="data.reconciliation.documentDifferences"
        :rows="reconRows"
      />

      <Card data-testid="inc-details">
        <template #header><h2 class="text-base font-semibold">{{ store.term('Ventas con impuesto al consumo o bolsas', 'Detalle por comprobante') }}</h2></template>
        <ul v-if="details.length" class="divide-y divide-border">
          <li v-for="d in details" :key="d.voucherId" class="py-2 text-sm">
            <div class="flex flex-col gap-1 sm:flex-row sm:justify-between">
              <div class="min-w-0">
                <p class="font-medium">{{ d.description }}<Badge v-if="d.reversal" variant="outline" class="ml-1">Anulación</Badge></p>
                <p class="text-xs text-fg-muted">
                  {{ accountingDay(d.date) }} · <TaxLink :to="d.links?.voucher">{{ d.voucher }}</TaxLink>
                  <template v-if="d.links?.source"> · <TaxLink :to="d.links.source">Ver venta</TaxLink></template>
                </p>
              </div>
              <p class="text-right text-xs tabular-nums">
                <template v-if="d.inc">Consumo {{ formatCOP(d.inc) }}</template>
                <template v-if="d.inc && d.bags"> · </template>
                <template v-if="d.bags">{{ d.bags }} bolsa{{ d.bags === 1 ? '' : 's' }}: {{ formatCOP(d.bagsTax) }}</template>
              </p>
            </div>
            <ul v-if="d.warnings?.length" class="mt-1 text-xs text-warning"><li v-for="(w, k) in d.warnings" :key="k">{{ w }}</li></ul>
          </li>
        </ul>
        <p v-else class="text-sm text-fg-muted">No hay ventas con impuesto al consumo ni bolsas en el bimestre.</p>
      </Card>

      <FormCasillas v-if="data.form" :form="data.form" />
    </div>
  </div>
</template>
