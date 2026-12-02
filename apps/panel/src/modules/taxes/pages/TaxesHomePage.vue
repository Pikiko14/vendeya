<script setup lang="ts">
import { formatCOP, parseTaxPeriod, type TaxObligation } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, BellRing, Building2, CalendarDays, CheckCircle2, HandCoins, Receipt, Undo2, UtensilsCrossed, Wallet } from 'lucide-vue-next';
import { computed, onMounted, ref, shallowRef } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import FiscalMissingNotices from '@/modules/fiscal/components/FiscalMissingNotices.vue';
import { dueText, dueTone, friendlyError, obligationRoute, obligationShort, taxesApi, taxLink, todayISO, type HomeCard, type TaxHome } from '../api';
import FileDeclarationDialog from '../components/FileDeclarationDialog.vue';
import PayDeclarationDialog from '../components/PayDeclarationDialog.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TaxDisclaimer from '../components/TaxDisclaimer.vue';
import { useTaxesStore } from '../store';

/** Inicio de Impuestos: tarjetas por obligación, estado de cada declaración, próximos vencimientos y avisos. */
const store = useTaxesStore();
const home = shallowRef<TaxHome | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    home.value = await taxesApi.home();
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar tus impuestos');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const ICONS = { IVA: Receipt, RETENCION: HandCoins, SUFFERED: Undo2, ICA: Building2, INC: UtensilsCrossed, SIMPLE: Wallet } as const;
const HELP: Record<HomeCard['kind'], { title: string; text: string; example?: string }> = {
  IVA: {
    title: 'IVA del periodo',
    text: 'El IVA que cobraste en tus ventas menos el IVA que pagaste en tus compras con factura válida. La diferencia se le paga a la DIAN.',
    example: 'Cobraste $190.000 de IVA y pagaste $120.000 en compras: pagas $70.000.',
  },
  RETENCION: {
    title: 'Retenciones del mes',
    text: 'Lo que les descontaste a tus proveedores al pagarles. No es tuyo: lo declaras y se lo pagas a la DIAN cada mes.',
    example: 'Compraste $1.000.000 y retuviste 2,5 %: le pagas $25.000 a la DIAN.',
  },
  SUFFERED: {
    title: 'Te retuvieron',
    text: 'Lo que tus clientes te descontaron y le pagaron a la DIAN por ti. Es un anticipo de tus impuestos: no lo pierdes, lo descuentas.',
  },
  ICA: {
    title: 'ICA de la ciudad',
    text: 'El impuesto de industria y comercio que le pagas a cada ciudad donde vendes: lo que vendió cada sede por la tarifa de su actividad, más avisos y bomberos, menos lo que te retuvieron.',
    example: 'Vendiste $10.000.000 en Bogotá con tarifa de 11,04 por mil: el ICA es $110.400.',
  },
  INC: {
    title: 'Impuesto al consumo',
    text: 'El 8 % de las comidas y bebidas (restaurantes, cafeterías y bares) y el impuesto de las bolsas plásticas que entregas. Se declara cada dos meses en el formulario 310.',
  },
  SIMPLE: {
    title: 'Anticipo del SIMPLE',
    text: 'En el Régimen SIMPLE pagas un anticipo cada dos meses que incluye el ICA de tus ciudades, y una declaración al año que descuenta esos anticipos.',
  },
};

/** Obligación detrás de una tarjeta (el SIMPLE bimestral es el anticipo; el anual, la declaración del año). */
const cardObligation = (c: HomeCard): TaxObligation | null => {
  if (!c.period || c.kind === 'SUFFERED') return null;
  if (c.kind === 'SIMPLE') return /^\d{4}$/.test(c.period) ? 'SIMPLE_ANUAL' : 'SIMPLE_ANTICIPO';
  if (c.kind === 'ICA' && !c.jurisdiction) return null;
  return c.kind;
};
type ActionCard = HomeCard & { obligation: TaxObligation; period: string };
const isObligation = (c: HomeCard) => !!cardObligation(c);
const asAction = (c: HomeCard): ActionCard => ({ ...c, obligation: cardObligation(c)!, period: c.period! });
const ended = (period?: string) => {
  const p = period ? parseTaxPeriod(period) : null;
  return !!p && p.to < todayISO();
};
const big = (c: HomeCard) => (c.kind !== 'SUFFERED' && !c.amount && (c.saldoAFavor ?? 0) > 0 ? c.saldoAFavor ?? 0 : c.amount);
const bigLabel = (c: HomeCard) => (c.kind === 'SUFFERED' ? 'en el año' : !c.amount && (c.saldoAFavor ?? 0) > 0 ? 'saldo a favor' : 'a pagar');

// Diálogos desde las tarjetas.
const fileCard = ref<ActionCard | null>(null);
const payCard = ref<ActionCard | null>(null);
const fileOpen = computed({ get: () => !!fileCard.value, set: (v) => !v && (fileCard.value = null) });
const payOpen = computed({ get: () => !!payCard.value, set: (v) => !v && (payCard.value = null) });

