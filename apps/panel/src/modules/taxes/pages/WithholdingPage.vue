<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, Download, FileSpreadsheet } from 'lucide-vue-next';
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
import { currentWithholdingPeriod, daysUntil, friendlyError, periodLabelCap, taxesApi, type WithholdingLiquidation } from '../api';
import DeclarationPanel from '../components/DeclarationPanel.vue';
import FormCasillas from '../components/FormCasillas.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import ReconciliationPanel from '../components/ReconciliationPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import { useTaxesStore } from '../store';

/** Retención en la fuente del mes (formulario 350): por concepto, detalle por compra, conciliación, borrador y descargas. */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const data = shallowRef<WithholdingLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const downloading = ref<'pdf' | 'xlsx' | null>(null);

const period = computed({
  get: () => (typeof route.params.period === 'string' ? route.params.period : ''),
  set: (p: string) => void router.push({ name: 'taxes-withholding', params: { period: p } }),
});

async function load() {
  if (!period.value) return void router.replace({ name: 'taxes-withholding', params: { period: currentWithholdingPeriod() } });
  loading.value = true;
  error.value = null;
  try {
    data.value = await taxesApi.withholding(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular las retenciones de este mes');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const kindLabel = (k: string) => (k === 'RETEIVA' ? store.term('Retención de IVA', 'ReteIVA') : store.term('Retención en la fuente', 'Retefuente (renta)'));
const reconRows = computed(() => {
  const r = data.value?.reconciliation;
  if (!r) return [];
  return [{ key: 'total', friendly: 'Retenciones por pagar', technical: 'Pasivos 2365 + 2367', ledger: r.ledger.retefuente + r.ledger.reteiva, liquidation: r.liquidation.total }];
});

async function download(format: 'pdf' | 'xlsx') {
  downloading.value = format;
  try {
    await taxesApi.downloadWithholding(period.value, format);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  } finally {
    downloading.value = null;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.term('Retenciones del mes', 'Retención en la fuente · formulario 350')" description="Lo que les descontaste a tus proveedores al pagarles. Se declara y se paga a la DIAN cada mes.">
      <template #actions><PeriodPicker v-if="period" v-model="period" obligation="RETENCION" /></template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar las retenciones" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" />
      <Alert v-if="data.estimated" variant="info" title="Valor estimado">{{ data.estimatedNote || 'El mes aún no termina: el valor puede cambiar.' }}</Alert>
      <Alert v-if="data.profile && !data.profile.withholdingAgent && !data.profile.reteIvaAgent" variant="info" title="No eres agente de retención">
        Según tus datos fiscales no practicas retenciones. Si esto cambió, actualízalo en
        <RouterLink :to="{ name: 'settings-fiscal', query: { campo: 'withholdingAgent' } }" class="font-medium text-primary hover:underline">Configuración › Datos fiscales</RouterLink>.
      </Alert>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card data-testid="wh-summary">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">{{ periodLabelCap(data.period) }}</h2>
              <div class="flex items-center gap-2">
                <StatusBadge :status="data.declaration?.status" />
                <span v-if="data.dueDate" class="text-xs text-fg-muted">Vence el {{ accountingDay(data.dueDate) }}</span>
              </div>
            </div>
          </template>
          <p v-if="!data.required" class="mb-3 rounded-lg bg-success/5 p-3 text-sm">No hubo retenciones este mes: no tienes que presentar el formulario 350.</p>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[26rem] text-sm" data-testid="wh-concepts">
              <caption class="sr-only">Retenciones por concepto</caption>
              <thead class="text-left text-xs text-fg-muted">
                <tr>
                  <th scope="col" class="py-1 pr-2 font-medium">Concepto</th>
                  <th scope="col" class="py-1 pr-2 text-right font-medium">{{ store.term('Valor de las compras', 'Base') }}</th>
                  <th scope="col" class="py-1 text-right font-medium">Retenido</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <tr v-for="c in data.byConcept" :key="`${c.kind}-${c.concept}-${c.annulled ? 'a' : ''}`">
                  <th scope="row" class="py-1.5 pr-2 text-left font-normal">
                    {{ c.label }} <span class="block text-xs text-fg-muted">{{ kindLabel(c.kind) }}<template v-if="c.annulled"> · anulada</template></span>
                  </th>
                  <td class="py-1.5 pr-2 text-right tabular-nums">{{ formatCOP(c.base) }}</td>
                  <td :class="['py-1.5 text-right tabular-nums', c.annulled && 'text-fg-muted']">{{ c.annulled ? '−' : '' }}{{ formatCOP(c.amount) }}</td>
                </tr>
                <tr v-if="!data.byConcept.length"><td colspan="3" class="py-2 text-fg-muted">Sin retenciones en el mes.</td></tr>
              </tbody>
            </table>
          </div>
          <dl class="mt-3 space-y-1 border-t border-border pt-2 text-sm">
            <div class="flex justify-between"><dt>{{ kindLabel('RETEFUENTE') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.retefuente) }}</dd></div>
            <div class="flex justify-between"><dt>{{ kindLabel('RETEIVA') }}</dt><dd class="tabular-nums">{{ formatCOP(data.totals.reteiva) }}</dd></div>
            <div class="flex justify-between text-base font-semibold" data-testid="wh-result">
              <dt>{{ store.term('Le pagas a la DIAN', 'Total a pagar (casilla 87)') }}</dt>
              <dd class="tabular-nums">{{ formatCOP(data.result.toPay) }}</dd>
            </div>
          </dl>
          <p v-if="data.totals.reteIcaInformative" class="mt-2 flex items-center gap-1 text-xs text-fg-muted">
            ReteICA del mes: {{ formatCOP(data.totals.reteIcaInformative) }} (no va en este formulario: es del municipio).
            <HelpTip title="ReteICA" text="La retención de industria y comercio se declara ante tu municipio, no ante la DIAN." />
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" :loading="downloading === 'pdf'" data-testid="wh-pdf" @click="download('pdf')"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Borrador en PDF</Button>
            <Button variant="outline" size="sm" :loading="downloading === 'xlsx'" data-testid="wh-xlsx" @click="download('xlsx')"><FileSpreadsheet class="h-3.5 w-3.5" aria-hidden="true" /> Excel para tu contador</Button>
          </div>
        </Card>

        <DeclarationPanel
          obligation="RETENCION"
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
        :complete="data.reconciliation.complete"
        :messages="data.reconciliation.messages"
        :gaps="data.reconciliation.gaps"
        :document-differences="data.reconciliation.documentDifferences"
        :rows="reconRows"
      />

      <Card data-testid="wh-details">
        <template #header><h2 class="text-base font-semibold">{{ store.term('¿A quién le retuviste?', 'Detalle por comprobante') }}</h2></template>
        <ul v-if="data.details.length" class="divide-y divide-border">
          <li v-for="d in data.details" :key="d.voucherId" class="py-2 text-sm">
            <div class="flex flex-col gap-1 sm:flex-row sm:justify-between">
              <div class="min-w-0">
                <p class="font-medium">{{ d.thirdPartyName ?? d.description }}</p>
                <p class="text-xs text-fg-muted">
                  {{ accountingDay(d.date) }} · <TaxLink :to="d.links?.voucher">{{ d.voucher }}</TaxLink>
                  <template v-if="d.links?.source"> · <TaxLink :to="d.links.source">Ver compra</TaxLink></template>
                </p>
              </div>
              <ul class="text-right text-xs">
                <li v-for="(r, k) in d.rows" :key="k" class="tabular-nums">
                  {{ r.label }}<template v-if="r.rate !== null && r.rate !== undefined"> ({{ r.rate }} %)</template>: {{ formatCOP(r.amount) }}
                  <Badge v-if="r.annulled" variant="outline" class="ml-1">Anulada</Badge>
                </li>
              </ul>
            </div>
            <ul v-if="d.warnings?.length" class="mt-1 text-xs text-warning"><li v-for="(w, k) in d.warnings" :key="k">{{ w }}</li></ul>
          </li>
        </ul>
        <p v-else class="text-sm text-fg-muted">No hay retenciones en el mes.</p>
        <p class="mt-3 text-xs text-fg-muted">
          Tus proveedores necesitan el certificado de lo que les retuviste.
          <RouterLink :to="{ name: 'taxes-certificates' }" class="font-medium text-primary hover:underline">Ver certificados</RouterLink>
        </p>
      </Card>

      <FormCasillas v-if="data.form" :form="data.form" />
    </div>
  </div>
</template>
