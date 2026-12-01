<script setup lang="ts">
import { EDOC_STATUS_LABELS, formatCOP, formatDateTime, POS_PAYMENT_KEYS, POS_PAYMENT_METHODS, type EDocStatus, type PosPaymentMethod } from '@vendeya/shared';
import { ArrowLeft, Loader2, Mail, MessageCircle, Printer, RefreshCw, Search, WifiOff, X } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { PosVoidResult } from '@/pos/api';
import { printReceipt, readReceiptWidth, saveReceiptWidth, type ReceiptWidth } from '@/pos/print';
import { dianState, filterShiftSales, SHIFT_STATUS_LABEL, shiftTotals, type ShiftItem } from '@/pos/shift';
import type { PosSaleRecord } from '@/pos/types';
import { useAuthStore } from '@/stores/auth';
import { usePosStore } from '@/stores/pos';
import { toast } from '@/stores/toast';
import PosReceipt from './PosReceipt.vue';
import VoidSaleForm from './VoidSaleForm.vue';

/**
 * "Ventas del turno" dentro de la pantalla de venta (F4): ventas de la caja abierta (servidor +
 * pendientes del equipo), búsqueda, filtro por medio de pago, totales netos que cuadran con el
 * arqueo, detalle, reimpresión (COPIA), reenvío y anulación con supervisor.
 */
const emit = defineEmits<{ close: [] }>();
const pos = usePosStore();
const auth = useAuthStore();

const q = ref('');
const method = ref<PosPaymentMethod | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);
const list = computed(() => filterShiftSales(pos.shiftItems, q.value, method.value));
/** Totales del turno completo (no del filtro): son los que deben cuadrar con el arqueo. */
const totals = computed(() => shiftTotals(pos.shiftItems));
const expectedCash = computed(() => pos.expected.CASH);

const selected = ref<string | null>(null);
const item = computed(() => pos.shiftItems.find((i) => i.clientId === selected.value) ?? null);
const receipt = shallowRef<PosSaleRecord | null>(null);
const loadingReceipt = ref(false);
const voidResult = computed<PosVoidResult | null>(() => (pos.lastVoid && pos.lastVoid.clientId === selected.value ? pos.lastVoid.result : null));

async function open(it: ShiftItem) {
  selected.value = it.clientId;
  await loadReceipt();
}
async function loadReceipt() {
  const it = item.value;
  if (!it) return;
  loadingReceipt.value = true;
  try {
    receipt.value = await pos.shiftReceipt(it);
  } finally {
    loadingReceipt.value = false;
  }
}
function back() {
  selected.value = null;
  receipt.value = null;
  void nextTick(() => searchEl.value?.focus());
}

// ───────── Reimpresión (COPIA) ─────────
const width = ref<ReceiptWidth>(readReceiptWidth());
function setWidth(w: ReceiptWidth) {
  width.value = w;
  saveReceiptWidth(w);
}
function reprint() {
  if (receipt.value) printReceipt(width.value);
}

