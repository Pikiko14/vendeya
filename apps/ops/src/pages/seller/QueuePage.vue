<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { CheckCircle2, CircleAlert, Clock, Inbox, Loader2, Pencil, RefreshCw, RotateCcw, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import type { QueueEntry } from '@/db';
import { http } from '@/lib/api';
import { isOnline } from '@/lib/network';
import { timeAgo } from '@/lib/text';
import type { Paged } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';
import { useSyncStore } from '@/stores/sync';

const sync = useSyncStore();
const auth = useAuthStore();
const router = useRouter();
const tab = ref<'pending' | 'failed' | 'sent'>(sync.failed.length ? 'failed' : 'pending');
const confirmDelete = ref<string | null>(null);

interface RemoteOrder {
  id: string;
  number: number;
  status: string;
  total: number;
  createdAt: string;
  customer: { name: string } | null;
}
const remote = ref<RemoteOrder[]>([]);

const list = computed(() => (tab.value === 'pending' ? sync.pending : tab.value === 'failed' ? sync.failed : []));

/** Mensaje claro según el código de error del API. */
function explain(e: QueueEntry): string {
  if (e.errorCode === 'PLAN_FEATURE_REQUIRED') return 'La preventa sin conexión es del plan Distribuidor. Pide al dueño del comercio que mejore el plan.';
  if (e.errorCode === 'ORDER_NOT_AVAILABLE') return 'No hay stock suficiente para algunos productos. Edita el pedido y reintenta.';
  if (e.errorCode === 'FORBIDDEN') return 'Tu usuario no tiene permiso para esta operación.';
  return 'El servidor rechazó la operación. Revísala y reintenta.';
}

function title(e: QueueEntry) {
  return e.kind === 'order' ? e.summary.customerName : e.summary.label;
}

async function loadRemote() {
  if (!isOnline.value || !auth.isAuthenticated) return;
  try {
    remote.value = (await http.get<Paged<RemoteOrder>>('/orders', { params: { channel: 'PRESALE', pageSize: 10 } })).items;
  } catch {
    /* opcional */
  }
}
onMounted(loadRemote);
watch(() => sync.lastSyncAt, loadRemote);

async function remove(id: string) {
  if (confirmDelete.value !== id) {
    confirmDelete.value = id;
    return;
  }
  confirmDelete.value = null;
  await sync.remove(id);
}

const STATUS: Record<string, string> = { PENDING: 'Pendiente', CONFIRMED: 'Confirmado', PREPARING: 'En preparación', READY: 'Listo', SHIPPED: 'Enviado', DELIVERED: 'Entregado', CANCELLED: 'Cancelado' };
</script>

<template>
  <div class="page">
    <div class="mb-3 flex items-start justify-between gap-2">
      <div>
        <h1 class="text-2xl font-bold">Sincronización</h1>
        <p class="text-sm text-fg-muted">Última: {{ sync.lastSyncAt ? `${formatDateTime(sync.lastSyncAt)} (${timeAgo(sync.lastSyncAt)})` : 'nunca' }}</p>
      </div>
      <button class="btn-primary min-h-11 px-3 text-sm" :disabled="!isOnline || sync.syncing" @click="sync.sync({ notify: true })">
        <RefreshCw class="h-4 w-4" :class="sync.syncing && 'animate-spin'" /> Sincronizar
      </button>
    </div>

    <div class="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="tablist">
      <button role="tab" :aria-selected="tab === 'pending'" class="min-h-10 rounded-lg text-sm font-semibold" :class="tab === 'pending' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="tab = 'pending'">Pendientes ({{ sync.pending.length }})</button>
      <button role="tab" :aria-selected="tab === 'failed'" class="min-h-10 rounded-lg text-sm font-semibold" :class="tab === 'failed' ? 'bg-surface text-danger shadow-card' : sync.failed.length ? 'text-danger' : 'text-fg-muted'" @click="tab = 'failed'">Con error ({{ sync.failed.length }})</button>
      <button role="tab" :aria-selected="tab === 'sent'" class="min-h-10 rounded-lg text-sm font-semibold" :class="tab === 'sent' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="tab = 'sent'">Enviados</button>
    </div>

    <template v-if="tab !== 'sent'">
      <EmptyState v-if="!list.length" :icon="tab === 'failed' ? CheckCircle2 : Inbox" :title="tab === 'failed' ? 'Sin errores' : 'Nada pendiente'" :description="tab === 'failed' ? 'Todas las operaciones se enviaron bien.' : 'Los pedidos que guardes sin conexión aparecerán aquí.'" />
      <ul class="space-y-2">
        <li v-for="e in list" :key="e.id" class="card p-4">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="truncate font-semibold">{{ title(e) }}</p>
              <p class="flex items-center gap-1 text-sm text-fg-muted">
                <Loader2 v-if="e.status === 'sending'" class="h-3.5 w-3.5 animate-spin" />
                <Clock v-else-if="e.status === 'pending'" class="h-3.5 w-3.5" />
                <CircleAlert v-else class="h-3.5 w-3.5 text-danger" />
                {{ e.kind === 'order' ? 'Pedido de preventa' : 'Conteo físico' }} · {{ formatDateTime(e.createdAt) }}
              </p>
              <p v-if="e.attempts" class="text-xs text-fg-muted">Intentos: {{ e.attempts }}<span v-if="e.status === 'pending' && e.lastError"> · {{ e.lastError }}</span></p>
            </div>
            <p v-if="e.kind === 'order'" class="shrink-0 font-bold tabular-nums">{{ formatCOP(e.summary.estimatedTotal) }}</p>
          </div>
          <ul v-if="e.kind === 'order'" class="mt-2 space-y-0.5 text-sm text-fg-muted">
            <li v-for="(l, i) in e.summary.lines" :key="i">{{ l.quantity }} × {{ l.label }} ({{ l.unitName }})</li>
          </ul>
          <div v-if="e.status === 'failed'" class="mt-3 rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">
            <p class="font-semibold">{{ explain(e) }}</p>
            <ul v-if="e.errorMessages?.length" class="ml-4 mt-1 list-disc">
              <li v-for="m in e.errorMessages" :key="m">{{ m }}</li>
            </ul>
          </div>
          <div v-if="e.status !== 'sending'" class="mt-3 flex gap-2">
            <button v-if="e.kind === 'order'" class="btn-secondary min-h-11 flex-1 text-sm" @click="router.push({ path: `/pedido/${e.payload.customerId}`, query: { edit: e.id } })"><Pencil class="h-4 w-4" /> Editar</button>
            <button v-if="e.status === 'failed'" class="btn-primary min-h-11 flex-1 text-sm" :disabled="!isOnline" @click="sync.retry(e.id)"><RotateCcw class="h-4 w-4" /> Reintentar</button>
            <button class="btn-ghost min-h-11 text-sm text-danger" :aria-label="`Descartar ${title(e)}`" @click="remove(e.id)"><Trash2 class="h-4 w-4" />{{ confirmDelete === e.id ? 'Confirmar' : '' }}</button>
          </div>
        </li>
      </ul>
    </template>

    <template v-else>
      <EmptyState v-if="!sync.sent.length" :icon="Inbox" title="Aún no hay envíos" description="Aquí verás las operaciones sincronizadas desde este equipo." />
      <ul class="space-y-2">
        <li v-for="e in sync.sent" :key="e.id" class="card flex items-center justify-between gap-2 p-4">
          <div class="min-w-0">
            <p class="truncate font-semibold">{{ e.kind === 'order' ? e.summary.customerName : e.summary.label }}</p>
            <p class="text-sm text-fg-muted">
              <CheckCircle2 class="inline h-3.5 w-3.5 text-success" />
              {{ e.kind === 'order' && e.result?.number ? `Pedido #${e.result.number}` : 'Enviado' }} · {{ formatDateTime(e.sentAt) }}
            </p>
          </div>
          <p v-if="e.kind === 'order'" class="shrink-0 font-bold tabular-nums">{{ formatCOP(e.result?.total ?? e.summary.estimatedTotal) }}</p>
        </li>
      </ul>
      <template v-if="remote.length">
        <h2 class="mb-2 mt-6 font-semibold">Preventa en el servidor</h2>
        <ul class="space-y-2">
          <li v-for="o in remote" :key="o.id" class="card flex items-center justify-between p-3 text-sm">
            <div>
              <p class="font-medium">#{{ o.number }} · {{ o.customer?.name ?? 'Sin cliente' }}</p>
              <p class="text-fg-muted">{{ formatDate(o.createdAt) }} · {{ STATUS[o.status] ?? o.status }}</p>
            </div>
            <p class="font-semibold">{{ formatCOP(o.total) }}</p>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>
