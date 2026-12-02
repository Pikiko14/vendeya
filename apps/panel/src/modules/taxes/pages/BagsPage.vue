<script setup lang="ts">
import { formatCOP, TAX_B_MESSAGES } from '@vendeya/shared';
import { AlertTriangle, ShoppingBag } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyError, periodLabelCap } from '../api';
import { bagsText, currentBimester, taxesBApi, type IncLiquidation } from '../api-b';
import PeriodPicker from '../components/PeriodPicker.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import TaxLink from '../components/TaxLink.vue';
import UnverifiedBadge from '../components/UnverifiedBadge.vue';
import { useTaxesStore } from '../store';

/**
 * Impuesto a las bolsas plásticas del bimestre: bolsas × tarifa del año, de qué ventas salen (POS y pedidos) y cómo
 * cobrarlo (el impuesto no se suma solo al precio: se vende la bolsa como producto). Se declara en el 310.
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();

const data = shallowRef<IncLiquidation | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

const period = computed({
  get: () => (typeof route.params.period === 'string' && route.params.period ? route.params.period.toUpperCase() : ''),
  set: (p: string) => void router.push({ name: 'taxes-bags', params: { period: p } }),
});

async function load() {
  if (!period.value) return void router.replace({ name: 'taxes-bags', params: { period: currentBimester() } });
  loading.value = true;
  error.value = null;
  void store.ensureProfileB();
  try {
    data.value = await taxesBApi.inc(period.value);
  } catch (e) {
    data.value = null;
    error.value = friendlyError(e, 'No pudimos calcular el impuesto de bolsas');
  } finally {
    loading.value = false;
  }
}
watch(period, load, { immediate: true });

const sales = computed(() => (data.value?.details ?? []).filter((d) => d.bags || d.bagsTax));
const rate = computed(() => data.value?.totals.bagRate ?? store.profileB?.bagRate.rate ?? null);
const rateInfo = computed(() => store.profileB?.bagRate ?? null);
</script>

<template>
  <div>
    <PageHeader title="Bolsas plásticas" description="El impuesto por cada bolsa plástica que entregas en tus ventas. Se declara cada dos meses en el formulario 310.">
      <template #actions><PeriodPicker v-if="period" v-model="period" obligation="INC" /></template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-14" /><Skeleton class="h-40" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos mostrar las bolsas" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="data" class="space-y-5">
      <TaxDisclaimer :text="data.disclaimer" short />
      <Alert v-if="!data.plasticBagsEnabled" variant="info" title="No tienes activado el impuesto de bolsas" data-testid="bags-disabled">
        {{ TAX_B_MESSAGES.BAGS_DISABLED }}
        <RouterLink :to="{ name: 'settings-fiscal', query: { campo: 'plasticBagsEnabled' } }" class="font-medium text-primary hover:underline">Activarlo en Datos fiscales</RouterLink>
      </Alert>
      <Alert v-if="!rate" variant="warning" title="Falta la tarifa del año">{{ TAX_B_MESSAGES.BAG_RATE_MISSING }}</Alert>

      <Card data-testid="bags-summary">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-1.5 text-base font-semibold"><ShoppingBag class="h-4 w-4 text-primary" aria-hidden="true" /> {{ periodLabelCap(data.period) }}</h2>
            <StatusBadge :status="data.declaration?.status" />
          </div>
        </template>
        <p class="text-3xl font-semibold tabular-nums" data-testid="bags-total">{{ formatCOP(data.totals.bagsTax) }}</p>
        <p class="text-sm" data-testid="bags-formula">{{ bagsText(data.totals.bags, rate) }}</p>
        <p v-if="rateInfo" class="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          Tarifa {{ rateInfo.year }}: {{ rateInfo.rate ? formatCOP(rateInfo.rate) : 'sin cargar' }} por bolsa.
          <UnverifiedBadge v-if="rateInfo.rate && !rateInfo.verified" :source="rateInfo.source" />
          <span v-if="store.accountantMode && rateInfo.source">Fuente: {{ rateInfo.source }}.</span>
        </p>
        <p v-if="data.totals.bagsComputed !== data.totals.bagsTax" class="mt-2 text-xs text-warning">
          Con la tarifa del año serían {{ formatCOP(data.totals.bagsComputed) }}; en tu contabilidad hay {{ formatCOP(data.totals.bagsTax) }}. Revísalo con tu contador.
        </p>
        <p class="mt-3 rounded-lg bg-muted/40 p-3 text-sm" data-testid="bags-price-note">
          <strong>El impuesto no se suma solo al precio de la venta.</strong> Para cobrárselo al cliente, crea un producto «Bolsa plástica» con el valor de la tarifa
          y véndelo junto con la compra, o inclúyelo en tus precios. VendeYa separa el impuesto del ingreso al contabilizar.
        </p>
        <p class="mt-3 text-sm">
          Se declara junto con el impuesto al consumo:
          <RouterLink :to="{ name: 'taxes-inc', params: { period: data.period } }" class="font-medium text-primary hover:underline">ver el formulario 310 del bimestre</RouterLink>.
        </p>
      </Card>

      <Card data-testid="bags-sales">
        <template #header><h2 class="text-base font-semibold">¿De dónde salen?</h2></template>
        <p class="mb-2 text-xs text-fg-muted">Las bolsas que registraste en el punto de venta (contador «Bolsas») y en los pedidos.</p>
        <ul v-if="sales.length" class="divide-y divide-border">
          <li v-for="d in sales" :key="d.voucherId" class="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:justify-between">
            <div class="min-w-0">
              <p class="font-medium">{{ d.description }}</p>
              <p class="text-xs text-fg-muted">
                {{ accountingDay(d.date) }} · <TaxLink :to="d.links?.voucher">{{ d.voucher }}</TaxLink>
                <template v-if="d.links?.source"> · <TaxLink :to="d.links.source">Ver venta</TaxLink></template>
              </p>
            </div>
            <p class="text-right tabular-nums">{{ d.bags }} bolsa{{ d.bags === 1 ? '' : 's' }} · {{ formatCOP(d.bagsTax) }}</p>
          </li>
        </ul>
        <p v-else class="text-sm text-fg-muted">No registraste bolsas en este bimestre.</p>
      </Card>
    </div>
  </div>
</template>
