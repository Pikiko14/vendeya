<script setup lang="ts">
import { EDOC_STATUS_LABELS, formatCOP, formatDateTime, ORDER_CHANNELS, ORDER_STATUS_LABELS, ORDER_STATUSES } from '@vendeya/shared';
import { FileCheck2, FileText, Plus, Receipt, Search, X } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { useRealtime } from '@/stores/realtime';
import { toast } from '@/stores/toast';
import { edocVariant } from '@/modules/einvoicing/api';
import { useEInvoicingStore } from '@/modules/einvoicing/store';
import { channelLabel, ordersApi, PAYMENT_STATUS_LABELS, statusVariant, type OrderListItem } from './api';
import SalesTabs from './SalesTabs.vue';

const auth = useAuthStore();
const locations = useLocationsStore();
void locations.ensure();
const canSell = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const fromDate = ref('');
const toDate = ref('');
const list = usePaged(ordersApi.list, { status: '', channel: '', locationId: '', from: '', to: '' }, { errorTitle: 'No pudimos cargar los pedidos' });

const quick = [
  { v: '', l: 'Todos' },
  { v: 'PENDING', l: 'Pendientes' },
  { v: 'CONFIRMED', l: 'Confirmados' },
  { v: 'PREPARING', l: 'En preparación' },
  { v: 'READY', l: 'Listos' },
  { v: 'SHIPPED', l: 'Enviados' },
];
const statusOptions = [{ value: '', label: 'Todos los estados' }, ...ORDER_STATUSES.map((s) => ({ value: s as string, label: ORDER_STATUS_LABELS[s] }))];
const channelOptions = [{ value: '', label: 'Todos los canales' }, ...ORDER_CHANNELS.map((c) => ({ value: c as string, label: channelLabel(c) }))];
const locationOptions = computed(() => [{ value: '', label: 'Todas las sedes' }, ...locations.options]);
const setDate = (key: 'from' | 'to', v: string) => {
  if (key === 'from') fromDate.value = v;
  else toDate.value = v;
  list.filters[key] = v ? (key === 'from' ? `${v}T00:00:00-05:00` : `${v}T23:59:59-05:00`) : '';
};

// Facturación electrónica: columna de factura y selección múltiple de pedidos del mismo cliente.
const router = useRouter();
const einv = useEInvoicingStore();
const showInvoice = computed(() => einv.enabled);
const canInvoice = computed(() => einv.canEmit);
const invoiceable = (o: OrderListItem) => canInvoice.value && !o.invoiceId && o.status !== 'CANCELLED' && o.status !== 'DRAFT';
/** id → cliente de los pedidos seleccionados (se conserva al cambiar de página). */
const selected = reactive(new Map<string, string | null>());
function toggleSelected(o: OrderListItem, on: boolean) {
  if (on) selected.set(o.id, o.customerId);
  else selected.delete(o.id);
}
const allOnPage = computed(() => {
  const rows = list.items.value.filter(invoiceable);
  return rows.length > 0 && rows.every((o) => selected.has(o.id));
});
function toggleAll(on: boolean) {
  for (const o of list.items.value.filter(invoiceable)) toggleSelected(o, on);
}
function invoiceSelected() {
  const customers = new Set([...selected.values()].map((c) => c ?? ''));
  if (customers.size > 1) return toast.error('Elige pedidos de un mismo cliente', 'Una factura electrónica solo puede tener un cliente.');
  void router.push({ name: 'einvoice-new', query: { orderIds: [...selected.keys()].join(',') } });
}

// Tiempo real: refresca la lista y avisa de pedidos nuevos.
useRealtime('order.created', (p) => {
  toast.custom({ variant: 'info', title: `Nuevo pedido por ${p.channel ? channelLabel(p.channel as string) : 'un canal'}`, duration: 6000 });
  void list.load();
});
useRealtime('order.status', () => void list.load());
useRealtime('payment.created', () => void list.load());
</script>

