<script setup lang="ts">
import { formatCOP, formatDateTime, ORDER_CHANNELS, ORDER_STATUS_LABELS, ORDER_STATUSES } from '@vendeya/shared';
import { Plus, Receipt, Search } from 'lucide-vue-next';
import { computed, ref } from 'vue';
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
import { CHANNEL_LABELS, ordersApi, PAYMENT_STATUS_LABELS, statusVariant } from './api';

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
const channelOptions = [{ value: '', label: 'Todos los canales' }, ...ORDER_CHANNELS.map((c) => ({ value: c as string, label: CHANNEL_LABELS[c] }))];
const locationOptions = computed(() => [{ value: '', label: 'Todas las sedes' }, ...locations.options]);
const setDate = (key: 'from' | 'to', v: string) => {
  if (key === 'from') fromDate.value = v;
  else toDate.value = v;
  list.filters[key] = v ? (key === 'from' ? `${v}T00:00:00-05:00` : `${v}T23:59:59-05:00`) : '';
};

// Tiempo real: refresca la lista y avisa de pedidos nuevos.
useRealtime('order.created', (p) => {
  toast.custom({ variant: 'info', title: `Nuevo pedido por ${CHANNEL_LABELS[p.channel as keyof typeof CHANNEL_LABELS] ?? 'un canal'}`, duration: 6000 });
  void list.load();
});
useRealtime('order.status', () => void list.load());
useRealtime('payment.created', () => void list.load());
</script>

<template>
  <div class="page-container">
    <PageHeader title="Pedidos" description="Todos tus pedidos de catálogo, WhatsApp, chat, mostrador y preventa.">
      <template v-if="canSell" #actions><Button :to="{ name: 'order-new' }"><Plus class="h-4 w-4" /> Nuevo pedido</Button></template>
    </PageHeader>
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
              <th>Pedido</th>
              <th>Cliente</th>
              <th class="hidden lg:table-cell">Canal</th>
              <th class="hidden xl:table-cell">Sede</th>
              <th>Estado</th>
              <th class="hidden lg:table-cell">Pago</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in list.items.value" :key="o.id" class="cursor-pointer" @click="$router.push({ name: 'order', params: { id: o.id } })">
              <td>
                <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="font-semibold text-fg hover:underline" @click.stop>#{{ o.number }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ formatDateTime(o.createdAt) }}</p>
              </td>
              <td>
                <p class="font-medium">{{ o.customer?.name ?? 'Sin cliente' }}</p>
                <p class="text-xs text-fg-muted">{{ o.deliveryType === 'DELIVERY' ? 'Domicilio' : 'Recoge en tienda' }} · {{ o._count.items }} ítem(s)</p>
              </td>
              <td class="hidden text-fg-muted lg:table-cell">{{ CHANNEL_LABELS[o.channel] }}</td>
              <td class="hidden text-fg-muted xl:table-cell">{{ locations.name(o.locationId) }}</td>
              <td><Badge :variant="statusVariant(o.status)" dot>{{ ORDER_STATUS_LABELS[o.status] }}</Badge></td>
              <td class="hidden lg:table-cell"><Badge :variant="o.paymentStatus === 'PAID' ? 'success' : 'outline'">{{ PAYMENT_STATUS_LABELS[o.paymentStatus] ?? o.paymentStatus }}</Badge></td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(o.total) }}</td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="o in list.items.value" :key="o.id">
            <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-fg">#{{ o.number }} <span class="font-normal text-fg-muted">· {{ o.customer?.name ?? 'Sin cliente' }}</span></p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(o.createdAt) }} · {{ CHANNEL_LABELS[o.channel] }}</p>
              </div>
              <div class="text-right">
                <p class="font-medium tabular-nums">{{ formatCOP(o.total) }}</p>
                <Badge :variant="statusVariant(o.status)" class="mt-1">{{ ORDER_STATUS_LABELS[o.status] }}</Badge>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