// ───────── Reenvío ─────────
const email = ref('');
const sending = ref<'email' | 'chat' | null>(null);
const sendBlocked = computed(() => {
  if (!isOnline.value) return 'Necesitas conexión para reenviar.';
  if (!item.value?.saleId) return 'La venta aún no se ha sincronizado.';
  if (!item.value.document) return 'La venta no tiene documento electrónico para enviar.';
  return null;
});
async function send(kind: 'email' | 'chat') {
  if (!item.value) return;
  sending.value = kind;
  try {
    await pos.sendShiftReceipt(item.value, kind === 'email' ? { email: email.value.trim() } : { chat: true });
    toast.success(kind === 'email' ? 'Enviada por correo' : 'Enviada por WhatsApp');
  } catch (e) {
    toast.error('No se pudo enviar', e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
  } finally {
    sending.value = null;
  }
}

async function onVoided(_r: PosVoidResult) {
  await loadReceipt();
}
// Al quedar anulada (el formulario se desmonta), se recarga la tirilla para que la copia diga "ANULADA".
watch(
  () => item.value?.status,
  (st, before) => {
    if (st === 'VOIDED' && before && before !== 'VOIDED') void loadReceipt();
  },
);

// ───────── Carga y teclado ─────────
onMounted(() => {
  void pos.loadShift();
  void nextTick(() => searchEl.value?.focus());
  window.addEventListener('keydown', onKey, true);
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
watch(isOnline, (on) => {
  if (on) void pos.loadShift();
});
function onKey(e: KeyboardEvent) {
  // Con un diálogo (supervisor) abierto encima, él maneja Esc.
  if (document.querySelectorAll('[data-pos-modal]').length > 0) return;
  if (e.key === 'Escape' || e.key === 'F4') {
    e.preventDefault();
    e.stopPropagation();
    if (selected.value && e.key === 'Escape') back();
    else emit('close');
  }
}

const toneCls = { success: 'bg-success/10 text-success', warning: 'bg-warning/15 text-warning', danger: 'bg-danger/10 text-danger', muted: 'bg-muted text-fg-muted' } as const;
const statusCls = { COMPLETED: 'bg-success/10 text-success', VOIDED: 'bg-muted text-fg-muted line-through', PENDING: 'bg-accent/15 text-accent' } as const;
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
const methodsLabel = (it: ShiftItem) => it.methods.map((m) => (m === 'CARD' ? 'Datáfono' : POS_PAYMENT_METHODS[m])).join(' + ') || '—';
const docLabel = (s: string) => EDOC_STATUS_LABELS[s as EDocStatus] ?? s;
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-40 flex justify-end bg-black/40" data-shift-panel @click.self="emit('close')">
      <aside class="flex h-full w-full max-w-xl animate-slide-up flex-col border-l border-border bg-surface shadow-pop" role="dialog" aria-modal="true" aria-label="Ventas del turno">
        <!-- Encabezado -->
        <div class="flex items-center gap-2 border-b border-border px-3 py-2">
          <button v-if="selected" class="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted" aria-label="Volver al listado" @click="back"><ArrowLeft class="h-5 w-5" /></button>
          <div class="min-w-0 flex-1">
            <h2 class="truncate text-lg font-bold">{{ item ? `Venta ${item.provisionalNumber}` : 'Ventas del turno' }}</h2>
            <p class="truncate text-xs text-fg-muted">{{ pos.session?.registerName }} · desde {{ pos.session ? formatDateTime(pos.session.openedAt) : '' }}</p>
          </div>
          <button v-if="!selected" class="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted" :disabled="!isOnline || pos.shiftLoading" aria-label="Actualizar" @click="pos.loadShift()">
            <RefreshCw class="h-5 w-5" :class="pos.shiftLoading && 'animate-spin'" />
          </button>
          <button class="flex h-11 items-center gap-1 rounded-lg px-2 text-sm text-fg-muted hover:bg-muted" aria-label="Cerrar panel (F4)" @click="emit('close')"><X class="h-5 w-5" /> <span class="hidden sm:inline">F4</span></button>
        </div>
        <p v-if="!isOnline" class="flex items-center gap-2 bg-warning/15 px-3 py-2 text-sm font-medium text-warning"><WifiOff class="h-4 w-4" /> Sin conexión: se muestran las ventas guardadas en este equipo.</p>
        <p v-else-if="pos.shiftError" class="bg-danger/10 px-3 py-2 text-sm text-danger">{{ pos.shiftError }}</p>

        <!-- Listado -->
        <template v-if="!item">
          <div class="space-y-2 border-b border-border p-3">
            <label class="relative block">
              <span class="sr-only">Buscar venta</span>
              <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" />
              <input ref="searchEl" v-model="q" class="input pl-11" placeholder="Número o cliente" autocomplete="off" data-testid="shift-search" />
            </label>
            <div class="scrollbar-none flex gap-1 overflow-x-auto" role="radiogroup" aria-label="Filtrar por medio de pago">
              <button class="chip min-h-11 shrink-0 px-3" :class="!method ? 'bg-primary text-primary-fg' : 'bg-muted'" role="radio" :aria-checked="!method" @click="method = null">Todos</button>
              <button v-for="k in POS_PAYMENT_KEYS" :key="k" class="chip min-h-11 shrink-0 px-3" :class="method === k ? 'bg-primary text-primary-fg' : 'bg-muted'" role="radio" :aria-checked="method === k" @click="method = k">
                {{ k === 'CARD' ? 'Datáfono' : POS_PAYMENT_METHODS[k] }}
              </button>
            </div>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto">
            <div v-if="!list.length" class="p-8 text-center text-fg-muted" data-testid="shift-empty">
              <template v-if="pos.shiftItems.length">
                <p class="font-semibold text-fg">No encontramos ventas con ese filtro.</p>
                <p class="mt-1 text-sm">Prueba con el número de la tirilla (p. ej. C1-000002), el número de venta o el nombre del cliente.</p>
                <button class="btn-secondary mt-3" @click="q = ''; method = null">Ver todas las ventas</button>
              </template>
              <template v-else>
                <p class="font-semibold text-fg">Aún no hay ventas en este turno.</p>
                <p class="mt-1 text-sm">Cobra tu primera venta y aparecerá aquí para reimprimirla, reenviarla o anularla.</p>
                <button class="btn-primary mt-3" @click="emit('close')">Ir a vender</button>
              </template>
            </div>
            <button v-for="it in list" :key="it.clientId" class="flex w-full items-start gap-3 border-b border-border p-3 text-left hover:bg-muted" :data-shift-sale="it.provisionalNumber" @click="open(it)">
              <span class="w-12 shrink-0 pt-0.5 text-sm tabular-nums text-fg-muted">{{ time(it.createdAt) }}</span>
              <span class="min-w-0 flex-1">
                <span class="block truncate font-semibold">{{ it.provisionalNumber }}<span v-if="it.orderNumber" class="font-normal text-fg-muted"> · #{{ it.orderNumber }}</span></span>
                <span class="block truncate text-xs text-fg-muted">{{ it.customerName ?? 'Consumidor final' }} · {{ methodsLabel(it) }}</span>
                <span class="mt-1 flex flex-wrap gap-1">
                  <span class="chip" :class="statusCls[it.status]">{{ SHIFT_STATUS_LABEL[it.status] }}</span>
                  <span class="chip" :class="toneCls[dianState(it).tone]">DIAN: {{ dianState(it).label }}</span>
                  <span v-if="it.creditNote" class="chip bg-muted text-fg-muted">NC {{ it.creditNote.fullNumber }}</span>
                  <span v-if="it.syncError" class="chip bg-danger/10 text-danger">Error al sincronizar</span>
                </span>
              </span>
              <span class="shrink-0 text-right font-bold tabular-nums" :class="it.status === 'VOIDED' && 'text-fg-muted line-through'">{{ formatCOP(it.total) }}</span>
            </button>
          </div>
          <!-- Totales netos del turno -->
          <div class="space-y-1 border-t border-border bg-muted/50 p-3 text-sm" data-testid="shift-totals">
            <div class="flex justify-between font-bold">
              <span>Neto del turno · {{ totals.count }} ventas<template v-if="totals.voided"> ({{ totals.voided }} anuladas)</template></span>
              <span class="tabular-nums">{{ formatCOP(totals.net) }}</span>
            </div>
            <div class="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
              <template v-for="k in POS_PAYMENT_KEYS" :key="k">
                <div v-if="totals.netByMethod[k]" class="flex justify-between">
                  <span class="text-fg-muted">{{ POS_PAYMENT_METHODS[k] }}</span><span class="tabular-nums">{{ formatCOP(totals.netByMethod[k]) }}</span>
                </div>
              </template>
            </div>
            <p class="text-xs text-fg-muted">Efectivo esperado en caja (base + efectivo neto ± movimientos): <strong class="text-fg">{{ formatCOP(expectedCash) }}</strong></p>
            <p v-if="totals.pending" class="text-xs text-accent">Incluye {{ totals.pending }} venta(s) pendiente(s) de sincronizar.</p>
          </div>
        </template>

        <!-- Detalle -->
        <div v-else class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div class="flex flex-wrap gap-1">
            <span class="chip" :class="statusCls[item.status]">{{ SHIFT_STATUS_LABEL[item.status] }}</span>
            <span class="chip" :class="toneCls[dianState(item).tone]">DIAN: {{ dianState(item).label }}</span>
            <span v-if="item.document?.fullNumber" class="chip bg-muted">{{ item.document.fullNumber }} · {{ docLabel(item.document.status) }}</span>
            <span v-if="item.creditNote" class="chip bg-muted">Nota crédito {{ item.creditNote.fullNumber }} · {{ docLabel(item.creditNote.status) }}</span>
          </div>
          <p v-if="item.voidReason" class="text-sm text-fg-muted">Motivo de anulación: {{ item.voidReason }}</p>
          <p v-if="item.syncError" class="rounded-lg bg-danger/10 p-2 text-sm text-danger">{{ item.syncError }}</p>

          <div v-if="voidResult" class="space-y-1 rounded-xl border border-success/40 bg-success/10 p-3 text-sm" role="status" data-testid="void-result">
            <p class="font-bold text-success">Venta anulada</p>
            <p v-if="voidResult.creditNote">Nota crédito {{ voidResult.creditNote.fullNumber }} · {{ docLabel(voidResult.creditNote.status) }}</p>
            <p v-for="r in voidResult.refunds" :key="r.method">Devolución {{ POS_PAYMENT_METHODS[r.method as PosPaymentMethod] ?? r.method }}: {{ formatCOP(r.amount) }}</p>
            <p v-for="w in voidResult.warnings" :key="w" class="text-warning">{{ w }}</p>
          </div>

          <p v-if="loadingReceipt" class="flex items-center gap-2 text-sm text-fg-muted"><Loader2 class="h-4 w-4 animate-spin" /> Cargando detalle…</p>
          <template v-else-if="receipt">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-xs text-fg-muted"><th class="py-1">Producto</th><th class="text-right">Cant.</th><th class="text-right">Desc.</th><th class="text-right">Total</th></tr>
              </thead>
              <tbody>
                <tr v-for="(l, i) in receipt.lines" :key="i" class="border-t border-border">
                  <td class="py-1.5">{{ l.name }}<span v-if="l.detail" class="block text-xs text-fg-muted">{{ l.detail }} · {{ formatCOP(l.unitPrice) }}</span></td>
                  <td class="text-right tabular-nums">{{ l.quantity }}</td>
                  <td class="text-right tabular-nums">{{ l.discount ? `−${formatCOP(l.discount)}` : '' }}</td>
                  <td class="text-right font-semibold tabular-nums">{{ formatCOP(l.total) }}</td>
                </tr>
              </tbody>
            </table>
            <dl class="space-y-0.5 rounded-xl bg-muted p-3 text-sm">
              <div v-if="receipt.totals.lineDiscounts + receipt.totals.globalDiscount" class="flex justify-between"><dt>Descuentos</dt><dd class="tabular-nums">−{{ formatCOP(receipt.totals.lineDiscounts + receipt.totals.globalDiscount) }}</dd></div>
              <div class="flex justify-between font-bold"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(receipt.totals.total) }}</dd></div>
              <div v-for="(p, i) in receipt.payments" :key="i" class="flex justify-between">
                <dt>{{ POS_PAYMENT_METHODS[p.method] }}<template v-if="p.reference"> · {{ p.reference }}</template><template v-if="p.method === 'CASH' && p.received"> (recibido {{ formatCOP(p.received) }})</template></dt>
                <dd class="tabular-nums">{{ formatCOP(p.amount) }}</dd>
              </div>
              <div class="flex justify-between"><dt>Cambio entregado</dt><dd class="tabular-nums">{{ formatCOP(receipt.change) }}</dd></div>
            </dl>

            <!-- Reimpresión -->
            <div class="space-y-2 rounded-xl border border-border p-3">
              <div class="flex items-center gap-2">
                <p class="flex-1 font-semibold">Reimprimir tirilla (COPIA)</p>
                <button v-for="w in ['80', '58'] as const" :key="w" class="chip min-h-11 px-3" :class="width === w ? 'bg-primary text-primary-fg' : 'bg-muted'" @click="setWidth(w)">{{ w }} mm</button>
              </div>
              <div class="mx-auto w-fit overflow-hidden rounded border border-border bg-white">
                <PosReceipt :sale="receipt" :merchant-name="auth.merchantName" :location="pos.catalog?.location ?? null" :footer="pos.settings.receiptFooter" :width="width" copy />
              </div>
              <button class="btn-primary w-full" data-testid="shift-reprint" @click="reprint"><Printer class="h-5 w-5" /> Reimprimir copia</button>
            </div>

            <!-- Reenvío -->
            <div class="space-y-2 rounded-xl border border-border p-3">
              <p class="font-semibold">Reenviar</p>
              <p v-if="sendBlocked" class="text-sm text-warning" data-testid="send-blocked">{{ sendBlocked }}</p>
              <form class="flex gap-2" @submit.prevent="send('email')">
                <input v-model="email" class="input" type="email" required placeholder="correo@cliente.com" aria-label="Correo" :disabled="!!sendBlocked" />
                <button class="btn-secondary shrink-0" :disabled="!!sendBlocked || sending !== null" aria-label="Enviar por correo"><Loader2 v-if="sending === 'email'" class="h-5 w-5 animate-spin" /><Mail v-else class="h-5 w-5" /></button>
              </form>
              <button class="btn-secondary w-full" :disabled="!!sendBlocked || sending !== null" @click="send('chat')"><MessageCircle class="h-5 w-5" /> Enviar por WhatsApp</button>
            </div>
          </template>
          <p v-else class="text-sm text-fg-muted">No tenemos el detalle de esta venta en este equipo. Conéctate y vuelve a abrirla para verlo.</p>

          <VoidSaleForm v-if="item.status !== 'VOIDED'" :key="item.clientId" :item="item" @voided="onVoided" />
        </div>
      </aside>
    </div>
    <div v-if="receipt" class="pos-print-root" aria-hidden="true">
      <PosReceipt :sale="receipt" :merchant-name="auth.merchantName" :location="pos.catalog?.location ?? null" :footer="pos.settings.receiptFooter" :width="width" copy />
    </div>
  </Teleport>
</template>