<template>
  <div class="page-container">
    <PageHeader title="Pedidos" description="Todos tus pedidos de catálogo, WhatsApp, chat, mostrador, punto de venta y preventa.">
      <template v-if="canSell" #actions>
        <Button variant="outline" :to="{ name: 'quote-new' }"><FileText class="h-4 w-4" /> Nueva cotización</Button>
        <Button :to="{ name: 'order-new' }"><Plus class="h-4 w-4" /> Nuevo pedido</Button>
      </template>
    </PageHeader>
    <SalesTabs active="orders" />
    <div class="scrollbar-none -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
      <button
        v-for="q in quick"
        :key="q.v"
        type="button"
        :aria-pressed="list.filters.status === q.v"
        :class="cn('whitespace-nowrap rounded-full border px-3 py-1 text-sm', list.filters.status === q.v ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg-muted hover:text-fg')"
        @click="list.filters.status = q.v"
      >
        {{ q.l }}
      </button>
    </div>
    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Input v-model="list.q.value" type="search" placeholder="N.º de pedido, cliente o celular" aria-label="Buscar pedidos" class="sm:col-span-2">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.status" :options="statusOptions" aria-label="Estado" />
        <Select v-model="list.filters.channel" :options="channelOptions" aria-label="Canal" />
        <Select v-model="list.filters.locationId" :options="locationOptions" aria-label="Sede" />
        <!-- Rango de fechas: dos columnas propias (el input nativo de fecha no se encoge por debajo de su ancho mínimo). -->
        <div class="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2">
          <Input :model-value="fromDate" type="date" aria-label="Desde" title="Desde" class="min-w-0" @update:model-value="setDate('from', String($event ?? ''))" />
          <Input :model-value="toDate" type="date" aria-label="Hasta" title="Hasta" class="min-w-0" @update:model-value="setDate('to', String($event ?? ''))" />
        </div>
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="Receipt" :title="list.q.value || list.filters.status ? 'Sin resultados' : 'Aún no tienes pedidos'" description="Los pedidos del catálogo, WhatsApp y chat aparecerán aquí en tiempo real.">
        <Button v-if="canSell" :to="{ name: 'order-new' }"><Plus class="h-4 w-4" /> Crear pedido</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Pedidos" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th v-if="canInvoice" class="w-10">
                <input type="checkbox" class="h-4 w-4 cursor-pointer accent-[rgb(var(--primary))]" :checked="allOnPage" aria-label="Seleccionar los pedidos facturables de esta página" @change="toggleAll(($event.target as HTMLInputElement).checked)" />
              </th>
              <th>Pedido</th>
              <th>Cliente</th>
              <th class="hidden lg:table-cell">Canal</th>
              <th class="hidden xl:table-cell">Sede</th>
              <th>Estado</th>
              <th class="hidden lg:table-cell">Pago</th>
              <th v-if="showInvoice">Factura</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in list.items.value" :key="o.id" class="cursor-pointer" @click="$router.push({ name: 'order', params: { id: o.id } })">
              <td v-if="canInvoice" @click.stop>
                <input
                  v-if="invoiceable(o)"
                  type="checkbox"
                  class="h-4 w-4 cursor-pointer accent-[rgb(var(--primary))]"
                  :checked="selected.has(o.id)"
                  :aria-label="`Seleccionar pedido #${o.number} para facturar`"
                  @change="toggleSelected(o, ($event.target as HTMLInputElement).checked)"
                />
              </td>
              <td>
                <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="font-semibold text-fg hover:underline" @click.stop>#{{ o.number }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ formatDateTime(o.createdAt) }}</p>
              </td>
              <td>
                <p class="font-medium">{{ o.customer?.name ?? 'Sin cliente' }}</p>
                <p class="text-xs text-fg-muted">{{ o.deliveryType === 'DELIVERY' ? 'Domicilio' : 'Recoge en tienda' }} · {{ o._count.items }} ítem(s)</p>
              </td>
              <td class="hidden text-fg-muted lg:table-cell">{{ channelLabel(o.channel) }}</td>
              <td class="hidden text-fg-muted xl:table-cell">{{ locations.name(o.locationId) }}</td>
              <td><Badge :variant="statusVariant(o.status)" dot>{{ ORDER_STATUS_LABELS[o.status] }}</Badge></td>
              <td class="hidden lg:table-cell"><Badge :variant="o.paymentStatus === 'PAID' ? 'success' : 'outline'">{{ PAYMENT_STATUS_LABELS[o.paymentStatus] ?? o.paymentStatus }}</Badge></td>
              <td v-if="showInvoice" @click.stop>
                <RouterLink v-if="o.invoiceId" :to="{ name: 'einvoice', params: { id: o.invoiceId } }" class="inline-flex" :title="o.invoiceStatus ? EDOC_STATUS_LABELS[o.invoiceStatus] : undefined">
                  <Badge :variant="o.invoiceStatus ? edocVariant(o.invoiceStatus) : 'outline'">Ver factura</Badge>
                </RouterLink>
                <Button v-else-if="invoiceable(o)" variant="link" size="sm" :to="{ name: 'einvoice-new', query: { orderIds: o.id } }">Facturar</Button>
              </td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(o.total) }}</td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="o in list.items.value" :key="o.id">
            <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-fg">#{{ o.number }} <span class="font-normal text-fg-muted">· {{ o.customer?.name ?? 'Sin cliente' }}</span></p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(o.createdAt) }} · {{ channelLabel(o.channel) }}</p>
              </div>
              <div class="text-right">
                <p class="font-medium tabular-nums">{{ formatCOP(o.total) }}</p>
                <Badge :variant="statusVariant(o.status)" class="mt-1">{{ ORDER_STATUS_LABELS[o.status] }}</Badge>
                <Badge v-if="showInvoice && o.invoiceId" :variant="o.invoiceStatus ? edocVariant(o.invoiceStatus) : 'outline'" class="mt-1 block">Facturado</Badge>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div v-if="selected.size" class="sticky bottom-16 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-surface px-4 py-3 md:bottom-0" role="region" aria-label="Pedidos seleccionados">
          <p class="flex-1 text-sm"><span class="font-semibold">{{ selected.size }}</span> pedido(s) seleccionado(s)</p>
          <Button variant="ghost" size="sm" @click="selected.clear()"><X class="h-4 w-4" /> Limpiar</Button>
          <Button size="sm" @click="invoiceSelected"><FileCheck2 class="h-4 w-4" /> Facturar seleccionados</Button>
        </div>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
