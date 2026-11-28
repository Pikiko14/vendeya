<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { History, Loader2, MapPin, Phone, Repeat, ShoppingCart, UserX } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import PageHeader from '@/components/PageHeader.vue';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { WEEKDAYS_SHORT } from '@/lib/route';
import type { OrderLine, Paged } from '@/lib/types';
import { useDataStore } from '@/stores/data';
import { useDraftStore } from '@/stores/draft';
import { useSyncStore } from '@/stores/sync';
import { toast } from '@/stores/toast';

const route = useRoute();
const router = useRouter();
const data = useDataStore();
const sync = useSyncStore();
const draft = useDraftStore();

const id = computed(() => String(route.params.id));
const customer = computed(() => data.customers.find((c) => c.id === id.value) ?? null);
const priceList = computed(() => (customer.value?.priceListId ? data.priceListById.get(customer.value.priceListId) : null));

interface RemoteOrder {
  id: string;
  number: number;
  status: string;
  total: number;
  createdAt: string;
  channel: string;
}
const remote = ref<RemoteOrder[]>([]);
const repeating = ref(false);

const local = computed(() => {
  const queued = sync.entries
    .filter((e) => e.kind === 'order' && e.payload.customerId === id.value)
    .map((e) => ({ key: e.id, at: e.createdAt, label: e.status === 'failed' ? 'Con error' : 'En cola', total: e.kind === 'order' ? e.summary.estimatedTotal : 0, items: e.kind === 'order' ? e.payload.items : [] }));
  const sent = sync.sent
    .filter((e) => e.kind === 'order' && e.payload.customerId === id.value)
    .map((e) => ({ key: e.id, at: e.sentAt, label: e.result?.number ? `Pedido #${e.result.number}` : 'Enviado', total: e.result?.total ?? (e.kind === 'order' ? e.summary.estimatedTotal : 0), items: e.kind === 'order' ? e.payload.items : [] }));
  return [...queued, ...sent].sort((a, b) => b.at - a.at);
});

const STATUS: Record<string, string> = { PENDING: 'Pendiente', CONFIRMED: 'Confirmado', PREPARING: 'En preparación', READY: 'Listo', SHIPPED: 'Enviado', DELIVERED: 'Entregado', CANCELLED: 'Cancelado', RETURNED: 'Devuelto', DRAFT: 'Borrador' };

onMounted(async () => {
  if (!isOnline.value) return;
  try {
    const r = await http.get<Paged<RemoteOrder>>('/orders', { params: { customerId: id.value, pageSize: 5 } });
    remote.value = r.items;
  } catch {
    /* se muestra solo el historial local */
  }
});

function takeOrder() {
  if (draft.state.editingId) draft.clear();
  draft.start(id.value);
  void router.push(`/pedido/${id.value}`);
}

/** Repetir: usa el último pedido local; si no hay y hay conexión, el último del servidor. */
async function repeatLast() {
  repeating.value = true;
  try {
    let items: OrderLine[] | null = local.value[0]?.items ?? null;
    if (!items && isOnline.value) {
      const last = remote.value[0] ?? (await http.get<Paged<RemoteOrder>>('/orders', { params: { customerId: id.value, pageSize: 1 } })).items[0];
      if (last) {
        const o = await http.get<{ items: Array<{ variantId: string; saleUnitId: string | null; quantity: number }> }>(`/orders/${last.id}`);
        items = o.items.map((i) => ({ variantId: i.variantId, ...(i.saleUnitId ? { saleUnitId: i.saleUnitId } : {}), quantity: i.quantity }));
      }
    }
    if (!items?.length) {
      toast.info('Este cliente no tiene pedidos anteriores', isOnline.value ? undefined : 'Sin conexión solo se ven los pedidos hechos en este equipo.');
      return;
    }
    const known = items.filter((i) => data.variantIndex.has(i.variantId));
    if (known.length < items.length) toast.warning('Algunos productos ya no están en el catálogo y se omitieron');
    draft.start(id.value, { lines: known.map((i) => ({ ...i })), editingId: null });
    await router.push(`/pedido/${id.value}`);
  } catch (e) {
    toast.error('No se pudo repetir el pedido', errorMessage(e));
  } finally {
    repeating.value = false;
  }
}
</script>

