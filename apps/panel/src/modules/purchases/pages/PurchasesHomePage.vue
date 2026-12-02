<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, FileUp, HandCoins, PackageCheck, PackageOpen, ShoppingCart, Users, Wallet, WalletCards } from 'lucide-vue-next';
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Card from '@/components/ui/Card.vue';
import { purchasesApi, type PayablesView } from '../api';
import { usePurchasesStore } from '../store';

const store = usePurchasesStore();
const router = useRouter();
const payables = shallowRef<PayablesView | null>(null);
const unlinked = ref(0);
const toReceive = ref(0);

onMounted(async () => {
  if (store.access === 'receive') return void router.replace({ name: 'purchases-receive' });
  if (store.access === 'pettyCash') return void router.replace({ name: 'purchases-petty-cash' });
  const [p, u, r] = await Promise.allSettled([purchasesApi.payables(), purchasesApi.unlinkedEntries(), purchasesApi.invoices({ type: 'INVOICE', status: 'PENDING_RECEPTION', pageSize: 1 })]);
  if (p.status === 'fulfilled') payables.value = p.value;
  if (u.status === 'fulfilled') unlinked.value = Array.isArray(u.value) ? u.value.length : 0;
  if (r.status === 'fulfilled') toReceive.value = r.value.total;
});

const alerts = computed(() => {
  const out: { key: string; text: string; to: Record<string, unknown>; label: string; tone: 'danger' | 'warning' | 'info' }[] = [];
  const t = payables.value?.totals;
  if (t?.overdue) out.push({ key: 'overdue', text: `Tienes ${formatCOP(t.overdue)} vencidos con tus proveedores.`, to: { name: 'purchases-payables', query: { estado: 'vencidas' } }, label: 'Ver vencidas', tone: 'danger' });
  if (t?.dueThisWeek) out.push({ key: 'soon', text: `${formatCOP(t.dueThisWeek)} vencen en los próximos 7 días.`, to: { name: 'purchases-payables', query: { estado: 'por-vencer' } }, label: 'Ver por vencer', tone: 'warning' });
  if (unlinked.value) out.push({ key: 'unlinked', text: `Tienes ${unlinked.value} entrada${unlinked.value === 1 ? '' : 's'} de mercancía sin factura de compra. Conviértelas para que tu contabilidad quede completa.`, to: { name: 'purchases-unlinked' }, label: 'Convertir', tone: 'info' });
  if (toReceive.value) out.push({ key: 'receive', text: `${toReceive.value} compra${toReceive.value === 1 ? '' : 's'} con mercancía por recibir.`, to: { name: 'purchases-receive' }, label: 'Ver', tone: 'info' });
  return out;
});

const actions = [
  { name: 'purchase-new', label: 'Registrar compra', hint: 'Mercancía o servicios con factura', icon: ShoppingCart, testid: 'home-purchase' },
  { name: 'purchases-received', label: 'Cargar factura electrónica', hint: 'Sube el XML o ZIP del proveedor', icon: FileUp, testid: 'home-einvoice' },
  { name: 'expense-new', label: 'Registrar gasto', hint: 'Arriendo, servicios, transporte…', icon: Wallet, testid: 'home-expense' },
];
const shortcuts = [
  { name: 'purchases-suppliers', label: 'Proveedores', icon: Users },
  { name: 'purchases-payables', label: 'Por pagar', icon: HandCoins },
  { name: 'purchases-petty-cash', label: 'Caja menor', icon: WalletCards },
  { name: 'purchases-receive', label: 'Por recibir', icon: PackageCheck },
  { name: 'purchases-unlinked', label: 'Entradas sin factura', icon: PackageOpen },
];
</script>

<template>
  <div class="pb-28 sm:pb-0">
    <PageHeader title="Compras y gastos" description="Registra lo que compras y gastas. Calculamos el IVA, las retenciones y lo que le debes a cada proveedor, y todo queda en tu contabilidad." />

    <div v-if="store.canManage" class="fixed inset-x-0 bottom-16 z-20 grid grid-cols-3 gap-2 border-t border-border bg-surface/95 p-3 backdrop-blur sm:static sm:mb-6 sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0" data-testid="home-actions">
      <RouterLink
        v-for="a in actions"
        :key="a.name"
        :to="{ name: a.name }"
        :data-testid="a.testid"
        class="flex min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl bg-primary p-2 text-center text-primary-fg shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-[6rem] sm:flex-row sm:justify-start sm:gap-3 sm:p-5 sm:text-left"
      >
        <component :is="a.icon" class="h-5 w-5 shrink-0 sm:h-7 sm:w-7" aria-hidden="true" />
        <span class="min-w-0">
          <span class="block text-xs font-semibold leading-tight sm:text-base">{{ a.label }}</span>
          <span class="hidden text-xs opacity-80 sm:block">{{ a.hint }}</span>
        </span>
      </RouterLink>
    </div>

    <section v-if="alerts.length" aria-label="Alertas" class="mb-6 space-y-2" aria-live="polite">
      <div v-for="a in alerts" :key="a.key" :class="['flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center', a.tone === 'danger' ? 'border-danger/25 bg-danger/5' : a.tone === 'warning' ? 'border-warning/30 bg-warning/5' : 'border-primary/20 bg-primary/5']" :data-testid="`home-alert-${a.key}`">
        <AlertTriangle :class="['hidden h-4 w-4 shrink-0 sm:block', a.tone === 'danger' ? 'text-danger' : a.tone === 'warning' ? 'text-warning' : 'text-primary']" aria-hidden="true" />
        <p class="min-w-0 flex-1">{{ a.text }}</p>
        <RouterLink :to="a.to" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">{{ a.label }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" /></RouterLink>
      </div>
    </section>

    <div class="grid gap-3 sm:grid-cols-3">
      <Card class="sm:col-span-1">
        <p class="text-sm text-fg-muted">Le debes a tus proveedores</p>
        <p class="mt-1 text-2xl font-semibold tabular-nums" data-testid="home-payable">{{ formatCOP(payables?.totals.total ?? 0) }}</p>
        <p class="text-xs text-fg-muted">{{ payables?.message }}</p>
      </Card>
      <Card class="sm:col-span-2" title="Atajos">
        <ul class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <li v-for="s in shortcuts" :key="s.name">
            <RouterLink :to="{ name: s.name }" class="flex items-center gap-2 rounded-lg border border-border p-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <component :is="s.icon" class="h-4 w-4 text-primary" aria-hidden="true" /> {{ s.label }}
            </RouterLink>
          </li>
        </ul>
      </Card>
    </div>
  </div>
</template>
