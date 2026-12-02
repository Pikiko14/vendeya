<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, HandCoins, PiggyBank, Receipt, Scale, ShoppingBag, Wallet } from 'lucide-vue-next';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import { cn } from '@/lib/utils';
import { actionTarget, monthName, summaryCards, type MonthSummary } from '../api';
import { SUMMARY_TERMS } from '../labels';
import { useAccountingStore } from '../store';
import HelpTip from './HelpTip.vue';

/**
 * Resumen visual del mes y "Pendientes por revisar" (cada alerta con su botón para resolverla).
 * Separa la ganancia de tus ventas (ventas sin IVA − costo de lo vendido, con los ajustes de
 * inventario) de los otros ingresos y gastos (caja, comisiones…), cada línea con su detalle.
 */
const props = defineProps<{ summary: MonthSummary; month: string }>();
const store = useAccountingStore();
const c = computed(() => summaryCards(props.summary));
const title = (k: keyof typeof SUMMARY_TERMS) => (store.accountantMode ? SUMMARY_TERMS[k].technical : SUMMARY_TERMS[k].friendly);
const sub = (k: keyof typeof SUMMARY_TERMS) => (store.accountantMode ? SUMMARY_TERMS[k].friendly : SUMMARY_TERMS[k].technical);
const signed = (n: number) => (n < 0 ? `−${formatCOP(Math.abs(n))}` : formatCOP(n));
const link = (to: string | undefined) => (to ? actionTarget(to) : null);

const cards = computed(() => [
  { key: 'salesWithTax' as const, help: 'salesWithTax', icon: ShoppingBag, value: c.value.salesWithTax, tone: 'text-fg' },
  { key: 'salesProfit' as const, help: 'salesProfit', icon: Scale, value: c.value.salesProfit, tone: c.value.salesProfit < 0 ? 'text-danger' : 'text-fg' },
  { key: 'profit' as const, help: 'profit', icon: PiggyBank, value: c.value.profit, tone: c.value.profit < 0 ? 'text-danger' : 'text-success' },
  { key: 'money' as const, help: 'money', icon: Wallet, value: c.value.money, tone: 'text-fg' },
]);

/** Compras (fase 2): lo que gastaste y lo que debes a proveedores (solo si el API los envía). */
const spent = computed(() => (props.summary.spentBreakdown ? props.summary.spentBreakdown.total : props.summary.spent ?? null));
const spentText = computed(() => {
  const b = props.summary.spentBreakdown;
  if (!b) return 'Gastos del negocio con IVA, sin la mercancía para vender.';
  return `Gastos registrados ${formatCOP(b.expenses)} · servicios en facturas de compra ${formatCOP(b.services)} · caja menor ${formatCOP(b.pettyCash)}. Incluye IVA y no incluye la mercancía para vender.`;
});
const payables = computed(() => props.summary.payablesDetail ?? null);

const others = computed(() => props.summary.otherLines ?? []);
/** De dónde salen las ventas: pedidos/POS, facturas directas, devoluciones y manuales (solo las que tienen valor). */
const breakdown = computed(() => {
  const b = props.summary.salesBreakdown;
  if (!b) return [];
  return [
    { key: 'orders', label: 'Pedidos y punto de venta', value: b.orders },
    { key: 'invoices', label: 'Facturas sin pedido', value: b.invoices },
    { key: 'returns', label: 'Devoluciones y anulaciones', value: b.returns },
    { key: 'other', label: 'Movimientos manuales', value: b.other },
  ].filter((x) => x.value !== 0);
});
const label = (o: { code: string; name: string; friendlyName: string }) => (store.accountantMode ? `${o.code} · ${o.name}` : o.friendlyName);
const items = computed(() => props.summary.pending?.items ?? []);
const pendingCount = computed(() => props.summary.pending?.count ?? items.value.length);
</script>