<template>
  <div class="page">
    <PageHeader :title="customer?.name ?? 'Cliente'" back="/ruta" />
    <EmptyState v-if="!customer" :icon="UserX" title="Cliente no encontrado" description="Sincroniza para actualizar la lista de clientes." />
    <template v-else>
      <section class="card space-y-3 p-4">
        <div class="flex flex-wrap gap-2 text-sm">
          <a :href="`tel:+${customer.phone}`" class="chip bg-muted py-1 text-fg"><Phone class="h-3.5 w-3.5" /> {{ customer.phone }}</a>
          <span v-if="customer.neighborhood" class="chip bg-muted py-1 text-fg"><MapPin class="h-3.5 w-3.5" /> {{ customer.neighborhood }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-muted p-3">
            <dt class="text-xs text-fg-muted">Última compra</dt>
            <dd class="font-semibold">{{ customer.lastOrderAt ? formatDate(customer.lastOrderAt) : '—' }}</dd>
          </div>
          <div class="rounded-xl bg-muted p-3">
            <dt class="text-xs text-fg-muted">Ticket promedio</dt>
            <dd class="font-semibold">{{ customer.avgTicket ? formatCOP(customer.avgTicket) : '—' }}</dd>
          </div>
          <div class="rounded-xl bg-muted p-3">
            <dt class="text-xs text-fg-muted">Lista de precios</dt>
            <dd class="font-semibold">{{ priceList?.name ?? 'Precio base' }}</dd>
          </div>
          <div class="rounded-xl bg-muted p-3">
            <dt class="text-xs text-fg-muted">Pedidos</dt>
            <dd class="font-semibold">{{ customer.ordersCount }}</dd>
          </div>
        </dl>
        <p class="text-sm text-fg-muted">
          Visita:
          <span v-if="customer.visitDays.length">{{ [...customer.visitDays].sort().map((d) => WEEKDAYS_SHORT[d]).join(', ') }}</span>
          <span v-else>sin días asignados</span>
        </p>
      </section>

      <div class="mt-4 grid gap-2">
        <button class="btn-primary min-h-14 text-lg" @click="takeOrder"><ShoppingCart class="h-6 w-6" /> Tomar pedido</button>
        <button class="btn-secondary" :disabled="repeating" @click="repeatLast">
          <Loader2 v-if="repeating" class="h-5 w-5 animate-spin" /><Repeat v-else class="h-5 w-5" /> Repetir último pedido
        </button>
      </div>

      <h2 class="mb-2 mt-6 flex items-center gap-2 font-semibold"><History class="h-5 w-5" /> Pedidos recientes</h2>
      <ul class="space-y-2">
        <li v-for="o in local" :key="o.key" class="card flex items-center justify-between p-3 text-sm">
          <div>
            <p class="font-medium">{{ o.label }}</p>
            <p class="text-fg-muted">{{ formatDateTime(o.at) }} · desde este equipo</p>
          </div>
          <p class="font-semibold">{{ formatCOP(o.total) }}</p>
        </li>
        <li v-for="o in remote.filter((r) => !local.some((l) => l.label === `Pedido #${r.number}`))" :key="o.id" class="card flex items-center justify-between p-3 text-sm">
          <div>
            <p class="font-medium">#{{ o.number }} · {{ STATUS[o.status] ?? o.status }}</p>
            <p class="text-fg-muted">{{ formatDate(o.createdAt) }}</p>
          </div>
          <p class="font-semibold">{{ formatCOP(o.total) }}</p>
        </li>
        <li v-if="!local.length && !remote.length" class="text-sm text-fg-muted">Sin pedidos {{ isOnline ? '' : 'en este equipo' }}.</li>
      </ul>
    </template>
  </div>
</template>