const upcoming = computed(() => home.value?.upcoming ?? []);
const declarations = computed(() => home.value?.declarations ?? []);
const alerts = computed(() => home.value?.alerts ?? []);
/** Si el API ya trae los datos fiscales que faltan, esos pasos se muestran una sola vez (con su enlace al campo exacto). */
const fiscalMissing = computed(() => home.value?.fiscalMissing);
const setupSteps = computed(() => {
  const all = [...(home.value?.setup ?? []), ...(home.value?.setupB ?? [])];
  return fiscalMissing.value?.length ? all.filter((s) => !s.action?.to?.startsWith('/configuracion/')) : all;
});
</script>

<template>
  <div>
    <PageHeader title="Impuestos" description="Tus declaraciones de IVA, retenciones, ICA, impuesto al consumo y Régimen SIMPLE, calculadas con lo que registras en VendeYa, listas para revisar con tu contador." />

    <div v-if="loading" class="space-y-3"><Skeleton class="h-16" /><div class="grid gap-3 sm:grid-cols-3"><Skeleton v-for="i in 3" :key="i" class="h-40" /></div></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar tus impuestos" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="home" class="space-y-6">
      <TaxDisclaimer :text="home.disclaimer" />

      <p v-if="home.regime === 'SIMPLE'" class="flex flex-wrap items-center gap-2 text-sm" data-testid="home-regime">
        <Badge variant="primary">Régimen SIMPLE</Badge>
        <span class="text-fg-muted">No presentas retención en la fuente ni ICA en cada ciudad, y el IVA es anual.</span>
        <RouterLink :to="{ name: 'taxes-simple' }" class="font-medium text-primary hover:underline">Ver el SIMPLE</RouterLink>
      </p>

      <FiscalMissingNotices v-if="fiscalMissing?.length" :items="fiscalMissing" />
      <section v-if="setupSteps.length" aria-label="Antes de empezar" class="space-y-2" data-testid="home-setup">
        <div v-for="(s, i) in setupSteps" :key="`${s.kind}-${i}`" class="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm sm:flex-row sm:items-center">
          <AlertTriangle class="hidden h-4 w-4 shrink-0 text-warning sm:block" aria-hidden="true" />
          <p class="min-w-0 flex-1">{{ s.message }}</p>
          <RouterLink v-if="s.action" :to="taxLink(s.action.to) ?? { name: 'taxes-profile' }" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            {{ s.action.label }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
          </RouterLink>
        </div>
      </section>

      <section aria-label="Tus impuestos" class="grid gap-3 md:grid-cols-3" data-testid="home-cards">
        <Card v-for="c in home.cards" :key="`${c.kind}-${c.jurisdiction ?? ''}-${c.period ?? ''}`" class="flex flex-col" :data-testid="`home-card-${c.kind}-${c.jurisdiction ? `${c.jurisdiction}-` : ''}${c.period ?? 'year'}`">
          <div class="flex items-start justify-between gap-2">
            <p class="flex items-center gap-1.5 text-sm font-medium text-fg-muted">
              <component :is="ICONS[c.kind]" class="h-4 w-4 text-primary" aria-hidden="true" /> {{ c.title }}
              <HelpTip :title="HELP[c.kind].title" :text="HELP[c.kind].text" :example="HELP[c.kind].example" />
            </p>
            <StatusBadge v-if="c.kind !== 'SUFFERED'" :status="c.status" />
          </div>
          <p class="mt-2 text-2xl font-semibold tabular-nums" :class="bigLabel(c) === 'saldo a favor' ? 'text-success' : ''">
            {{ formatCOP(big(c)) }} <span class="text-sm font-normal text-fg-muted">{{ bigLabel(c) }}</span>
          </p>
          <p class="text-sm" data-testid="home-card-text">{{ c.text }}</p>
          <p v-if="c.periodLabel" class="text-xs text-fg-muted">{{ c.periodLabel }}<template v-if="c.kind === 'INC' && c.bags"> · {{ c.bags }} bolsa{{ c.bags === 1 ? '' : 's' }}</template></p>
          <div class="mt-2 flex flex-wrap gap-1">
            <Badge v-if="c.estimated" variant="outline" title="El periodo no ha terminado: el valor puede cambiar.">Estimado</Badge>
            <Badge v-if="c.kind !== 'SUFFERED' && c.status !== 'PAID' && c.dueDate" :variant="dueTone(c.daysLeft, c.status)">{{ dueText(c.daysLeft, c.dueDate) }}</Badge>
            <Badge v-if="c.reconciled === false" variant="warning">Revisa la conciliación</Badge>
          </div>
          <ul v-if="c.warnings?.length" class="mt-2 space-y-0.5 text-xs text-warning">
            <li v-for="(w, i) in c.warnings" :key="i">{{ w }}</li>
          </ul>
          <div class="mt-auto flex flex-wrap gap-2 pt-3">
            <Button v-if="c.link" size="sm" variant="outline" :to="taxLink(c.link) ?? undefined">Ver detalle</Button>
            <template v-if="store.canManage && isObligation(c)">
              <Button v-if="c.status === 'PENDING' && ended(c.period)" size="sm" data-testid="home-file" @click="fileCard = asAction(c)">Registrar presentación</Button>
              <Button v-else-if="c.status === 'FILED' && c.amount > 0" size="sm" data-testid="home-pay" @click="payCard = asAction(c)">Registrar pago</Button>
            </template>
          </div>
        </Card>
        <p v-if="!home.cards.length" class="text-sm text-fg-muted md:col-span-3">Con tus datos actuales no tienes declaraciones por presentar.</p>
      </section>

      <div class="grid gap-3 lg:grid-cols-2">
        <Card data-testid="home-upcoming">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="flex items-center gap-1.5 text-base font-semibold"><CalendarDays class="h-4 w-4 text-primary" aria-hidden="true" /> Próximos vencimientos</h2>
              <RouterLink :to="{ name: 'taxes-calendar' }" class="text-sm font-medium text-primary hover:underline">Ver calendario</RouterLink>
            </div>
          </template>
          <ul v-if="upcoming.length" class="divide-y divide-border">
            <li v-for="o in upcoming" :key="`${o.obligation}-${o.jurisdiction ?? ''}-${o.period}`" class="flex flex-wrap items-center gap-2 py-2 text-sm">
              <div class="min-w-0 flex-1">
                <RouterLink :to="taxLink(o.link) ?? obligationRoute(o.obligation, o.period, o.jurisdiction)" class="font-medium hover:underline">{{ obligationShort(o.obligation, o.jurisdictionName) }} · {{ o.periodLabel }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ o.dueDate ? accountingDay(o.dueDate) : 'Fecha por confirmar' }}<template v-if="o.amountDue"> · {{ formatCOP(o.amountDue) }}</template></p>
              </div>
              <Badge :variant="dueTone(o.daysLeft, o.status)">{{ dueText(o.daysLeft, o.dueDate) }}</Badge>
              <StatusBadge :status="o.status" />
            </li>
          </ul>
          <p v-else class="flex items-center gap-2 text-sm text-fg-muted"><CheckCircle2 class="h-4 w-4 text-success" aria-hidden="true" /> No tienes vencimientos en los próximos 60 días.</p>
        </Card>

        <Card data-testid="home-declarations">
          <template #header><h2 class="text-base font-semibold">Tus declaraciones</h2></template>
          <ul v-if="declarations.length" class="divide-y divide-border">
            <li v-for="d in declarations" :key="`${d.obligation}-${d.jurisdiction ?? ''}-${d.period}`" class="flex flex-wrap items-center gap-2 py-2 text-sm">
              <div class="min-w-0 flex-1">
                <RouterLink :to="taxLink(d.link) ?? obligationRoute(d.obligation, d.period, d.jurisdiction)" class="font-medium hover:underline">{{ obligationShort(d.obligation, d.jurisdictionName) }} · {{ d.periodLabel ?? d.period }}</RouterLink>
                <p class="text-xs text-fg-muted">
                  <template v-if="d.formNumber">Formulario {{ d.formNumber }}</template>
                  <template v-if="d.amountDue"> · {{ formatCOP(d.amountDue) }}</template>
                  <template v-else-if="d.saldoAFavor"> · saldo a favor {{ formatCOP(d.saldoAFavor) }}</template>
                </p>
              </div>
              <StatusBadge :status="d.status" />
            </li>
          </ul>
          <p v-else class="text-sm text-fg-muted">Aún no has registrado declaraciones. Cuando presentes una en la DIAN, regístrala aquí.</p>
        </Card>
      </div>

      <Card v-if="alerts.length" data-testid="home-alerts">
        <template #header><h2 class="flex items-center gap-1.5 text-base font-semibold"><BellRing class="h-4 w-4 text-primary" aria-hidden="true" /> Avisos enviados</h2></template>
        <ul class="divide-y divide-border">
          <li v-for="a in alerts.slice(0, 5)" :key="a.id" class="py-2 text-sm">
            <p>{{ a.message }}</p>
            <p class="text-xs text-fg-muted">{{ accountingDay(a.createdAt.slice(0, 10)) }}</p>
          </li>
        </ul>
      </Card>
    </div>

    <FileDeclarationDialog
      v-if="fileCard"
      v-model:open="fileOpen"
      :obligation="fileCard.obligation"
      :period="fileCard.period"
      :period-end="parseTaxPeriod(fileCard.period)?.to"
      :draft-amount-due="fileCard.amount"
      :draft-saldo-a-favor="fileCard.saldoAFavor ?? 0"
      :jurisdiction="fileCard.jurisdiction"
      :jurisdiction-name="fileCard.jurisdictionName"
      @filed="load"
    />
    <PayDeclarationDialog
      v-if="payCard"
      v-model:open="payOpen"
      :obligation="payCard.obligation"
      :period="payCard.period"
      :amount-due="payCard.amount"
      :jurisdiction="payCard.jurisdiction"
      :jurisdiction-name="payCard.jurisdictionName"
      @paid="load"
    />
  </div>
</template>
