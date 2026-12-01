<script setup lang="ts">
import { formatCOP, formatDate, PLAN_LABELS, type PlanCode, type PlanFeature } from '@vendeya/shared';
import { Check, CreditCard, Lock, Receipt, Sparkles } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { FEATURE_LABELS } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { billingApi, invoiceLabel, type PublicPlan, type SubscriptionInfo } from '@/modules/billing/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';

const auth = useAuthStore();
const router = useRouter();
const plans = ref<PublicPlan[]>([]);
const info = ref<SubscriptionInfo | null>(null);
const cycle = ref<'MONTHLY' | 'YEARLY'>('MONTHLY');
const busy = ref<string | null>(null);
const isOwner = computed(() => auth.hasRole('OWNER'));

async function load() {
  try {
    const [p, s] = await Promise.all([billingApi.plans(), billingApi.subscription()]);
    plans.value = p;
    info.value = s;
    cycle.value = s.subscription.billingCycle;
  } catch (e) {
    notifyError(e, 'No pudimos cargar tu plan');
  }
}
onMounted(load);

const currentCode = computed(() => info.value?.effective.code ?? auth.plan?.code);
const currentIdx = computed(() => plans.value.findIndex((p) => p.code === currentCode.value));
const price = (p: PublicPlan) => (cycle.value === 'YEARLY' ? p.priceYearly : p.priceMonthly);
const monthlyEq = (p: PublicPlan) => Math.round(p.priceYearly / 12);

const limits = computed(() => {
  const e = info.value?.effective;
  const u = info.value?.usage;
  if (!e || !u) return [];
  return [
    { label: 'Sedes', used: u.locations, max: e.maxLocations },
    { label: 'Productos (SKU)', used: u.skus, max: e.maxSkus },
    { label: 'Usuarios', used: u.users, max: e.maxUsers },
    { label: 'Números de WhatsApp', used: null, max: e.maxWhatsappNumbers },
    { label: 'Destinatarios de campañas al mes', used: null, max: e.campaignRecipientsMonthly },
    { label: 'Créditos de IA al mes', used: null, max: e.aiCreditsMonthly },
  ];
});
const features = Object.keys(FEATURE_LABELS) as PlanFeature[];
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? 'Ilimitado' : n.toLocaleString('es-CO'));

