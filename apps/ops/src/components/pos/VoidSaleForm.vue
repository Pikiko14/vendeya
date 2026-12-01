<script setup lang="ts">
import { formatCOP, POS_PAYMENT_KEYS, POS_PAYMENT_METHODS } from '@vendeya/shared';
import { Ban, Loader2, RotateCcw, WifiOff } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { errorMessage, toApiError } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { PosVoidResult } from '@/pos/api';
import type { ShiftItem } from '@/pos/shift';
import { usePosStore } from '@/stores/pos';
import SupervisorDialog from './SupervisorDialog.vue';

/**
 * Anulación de una venta del turno: motivo obligatorio (≥ 3) + aprobación del supervisor (correo +
 * PIN → token) y luego POST /pos/sales/:id/void. Solo en línea y con la venta ya sincronizada.
 */
const props = defineProps<{ item: ShiftItem }>();
const emit = defineEmits<{ voided: [r: PosVoidResult] }>();
const pos = usePosStore();

const reason = ref('');
const asking = ref(false);
const busy = ref(false);
const token = ref<string | null>(null);
const error = ref<{ message: string; code: string } | null>(null);

const reasonOk = computed(() => reason.value.trim().length >= 3);
const refunds = computed(() => POS_PAYMENT_KEYS.filter((k) => props.item.byMethod[k] > 0).map((k) => ({ label: POS_PAYMENT_METHODS[k], amount: props.item.byMethod[k] })));
const hasDocument = computed(() => !!props.item.document);

/** Errores del servidor en lenguaje humano (nunca códigos). */
const FRIENDLY: Record<string, string> = {
  SESSION_CLOSED: 'Esta venta es de un turno que ya se cerró. Solo se pueden anular ventas del turno abierto; las demás se corrigen desde Pedidos o Facturación en el panel.',
  DOCUMENT_PENDING: 'La DIAN todavía no ha validado el documento de esta venta. Espera un par de minutos y toca «Reintentar» (no necesitas pedir el PIN otra vez).',
  SUPERVISOR_REQUIRED: 'La aprobación del supervisor no es válida o venció. Pide de nuevo el correo y el PIN.',
  APPROVAL_USED: 'Esa aprobación ya se usó. Pide al supervisor que apruebe de nuevo.',
  ALREADY_VOIDED: 'Esta venta ya estaba anulada.',
  NETWORK_ERROR: 'Se perdió la conexión. Revisa el internet y toca «Reintentar».',
};
const blockedMsg = computed(() => {
  if (!isOnline.value) return 'Necesitas conexión para anular.';
  if (props.item.status === 'PENDING' || !props.item.saleId) return 'La venta aún no se ha sincronizado: podrás anularla cuando llegue al servidor.';
  return null;
});
const canAsk = computed(() => !blockedMsg.value && reasonOk.value && !busy.value);

function start() {
  if (!canAsk.value) return;
  error.value = null;
  asking.value = true;
}

async function onApproved(t: string) {
  asking.value = false;
  token.value = t;
  await doVoid();
}

async function doVoid() {
  if (!token.value) return;
  busy.value = true;
  error.value = null;
  try {
    const r = await pos.voidShiftSale(props.item, reason.value, token.value);
    token.value = null;
    emit('voided', r);
  } catch (e) {
    const err = toApiError(e);
    const code = e instanceof Error && !('status' in e) ? 'LOCAL' : err.code;
    error.value = { message: code === 'LOCAL' ? (e as Error).message : (FRIENDLY[code] ?? errorMessage(e)), code };
    // El token sigue sirviendo para reintentar solo si el documento aún no estaba validado.
    if (code !== 'DOCUMENT_PENDING' && code !== 'NETWORK_ERROR') token.value = null;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="space-y-3 rounded-xl border border-danger/30 p-3" data-testid="void-form">
    <p class="text-lg font-bold text-danger">Anular esta venta</p>
    <ol class="space-y-2 text-sm" data-testid="void-steps">
      <li>
        <p class="font-semibold">1. Qué va a pasar</p>
        <ul class="ml-4 list-disc text-fg-muted">
          <li>
            Se devuelve el dinero al cliente ({{ formatCOP(item.total) }}):
            <span v-for="(r, i) in refunds" :key="r.label">{{ i ? ', ' : '' }}{{ r.label }} {{ formatCOP(r.amount) }}</span>. El efectivo devuelto sale de esta caja.
          </li>
          <li>Los productos vuelven al inventario de la sede.</li>
          <li v-if="hasDocument">Se emite una nota crédito que anula el documento electrónico ante la DIAN.</li>
          <li>La venta queda marcada como anulada (no se borra).</li>
        </ul>
      </li>
      <li><p class="font-semibold">2. Escribe el motivo</p></li>
    </ol>
    <p v-if="blockedMsg" class="flex items-center gap-2 rounded-lg bg-warning/15 p-2 text-sm font-medium text-warning" data-testid="void-blocked">
      <WifiOff class="h-4 w-4 shrink-0" /> {{ blockedMsg }}
    </p>
    <div>
      <label class="label" :for="`void-reason-${item.clientId}`">Motivo de la anulación (obligatorio)</label>
      <textarea :id="`void-reason-${item.clientId}`" v-model="reason" class="input min-h-16 py-2" maxlength="300" :disabled="!!blockedMsg || busy" data-testid="void-reason" />
      <p v-if="reason && !reasonOk" class="mt-1 text-xs text-danger">Escribe un poco más (mínimo 3 letras), por ejemplo «Cliente devolvió la prenda».</p>
    </div>
    <p class="text-sm"><span class="font-semibold">3. Aprobación del supervisor:</span> <span class="text-fg-muted">un supervisor escribe su correo y su PIN para autorizar.</span></p>
    <div v-if="error" class="rounded-lg bg-danger/10 p-2 text-sm font-medium text-danger" role="alert" data-testid="void-error">
      <p>{{ error.message }}</p>
      <button v-if="(error.code === 'DOCUMENT_PENDING' || error.code === 'NETWORK_ERROR') && token" class="btn-secondary mt-2 min-h-11 px-3 text-sm" :disabled="busy || !isOnline" @click="doVoid"><RotateCcw class="h-4 w-4" /> Reintentar</button>
    </div>
    <button class="btn-danger w-full" :disabled="!canAsk" data-testid="void-start" @click="start">
      <Loader2 v-if="busy" class="h-5 w-5 animate-spin" /><Ban v-else class="h-5 w-5" /> {{ busy ? 'Anulando…' : 'Pedir PIN del supervisor y anular' }}
    </button>
    <SupervisorDialog v-if="asking" action="void" :amount="item.total" :sale-client-id="item.clientId" :reason="reason.trim()" @close="asking = false" @approved="onApproved" />
  </div>
</template>