<template>
  <div class="space-y-6">
    <section aria-label="Resumen del mes" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card v-for="k in cards" :key="k.key" class="min-w-0" :data-testid="`acc-card-${k.key}`">
        <div class="flex items-center justify-between gap-2">
          <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><component :is="k.icon" class="h-4 w-4" aria-hidden="true" /></span>
          <HelpTip :topic="k.help" :align="k.key === 'profit' || k.key === 'money' ? 'end' : 'start'" />
        </div>
        <p class="mt-3 text-sm font-medium text-fg">{{ title(k.key) }}</p>
        <p class="text-xs text-fg-muted">{{ sub(k.key) }}</p>
        <p :class="cn('mt-2 truncate text-xl font-semibold tabular-nums sm:text-2xl', k.tone)">{{ signed(k.value) }}</p>
        <template v-if="k.key === 'salesWithTax'">
          <p class="text-xs text-fg-muted" data-testid="acc-sales-taxes">
            De eso, {{ formatCOP(c.iva) }} es IVA para la DIAN<template v-if="c.inc"> y {{ formatCOP(c.inc) }} impuesto al consumo</template> · tus ventas sin IVA: {{ formatCOP(c.sales) }}
          </p>
          <RouterLink v-if="link(summary.links?.sales)" :to="link(summary.links?.sales)!" class="mt-1 inline-flex text-xs font-medium text-primary hover:underline">Ver las ventas</RouterLink>
        </template>
        <p v-if="k.key === 'salesProfit'" class="text-xs text-fg-muted">Ventas sin IVA {{ formatCOP(c.sales) }} − costo de lo vendido {{ formatCOP(c.costOfSales) }}</p>
        <p v-if="k.key === 'profit'" class="text-xs text-fg-muted">
          <template v-if="c.margin !== null">{{ c.margin }} % de tus ventas sin IVA · </template>incluye otros ingresos y gastos ({{ signed(c.othersNet) }})
        </p>
        <p v-if="k.key === 'money'" class="text-xs text-fg-muted">Caja {{ formatCOP(c.cash) }} · Bancos {{ formatCOP(c.banks) }}</p>
      </Card>
    </section>

    <section v-if="spent !== null || payables" aria-label="Compras y proveedores" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Card v-if="spent !== null" class="min-w-0" data-testid="acc-card-spent">
        <div class="flex items-center justify-between gap-2">
          <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Receipt class="h-4 w-4" aria-hidden="true" /></span>
          <HelpTip title="Lo que gastaste" :text="spentText" example="Pagaste $1.000.000 de arriendo y $119.000 de internet: aquí ves $1.119.000." />
        </div>
        <p class="mt-3 text-sm font-medium text-fg">{{ store.accountantMode ? 'Gastos del mes (con IVA)' : 'Lo que gastaste' }}</p>
        <p class="text-xs text-fg-muted">{{ store.accountantMode ? 'Gastos, servicios y caja menor' : 'Arriendo, servicios, caja menor…' }}</p>
        <p class="mt-2 truncate text-xl font-semibold tabular-nums sm:text-2xl">{{ formatCOP(spent) }}</p>
        <RouterLink v-if="link(summary.spentBreakdown?.link)" :to="link(summary.spentBreakdown?.link)!" class="mt-1 inline-flex text-xs font-medium text-primary hover:underline">Ver los gastos</RouterLink>
      </Card>
      <Card v-if="payables" class="min-w-0" data-testid="acc-card-payables">
        <div class="flex items-center justify-between gap-2">
          <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><HandCoins class="h-4 w-4" aria-hidden="true" /></span>
          <HelpTip title="Lo que debes a proveedores" text="Facturas de compra y gastos a crédito que aún no has pagado, menos los abonos y notas crédito." align="end" />
        </div>
        <p class="mt-3 text-sm font-medium text-fg">{{ store.accountantMode ? 'Cuentas por pagar a proveedores' : 'Lo que debes a proveedores' }}</p>
        <p class="text-xs text-fg-muted">{{ store.accountantMode ? 'Proveedores (2205)' : 'Facturas sin pagar' }}</p>
        <p class="mt-2 truncate text-xl font-semibold tabular-nums sm:text-2xl">{{ formatCOP(payables.total) }}</p>
        <p class="text-xs text-fg-muted">Vence esta semana: {{ formatCOP(payables.dueThisWeek) }}</p>
        <p v-if="payables.overdue" class="text-xs font-semibold text-danger" data-testid="acc-payables-overdue">Vencido: {{ formatCOP(payables.overdue) }}</p>
        <Button v-if="payables.total > 0" size="sm" variant="outline" class="mt-2" :to="link(payables.link) ?? '/compras/por-pagar'">Pagar <ArrowRight class="h-3.5 w-3.5" /></Button>
      </Card>
    </section>

    <Card :title="`Cómo te fue en ${monthName(month)}`">
      <dl class="divide-y divide-border text-sm" data-testid="acc-breakdown">
        <div class="py-2.5">
          <div class="flex items-baseline justify-between gap-3">
            <dt class="flex items-center gap-1.5 text-fg">Lo que vendiste con IVA<HelpTip topic="salesWithTax" /></dt>
            <dd class="font-medium tabular-nums">{{ formatCOP(c.salesWithTax) }}</dd>
          </div>
          <ul v-if="breakdown.length > 1" class="mt-1 space-y-0.5 pl-3 text-xs text-fg-muted" data-testid="acc-sales-breakdown">
            <li v-for="b in breakdown" :key="b.key" class="flex justify-between gap-3"><span>{{ b.label }}</span><span class="tabular-nums">{{ signed(b.value) }}</span></li>
          </ul>
        </div>
        <div v-if="c.iva || c.inc" class="flex items-baseline justify-between gap-3 py-2.5">
          <dt class="text-fg">{{ c.inc ? 'IVA e impuesto al consumo para la DIAN' : 'IVA para la DIAN' }}</dt>
          <dd class="font-medium tabular-nums">−{{ formatCOP(c.iva + c.inc) }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 py-2.5">
          <dt class="flex items-center gap-1.5 font-medium text-fg">{{ store.accountantMode ? 'Ingresos operacionales' : 'Tus ventas sin IVA' }}<HelpTip topic="sales" /></dt>
          <dd class="font-semibold tabular-nums">{{ formatCOP(c.sales) }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 py-2.5">
          <dt class="flex flex-wrap items-center gap-x-1.5 text-fg">
            {{ title('costOfSales') }}<HelpTip topic="costOfSales" />
            <RouterLink v-if="link(summary.links?.cost)" :to="link(summary.links?.cost)!" class="text-xs font-medium text-primary hover:underline">Ver detalle</RouterLink>
          </dt>
          <dd class="font-medium tabular-nums">−{{ formatCOP(c.merchandiseCost) }}</dd>
        </div>
        <div v-if="c.adjustments" class="flex items-baseline justify-between gap-3 py-2.5" data-testid="acc-adjustments">
          <dt class="flex flex-wrap items-center gap-x-1.5 text-fg">
            {{ store.accountantMode ? 'Ajustes de inventario (costo de ventas)' : c.adjustments < 0 ? 'Mercancía de más en conteos (baja tu costo)' : 'Mercancía faltante o dañada (sube tu costo)' }}<HelpTip topic="inventoryAdjustments" />
            <RouterLink v-if="link(summary.links?.adjustments)" :to="link(summary.links?.adjustments)!" class="text-xs font-medium text-primary hover:underline">Ver ajustes</RouterLink>
          </dt>
          <dd :class="cn('font-medium tabular-nums', c.adjustments < 0 && 'text-success')">{{ c.adjustments < 0 ? `+${formatCOP(-c.adjustments)}` : `−${formatCOP(c.adjustments)}` }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 bg-muted/40 px-2 py-2.5" data-testid="acc-sales-profit">
          <dt class="font-semibold text-fg">{{ title('salesProfit') }}</dt>
          <dd :class="cn('font-semibold tabular-nums', c.salesProfit < 0 && 'text-danger')">{{ signed(c.salesProfit) }}</dd>
        </div>
        <div class="pt-3">
          <dt class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-muted">Otros ingresos y gastos<HelpTip topic="otherLines" /></dt>
          <dd>
          <p v-if="!others.length" class="py-2 text-fg-muted">Este mes no hubo otros ingresos ni gastos.</p>
          <ul v-else class="mt-1">
            <li v-for="o in others" :key="o.accountId" class="flex items-baseline justify-between gap-3 py-2" :data-testid="`acc-other-${o.code}`">
              <span class="flex min-w-0 flex-wrap items-center gap-x-1.5">
                <span class="text-fg">{{ label(o) }}</span>
                <RouterLink v-if="link(o.to)" :to="link(o.to)!" class="text-xs font-medium text-primary hover:underline">Ver movimientos</RouterLink>
              </span>
              <span :class="cn('shrink-0 font-medium tabular-nums', o.kind === 'INCOME' ? 'text-success' : 'text-fg')">{{ o.kind === 'INCOME' ? `+${formatCOP(o.amount)}` : `−${formatCOP(o.amount)}` }}</span>
            </li>
          </ul>
          </dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 bg-muted/40 px-2 py-2.5">
          <dt class="font-semibold text-fg">{{ title('profit') }}</dt>
          <dd :class="cn('font-semibold tabular-nums', c.profit < 0 ? 'text-danger' : 'text-success')">{{ signed(c.profit) }}</dd>
        </div>
      </dl>
    </Card>

    <Card data-testid="acc-pending">
      <template #header>
        <div class="min-w-0">
          <h3 class="flex items-center gap-2 text-[15px] font-semibold text-fg">
            Pendientes por revisar
            <span v-if="pendingCount" class="rounded-full bg-warning/15 px-2 text-xs font-semibold text-warning">{{ pendingCount }}</span>
          </h3>
          <p class="mt-0.5 text-sm text-fg-muted">Lo que necesita tu atención para que la contabilidad quede completa.</p>
        </div>
      </template>
      <div v-if="!items.length" class="flex items-center gap-3 rounded-lg bg-success/5 p-4 text-sm">
        <CheckCircle2 class="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
        <span>Todo al día. Tus ventas, pagos e inventario de este mes ya están contabilizados.</span>
      </div>
      <ul v-else class="divide-y divide-border">
        <li v-for="(p, i) in items" :key="`${p.kind}-${i}`" class="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
          <AlertTriangle class="hidden h-5 w-5 shrink-0 text-warning sm:block" aria-hidden="true" />
          <p class="min-w-0 flex-1 text-sm text-fg">{{ p.message }}</p>
          <Button v-if="p.action && actionTarget(p.action.to)" size="sm" variant="outline" :to="actionTarget(p.action.to)!">
            {{ p.action.label }} <ArrowRight class="h-3.5 w-3.5" />
          </Button>
        </li>
      </ul>
    </Card>
  </div>
</template>