// Checkout
const pay = ref<{ reference: string; amount: number; plan: PublicPlan; mode?: string; checkoutUrl?: string } | null>(null);
async function choose(p: PublicPlan) {
  busy.value = p.code;
  try {
    const r = await billingApi.checkout(p.code as PlanCode, cycle.value);
    if (r.ok) {
      await auth.loadMe();
      toast.success(`Cambiaste al plan ${p.name}`);
      await load();
    } else if (r.reference) {
      pay.value = { reference: r.reference, amount: r.amount ?? price(p), plan: p, mode: r.mode, checkoutUrl: r.checkoutUrl };
    }
  } catch (e) {
    notifyError(e, 'No se pudo iniciar el pago');
  } finally {
    busy.value = null;
  }
}
function goPay() {
  if (!pay.value) return;
  // Pasarela real: solo se sigue un enlace al Web Checkout oficial de Wompi.
  if (pay.value.mode === 'live' && pay.value.checkoutUrl?.startsWith('https://checkout.wompi.co/')) {
    window.location.assign(pay.value.checkoutUrl);
    return;
  }
  void router.push({ name: 'billing-simulated', query: { ref: pay.value.reference } });
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Plan y facturación" description="Cambia de plan cuando quieras. Pagando anual tienes 2 meses gratis." />
    <Skeleton v-if="!info" class="h-48" />
    <template v-else>
      <Card>
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p class="text-sm text-fg-muted">Plan actual</p>
            <p class="mt-1 text-2xl font-semibold text-fg">{{ currentCode ? PLAN_LABELS[currentCode] : '' }}</p>
            <p class="mt-1 text-sm text-fg-muted">
              {{ info.subscription.billingCycle === 'YEARLY' ? 'Pago anual' : 'Pago mensual' }} · vigente hasta {{ formatDate(info.subscription.currentPeriodEnd) }}
            </p>
            <Badge v-if="info.effective.subscriptionStatus === 'EXPIRED'" variant="danger" class="mt-2">Suscripción vencida: funciones del plan Gratis</Badge>
            <Badge v-else-if="info.subscription.status === 'PAST_DUE'" variant="warning" class="mt-2">Pago pendiente</Badge>
          </div>
        </div>
        <dl class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="l in limits" :key="l.label" class="rounded-xl border border-border p-4">
            <dt class="text-xs text-fg-muted">{{ l.label }}</dt>
            <dd class="mt-1 text-lg font-semibold tabular-nums text-fg">
              <template v-if="l.used !== null">{{ l.used.toLocaleString('es-CO') }} <span class="text-sm font-normal text-fg-muted">de {{ fmt(l.max) }}</span></template>
              <template v-else>{{ fmt(l.max) }}</template>
            </dd>
            <div v-if="l.used !== null && l.max" class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div :class="cn('h-full rounded-full', l.used >= l.max ? 'bg-danger' : l.used / l.max >= 0.8 ? 'bg-warning' : 'bg-primary')" :style="{ width: `${Math.min(100, (l.used / l.max) * 100)}%` }" />
            </div>
          </div>
        </dl>
      </Card>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-fg">Planes</h2>
        <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Ciclo de pago">
          <button v-for="c in [{ v: 'MONTHLY', l: 'Mensual' }, { v: 'YEARLY', l: 'Anual · 2 meses gratis' }] as const" :key="c.v" type="button" role="radio" :aria-checked="cycle === c.v" :class="cn('rounded-md px-3 py-1.5 text-sm', cycle === c.v ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="cycle = c.v">
            {{ c.l }}
          </button>
        </div>
      </div>
      <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div v-for="(p, i) in plans" :key="p.code" :class="cn('flex flex-col rounded-xl border bg-surface p-5 shadow-card', i === currentIdx ? 'border-primary ring-2 ring-primary/20' : 'border-border')">
          <div class="flex items-center justify-between">
            <p class="font-semibold text-fg">{{ p.name }}</p>
            <Badge v-if="i === currentIdx" variant="primary">Actual</Badge>
          </div>
          <p class="mt-2 text-2xl font-semibold tabular-nums text-fg">{{ formatCOP(price(p)) }}<span class="text-sm font-normal text-fg-muted"> /{{ cycle === 'YEARLY' ? 'año' : 'mes' }}</span></p>
          <p v-if="cycle === 'YEARLY' && p.priceMonthly" class="text-xs text-success">Equivale a {{ formatCOP(monthlyEq(p)) }}/mes</p>
          <ul class="mt-4 flex-1 space-y-1.5 text-sm text-fg-muted">
            <li>{{ fmt(p.maxLocations) }} sede(s) · {{ fmt(p.maxSkus) }} productos</li>
            <li>{{ fmt(p.maxUsers) }} usuario(s)</li>
            <li v-if="p.campaignRecipientsMonthly">Campañas hasta {{ p.campaignRecipientsMonthly.toLocaleString('es-CO') }}/mes</li>
            <li v-if="p.aiCreditsMonthly">{{ p.aiCreditsMonthly.toLocaleString('es-CO') }} créditos de IA/mes</li>
            <li v-for="f in p.features.filter((x) => FEATURE_LABELS[x] && x !== 'watermark').slice(0, 6)" :key="f" class="flex gap-1.5"><Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />{{ FEATURE_LABELS[f] }}</li>
            <li v-if="p.features.includes('watermark')" class="text-xs">Con marca de agua VendeYa</li>
          </ul>
          <template v-if="isOwner">
            <Button v-if="i !== currentIdx || cycle !== info.subscription.billingCycle" class="mt-5" block :variant="i > currentIdx ? 'primary' : 'outline'" :loading="busy === p.code" @click="choose(p)">
              <Sparkles v-if="i > currentIdx" class="h-4 w-4" />{{ i === currentIdx ? `Cambiar a ${cycle === 'YEARLY' ? 'anual' : 'mensual'}` : i > currentIdx ? `Mejorar a ${p.name}` : `Cambiar a ${p.name}` }}
            </Button>
          </template>
        </div>
      </div>
      <p v-if="!isOwner" class="flex items-center gap-1.5 text-sm text-fg-muted"><Lock class="h-4 w-4" aria-hidden="true" /> Solo el propietario puede cambiar el plan.</p>

      <Card title="Funciones de tu plan">
        <ul class="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          <li v-for="f in features" :key="f" :class="cn('flex items-center gap-2 text-sm', auth.can(f) ? 'text-fg' : 'text-fg-muted')">
            <Check v-if="auth.can(f)" class="h-4 w-4 text-success" aria-label="Incluida" /><Lock v-else class="h-3.5 w-3.5" aria-label="No incluida" />{{ FEATURE_LABELS[f] }}
          </li>
        </ul>
      </Card>

      <Card title="Facturas" :padded="false">
        <p v-if="!info.subscription.invoices.length" class="flex items-center gap-2 px-5 py-6 text-sm text-fg-muted"><Receipt class="h-4 w-4" aria-hidden="true" /> Sin facturas todavía.</p>
        <Table v-else caption="Facturas de la suscripción" class="mt-4">
          <thead><tr><th>Fecha</th><th>Concepto</th><th class="text-right">Valor</th><th>Estado</th></tr></thead>
          <tbody>
            <tr v-for="inv in info.subscription.invoices" :key="inv.id">
              <td class="whitespace-nowrap tabular-nums text-fg-muted">{{ formatDate(inv.createdAt) }}</td>
              <td>{{ invoiceLabel(inv.concept) }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(inv.amount) }}</td>
              <td><Badge :variant="inv.status === 'PAID' ? 'success' : inv.status === 'FAILED' ? 'danger' : 'warning'">{{ inv.status === 'PAID' ? 'Pagada' : inv.status === 'FAILED' ? 'Fallida' : 'Pendiente' }}</Badge></td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </template>

    <Dialog :open="!!pay" title="Confirmar cambio de plan" size="sm" @update:open="!$event && (pay = null)">
      <div v-if="pay" class="space-y-3 text-sm">
        <p>Plan <strong>{{ pay.plan.name }}</strong> · {{ cycle === 'YEARLY' ? 'anual' : 'mensual' }}</p>
        <p class="text-2xl font-semibold tabular-nums">{{ formatCOP(pay.amount) }}</p>
        <Alert v-if="pay.mode === 'simulated'" variant="info">Modo de pruebas: el pago se simula, no se cobra nada.</Alert>
      </div>
      <template #footer>
        <Button variant="outline" @click="pay = null">Cancelar</Button>
        <Button @click="goPay"><CreditCard class="h-4 w-4" /> Ir a pagar</Button>
      </template>
    </Dialog>
  </div>
</template>
