<script setup lang="ts">
import { formatCOP, formatDateTime, POS_PAYMENT_METHODS } from '@vendeya/shared';
import { Ban, Receipt, RotateCcw } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import ReceiptDialog from '@/components/pos/ReceiptDialog.vue';
import SupervisorDialog from '@/components/pos/SupervisorDialog.vue';
import PosModal from '@/components/pos/PosModal.vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { PosSaleRecord } from '@/pos/types';
import { usePosStore } from '@/stores/pos';
import { toast } from '@/stores/toast';

const pos = usePosStore();
const scope = ref<'session' | 'all'>('session');
const allSales = ref<PosSaleRecord[]>([]);
watch(
  [scope, () => pos.sales],
  async () => {
    if (scope.value === 'all') allSales.value = await pos.allLocalSales();
  },
  { immediate: true },
);
const list = computed(() => (scope.value === 'session' ? [...pos.sales].reverse() : allSales.value));
const receiptFor = ref<string | null>(null);

const statusChip: Record<PosSaleRecord['status'], { label: string; cls: string }> = {
  queued: { label: 'En cola', cls: 'bg-warning/15 text-warning' },
  synced: { label: 'Sincronizada', cls: 'bg-success/10 text-success' },
  failed: { label: 'Con error', cls: 'bg-danger/10 text-danger' },
  voided: { label: 'Anulada', cls: 'bg-muted text-fg-muted' },
};

// ───────── Anulación (en línea, con supervisor) ─────────
const voiding = ref<PosSaleRecord | null>(null);
const voidReason = ref('');
const askSupervisor = ref(false);
async function onApproved(token: string) {
  const s = voiding.value;
  askSupervisor.value = false;
  if (!s) return;
  try {
    await pos.voidSale(s, voidReason.value.trim(), token);
    toast.success(`Venta ${s.provisionalNumber} anulada`);
    voiding.value = null;
    voidReason.value = '';
  } catch (e) {
    toast.error('No se pudo anular', e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
  }
}
function retrySale(s: PosSaleRecord) {
  const op = pos.ops.find((o) => o.kind === 'sale' && o.refId === s.clientId && o.status === 'failed');
  if (op) void pos.retry(op.seq);
}
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto max-w-4xl space-y-3 p-4">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="flex-1 text-xl font-bold">Ventas</h1>
        <div class="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm">
          <button class="rounded-lg px-3 py-1.5 font-semibold" :class="scope === 'session' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="scope = 'session'">Turno actual</button>
          <button class="rounded-lg px-3 py-1.5 font-semibold" :class="scope === 'all' ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="scope = 'all'">En este equipo</button>
        </div>
      </div>
      <p v-if="!list.length" class="py-16 text-center text-fg-muted">Aún no hay ventas.</p>
      <div v-else class="divide-y divide-border rounded-xl border border-border bg-surface">
        <div v-for="s in list" :key="s.clientId" class="flex flex-wrap items-center gap-3 p-3" :data-sale="s.provisionalNumber">
          <div class="min-w-0 flex-1">
            <p class="font-semibold">
              {{ s.provisionalNumber }}
              <span v-if="s.result?.orderNumber" class="text-fg-muted">· #{{ s.result.orderNumber }}</span>
              <span v-if="s.result?.document?.fullNumber" class="text-fg-muted">· {{ s.result.document.fullNumber }}</span>
            </p>
            <p class="truncate text-xs text-fg-muted">
              {{ formatDateTime(s.createdAt) }} · {{ s.customer?.name ?? 'Consumidor final' }} · {{ s.payments.map((p) => POS_PAYMENT_METHODS[p.method]).join(' + ') }}
            </p>
            <p v-if="s.status === 'failed'" class="text-xs font-medium text-danger">{{ s.error }}</p>
          </div>
          <span class="chip" :class="statusChip[s.status].cls">{{ statusChip[s.status].label }}</span>
          <span class="w-28 text-right text-lg font-bold tabular-nums">{{ formatCOP(s.totals.total) }}</span>
          <div class="flex gap-1">
            <button class="btn-secondary min-h-10 px-3" aria-label="Ver tirilla" title="Ver tirilla" @click="receiptFor = s.clientId"><Receipt class="h-4 w-4" /></button>
            <button v-if="s.status === 'failed'" class="btn-secondary min-h-10 px-3" :disabled="!isOnline" aria-label="Reintentar" title="Reintentar" @click="retrySale(s)"><RotateCcw class="h-4 w-4" /></button>
            <button
              v-if="s.status === 'synced' && scope === 'session'"
              class="btn-secondary min-h-10 px-3 text-danger"
              :disabled="!isOnline"
              :title="isOnline ? 'Anular venta' : 'Anular requiere conexión'"
              aria-label="Anular venta"
              @click="voiding = s"
            >
              <Ban class="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <ReceiptDialog v-if="receiptFor" :client-id="receiptFor" @close="receiptFor = null" />
    <PosModal v-if="voiding && !askSupervisor" :title="`Anular venta ${voiding.provisionalNumber}`" size="sm" @close="voiding = null">
      <form class="space-y-3" @submit.prevent="askSupervisor = true">
        <p class="text-sm text-fg-muted">Total {{ formatCOP(voiding.totals.total) }}. La anulación devuelve el inventario y requiere supervisor.</p>
        <div>
          <label class="label" for="void-reason">Motivo</label>
          <input id="void-reason" v-model="voidReason" class="input" required minlength="3" maxlength="200" />
        </div>
        <button class="btn-danger w-full" :disabled="voidReason.trim().length < 3 || !isOnline">Continuar</button>
      </form>
    </PosModal>
    <SupervisorDialog v-if="voiding && askSupervisor" action="void" :amount="voiding.totals.total" :sale-client-id="voiding.clientId" :reason="voidReason" @close="askSupervisor = false" @approved="onApproved" />
  </div>
</template>
