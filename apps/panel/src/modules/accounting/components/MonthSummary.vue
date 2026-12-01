<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, Coins, PiggyBank, ShoppingBag, Wallet } from 'lucide-vue-next';
import { computed } from 'vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import { cn } from '@/lib/utils';
import { actionTarget, monthName, summaryCards, type MonthSummary } from '../api';
import { SUMMARY_TERMS } from '../labels';
import { useAccountingStore } from '../store';
import HelpTip from './HelpTip.vue';

/** Resumen visual del mes y "Pendientes por revisar" (cada alerta con su botón para resolverla). */
const props = defineProps<{ summary: MonthSummary; month: string }>();
const store = useAccountingStore();
const c = computed(() => summaryCards(props.summary));
const title = (k: keyof typeof SUMMARY_TERMS) => (store.accountantMode ? SUMMARY_TERMS[k].technical : SUMMARY_TERMS[k].friendly);
const sub = (k: keyof typeof SUMMARY_TERMS) => (store.accountantMode ? SUMMARY_TERMS[k].friendly : SUMMARY_TERMS[k].technical);

const cards = computed(() => [
  { key: 'sales' as const, help: 'sales', icon: ShoppingBag, value: c.value.sales, tone: 'text-fg' },
  { key: 'costs' as const, help: 'costs', icon: Coins, value: c.value.costs, tone: 'text-fg' },
  { key: 'profit' as const, help: 'profit', icon: PiggyBank, value: c.value.profit, tone: c.value.profit < 0 ? 'text-danger' : 'text-success' },
  { key: 'money' as const, help: 'money', icon: Wallet, value: c.value.money, tone: 'text-fg' },
]);

/** Barras proporcionales vendido / costos / ganancia. */
const bars = computed(() => {
  const max = Math.max(1, c.value.sales, c.value.costs, Math.abs(c.value.profit));
  return [
    { label: title('sales'), value: c.value.sales, pct: (c.value.sales / max) * 100, cls: 'bg-primary' },
    { label: title('costOfSales'), value: c.value.costOfSales, pct: (c.value.costOfSales / max) * 100, cls: 'bg-warning' },
    { label: title('expenses'), value: c.value.expenses, pct: (c.value.expenses / max) * 100, cls: 'bg-warning/60' },
    // Sin esta fila la ganancia no cuadra a simple vista con "vendiste − cuesta".
    ...(c.value.otherIncome ? [{ label: title('otherIncome'), value: c.value.otherIncome, pct: (c.value.otherIncome / max) * 100, cls: 'bg-primary/50' }] : []),
    { label: title('profit'), value: c.value.profit, pct: (Math.abs(c.value.profit) / max) * 100, cls: c.value.profit < 0 ? 'bg-danger' : 'bg-success' },
  ];
});
const items = computed(() => props.summary.pending?.items ?? []);
const pendingCount = computed(() => props.summary.pending?.count ?? items.value.length);
</script>

<template>
  <div class="space-y-6">
    <section aria-label="Resumen del mes" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card v-for="k in cards" :key="k.key" class="min-w-0" :data-testid="`acc-card-${k.key}`">
        <div class="flex items-center justify-between gap-2">
          <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><component :is="k.icon" class="h-4 w-4" aria-hidden="true" /></span>
          <HelpTip :topic="k.help" :align="k.key === 'profit' || k.key === 'money' ? 'end' : 'start'" />
        </div>
        <p class="mt-3 text-sm font-medium text-fg">{{ title(k.key) }}</p>
        <p class="text-xs text-fg-muted">{{ sub(k.key) }}</p>
        <p :class="cn('mt-2 truncate text-xl font-semibold tabular-nums sm:text-2xl', k.tone)">{{ formatCOP(k.value) }}</p>
        <p v-if="k.key === 'profit' && c.margin !== null" class="text-xs text-fg-muted">{{ c.margin }} % de lo que vendiste</p>
        <p v-if="k.key === 'money'" class="text-xs text-fg-muted">Caja {{ formatCOP(c.cash) }} · Bancos {{ formatCOP(c.banks) }}</p>
      </Card>
    </section>

    <Card :title="`Cómo te fue en ${monthName(month)}`">
      <ul class="space-y-3">
        <li v-for="b in bars" :key="b.label">
          <div class="flex items-baseline justify-between gap-2 text-sm">
            <span class="text-fg-muted">{{ b.label }}</span>
            <span class="font-medium tabular-nums">{{ formatCOP(b.value) }}</span>
          </div>
          <div class="mt-1 h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div :class="cn('h-full rounded-full', b.cls)" :style="{ width: `${Math.min(100, b.pct)}%` }" />
          </div>
        </li>
      </ul>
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
