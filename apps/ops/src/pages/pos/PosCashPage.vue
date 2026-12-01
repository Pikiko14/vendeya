<script setup lang="ts">
import { CASH_MOVEMENT_TYPES, countCash, formatCOP, formatDateTime, POS_PAYMENT_KEYS, POS_PAYMENT_METHODS, type CashMovementType, type DenominationCount, type PosPaymentMethod } from '@vendeya/shared';
import { Camera, CheckCircle2, ExternalLink, Loader2, TriangleAlert, Vault, WifiOff } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import DenominationCounter from '@/components/pos/DenominationCounter.vue';
import MoneyInput from '@/components/pos/MoneyInput.vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { closeSummary } from '@/pos/logic';
import type { PosCloseResult, PosCloseSummary } from '@/pos/types';
import { usePosStore } from '@/stores/pos';
import { toast } from '@/stores/toast';

const pos = usePosStore();

// ───────── Movimientos ─────────
const mType = ref<CashMovementType>('OUT');
const mAmount = ref(0);
const mReason = ref('');
const mFile = ref<File | null>(null);
const mSaving = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

async function saveMovement() {
  mSaving.value = true;
  try {
    await pos.addMovement({ type: mType.value, amount: mAmount.value, reason: mReason.value.trim(), file: mFile.value });
    toast.success(`${CASH_MOVEMENT_TYPES[mType.value]} registrado`, formatCOP(mAmount.value));
    mAmount.value = 0;
    mReason.value = '';
    mFile.value = null;
    if (fileInput.value) fileInput.value.value = '';
  } catch (e) {
    toast.error('No se pudo registrar', e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
  } finally {
    mSaving.value = false;
  }
}

// ───────── Cierre ─────────
const counted = ref<DenominationCount>({ bills: {}, coins: {} });
const countedOther = ref<Partial<Record<PosPaymentMethod, number>>>({});
const otherMethods = POS_PAYMENT_KEYS.filter((k) => k !== 'CASH');
const notes = ref('');
const forcePending = ref(false);
const closing = ref(false);
const closeError = ref<string | null>(null);
const confirmOpen = ref(false);

for (const k of otherMethods) countedOther.value[k] = 0;
// Por defecto lo contado en otros medios = lo esperado (vouchers cuadrados); el cajero lo ajusta.
watch(
  () => pos.session?.clientId,
  () => {
    for (const k of otherMethods) countedOther.value[k] = pos.expected[k];
  },
  { immediate: true },
);

const live = computed<PosCloseSummary>(() => closeSummary(pos.expected, countCash(counted.value), countedOther.value));
const sessionPending = computed(() => pos.sessionUnsynced);

async function close() {
  closeError.value = null;
  closing.value = true;
  try {
    await pos.closeSession({ counted: counted.value, countedOther: countedOther.value, notes: notes.value, forceWithPending: forcePending.value });
    confirmOpen.value = false;
    counted.value = { bills: {}, coins: {} };
    notes.value = '';
    forcePending.value = false;
    toast.success('Caja cerrada');
    zUrl.value = await pos.zReportUrl();
  } catch (e) {
    closeError.value = e instanceof Error && !('status' in e) ? e.message : errorMessage(e);
  } finally {
    closing.value = false;
  }
}

const zUrl = ref<string | null>(null);
const closed = computed(() => pos.lastClosed);
const closedSummary = computed<PosCloseResult | PosCloseSummary | null>(() => closed.value?.closeServer ?? closed.value?.closeLocal ?? null);
watch(
  () => closed.value?.closeServer?.zReportUrl,
  (u) => {
    if (u) zUrl.value = u;
  },
);
async function loadZ() {
  zUrl.value = await pos.zReportUrl();
  if (!zUrl.value) toast.info('Informe Z aún no disponible', 'Se genera cuando el cierre llega al servidor.');
}

function diffClass(n: number) {
  return n === 0 ? 'text-success' : n > 0 ? 'text-primary' : 'text-danger';
}
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto max-w-4xl space-y-4 p-4">
      <!-- Resultado del último cierre -->
      <section v-if="!pos.session && closed && closedSummary" class="card space-y-3 p-4" data-testid="close-result">
        <div class="flex items-center gap-2">
          <CheckCircle2 class="h-6 w-6 text-success" />
          <h1 class="flex-1 text-xl font-bold">Caja cerrada · {{ closed.registerName }}</h1>
          <span class="chip" :class="closed.closeServer ? 'bg-success/10 text-success' : 'bg-warning/15 text-warning'">{{ closed.closeServer ? 'Confirmado por el servidor' : 'Cálculo local · pendiente de sincronizar' }}</span>
        </div>
        <p class="text-sm text-fg-muted">Cerrada {{ formatDateTime(closed.closedAt) }}</p>
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-fg-muted"><th class="py-1">Medio</th><th class="text-right">Esperado</th><th class="text-right">Contado</th><th class="text-right">Diferencia</th></tr>
          </thead>
          <tbody>
            <tr v-for="k in POS_PAYMENT_KEYS" :key="k" class="border-t border-border">
              <td class="py-1.5">{{ POS_PAYMENT_METHODS[k] }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(closedSummary.expectedByMethod[k] ?? 0) }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(closedSummary.countedByMethod[k] ?? 0) }}</td>
              <td class="text-right font-bold tabular-nums" :class="diffClass(closedSummary.differenceByMethod[k] ?? 0)">{{ formatCOP(closedSummary.differenceByMethod[k] ?? 0) }}</td>
            </tr>
          </tbody>
        </table>
        <div class="flex flex-wrap gap-2">
          <a v-if="zUrl" :href="zUrl" target="_blank" rel="noopener" class="btn-primary"><ExternalLink class="h-5 w-5" /> Ver informe Z</a>
          <button v-else class="btn-secondary" :disabled="!isOnline" @click="loadZ"><ExternalLink class="h-5 w-5" /> Informe Z</button>
          <RouterLink to="/pos" class="btn-secondary"><Vault class="h-5 w-5" /> Abrir otra caja</RouterLink>
        </div>
      </section>

      <div v-if="!pos.session && !closed" class="py-16 text-center text-fg-muted">
        <p>No hay una caja abierta en este equipo.</p>
        <RouterLink to="/pos" class="btn-primary mt-4">Abrir caja</RouterLink>
      </div>

      <template v-if="pos.session">
        <section class="grid gap-3 sm:grid-cols-3">
          <div class="card p-3">
            <p class="text-xs text-fg-muted">Base inicial</p>
            <p class="text-xl font-bold tabular-nums">{{ formatCOP(pos.session.openingFloat) }}</p>
          </div>
          <div class="card p-3">
            <p class="text-xs text-fg-muted">Ventas del turno</p>
            <p class="text-xl font-bold tabular-nums">{{ pos.sales.filter((s) => s.status !== 'voided').length }} · {{ formatCOP(pos.sales.filter((s) => s.status !== 'voided').reduce((a, s) => a + s.totals.total, 0)) }}</p>
          </div>
          <div class="card p-3">
            <p class="text-xs text-fg-muted">Efectivo esperado</p>
            <p class="text-xl font-bold tabular-nums" data-testid="expected-cash">{{ formatCOP(pos.expected.CASH) }}</p>
          </div>
        </section>
        <p v-if="pos.session.adopted" class="rounded-xl bg-warning/10 p-3 text-sm text-warning">Esta caja se retomó del servidor: las ventas hechas antes en este equipo no están aquí, el esperado definitivo lo calcula el servidor al cerrar.</p>

        <!-- Movimientos -->
        <section class="card space-y-3 p-4">
          <h2 class="text-lg font-bold">Movimientos de caja</h2>
          <form class="grid gap-3 sm:grid-cols-2" @submit.prevent="saveMovement">
            <div class="sm:col-span-2">
              <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de movimiento">
                <button v-for="(label, k) in CASH_MOVEMENT_TYPES" :key="k" type="button" role="radio" :aria-checked="mType === k" class="btn border text-sm" :class="mType === k ? 'border-primary bg-primary/10 text-primary' : 'border-border'" @click="mType = k">{{ label }}</button>
              </div>
            </div>
            <div>
              <label class="label" for="mov-amount">Monto</label>
              <MoneyInput id="mov-amount" v-model="mAmount" />
            </div>
            <div>
              <label class="label" for="mov-reason">Motivo</label>
              <input id="mov-reason" v-model="mReason" class="input" required minlength="3" maxlength="200" placeholder="p. ej. Pago domiciliario" />
            </div>
            <div class="sm:col-span-2">
              <label class="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border px-3 text-sm" :class="!isOnline && 'opacity-60'">
                <Camera class="h-5 w-5 text-fg-muted" />
                <span class="flex-1 truncate">{{ mFile ? mFile.name : isOnline ? 'Foto del soporte (opcional)' : 'Foto del soporte: requiere conexión' }}</span>
                <input ref="fileInput" type="file" accept="image/*" capture="environment" class="sr-only" :disabled="!isOnline" @change="mFile = ($event.target as HTMLInputElement).files?.[0] ?? null" />
              </label>
            </div>
            <button class="btn-primary sm:col-span-2" :disabled="mSaving || mAmount <= 0 || mReason.trim().length < 3"><Loader2 v-if="mSaving" class="h-5 w-5 animate-spin" /> Registrar {{ CASH_MOVEMENT_TYPES[mType].toLowerCase() }}</button>
          </form>
          <div v-if="pos.movements.length" class="divide-y divide-border rounded-xl border border-border text-sm">
            <div v-for="m in pos.movements" :key="m.clientId" class="flex items-center gap-2 p-2">
              <span class="chip" :class="m.type === 'IN' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'">{{ CASH_MOVEMENT_TYPES[m.type] }}</span>
              <span class="flex-1 truncate">{{ m.reason }}</span>
              <span class="text-xs text-fg-muted">{{ m.status === 'synced' ? 'Sincronizado' : m.status === 'failed' ? 'Con error' : 'En cola' }}</span>
              <span class="font-bold tabular-nums">{{ m.type === 'IN' ? '+' : '−' }}{{ formatCOP(m.amount) }}</span>
            </div>
          </div>
        </section>

        <!-- Cierre -->
        <section class="card space-y-4 p-4">
          <h2 class="text-lg font-bold">Cerrar caja (arqueo)</h2>
          <DenominationCounter v-model="counted" />
          <div>
            <p class="mb-2 text-sm font-semibold text-fg-muted">Otros medios contados (vouchers, comprobantes)</p>
            <div class="grid gap-2 sm:grid-cols-2">
              <div v-for="k in otherMethods" :key="k">
                <label class="label" :for="`other-${k}`">{{ POS_PAYMENT_METHODS[k] }} · esperado {{ formatCOP(pos.expected[k]) }}</label>
                <MoneyInput :id="`other-${k}`" v-model="countedOther[k]!" />
              </div>
            </div>
          </div>
          <table class="w-full text-sm" data-testid="close-preview">
            <thead>
              <tr class="text-left text-fg-muted"><th class="py-1">Medio</th><th class="text-right">Esperado</th><th class="text-right">Contado</th><th class="text-right">Diferencia</th></tr>
            </thead>
            <tbody>
              <tr v-for="k in POS_PAYMENT_KEYS" :key="k" class="border-t border-border">
                <td class="py-1.5">{{ POS_PAYMENT_METHODS[k] }}</td>
                <td class="text-right tabular-nums">{{ formatCOP(live.expectedByMethod[k]) }}</td>
                <td class="text-right tabular-nums">{{ formatCOP(live.countedByMethod[k]) }}</td>
                <td class="text-right font-bold tabular-nums" :class="diffClass(live.differenceByMethod[k])">{{ formatCOP(live.differenceByMethod[k]) }}</td>
              </tr>
            </tbody>
          </table>
          <div>
            <label class="label" for="close-notes">Notas</label>
            <textarea id="close-notes" v-model="notes" class="input min-h-20 py-2" maxlength="500" />
          </div>
          <div v-if="sessionPending" class="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm text-warning" role="alert">
            <p class="flex items-center gap-2 font-bold"><TriangleAlert class="h-4 w-4" /> Hay {{ sessionPending }} operaciones de esta caja sin sincronizar.</p>
            <p class="mt-1">{{ isOnline ? 'Se intentará sincronizar antes de cerrar.' : 'Estás sin conexión.' }} Si cierras con pendientes, el servidor recalculará el esperado cuando lleguen y la diferencia puede cambiar.</p>
            <label class="mt-2 flex items-center gap-2 font-semibold"><input v-model="forcePending" type="checkbox" class="h-5 w-5" /> Cerrar de todas formas con operaciones pendientes</label>
          </div>
          <p v-if="!isOnline" class="flex items-center gap-2 text-sm text-fg-muted"><WifiOff class="h-4 w-4" /> Sin conexión: el cierre se guarda y se envía al reconectar; el informe Z estará disponible después.</p>
          <p v-if="closeError" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ closeError }}</p>
          <button v-if="!confirmOpen" class="btn-danger w-full" :disabled="!isOnline && sessionPending > 0 && !forcePending" data-testid="close-register" @click="confirmOpen = true">Cerrar caja</button>
          <div v-else class="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3">
            <p class="flex-1 text-sm font-semibold">¿Cerrar {{ pos.session.registerName }} con {{ formatCOP(live.cashCounted) }} en efectivo (diferencia {{ formatCOP(live.cashDifference) }})?</p>
            <button class="btn-secondary" :disabled="closing" @click="confirmOpen = false">Cancelar</button>
            <button class="btn-danger" :disabled="closing" data-testid="close-confirm" @click="close"><Loader2 v-if="closing" class="h-5 w-5 animate-spin" /> Confirmar cierre</button>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>
