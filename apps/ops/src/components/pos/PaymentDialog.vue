<script setup lang="ts">
import { formatCOP, POS_PAYMENT_KEYS, POS_PAYMENT_METHODS, settlePayments, type PosPaymentInput, type PosPaymentMethod } from '@vendeya/shared';
import { Banknote, CreditCard, Landmark, Loader2, Plus, Smartphone, Trash2, Zap } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import MoneyInput from './MoneyInput.vue';
import PosModal from './PosModal.vue';

/**
 * Cobro: efectivo (billetes rápidos y cambio), datáfono, Nequi, Bre-B, transferencia y pagos
 * mixtos. Se valida con `settlePayments` (el mismo cálculo del servidor).
 */
const props = defineProps<{ total: number; busy?: boolean }>();
const emit = defineEmits<{ close: []; pay: [payments: PosPaymentInput[]] }>();

const icons: Record<PosPaymentMethod, unknown> = { CASH: Banknote, CARD: CreditCard, NEQUI: Smartphone, BREB: Zap, TRANSFER: Landmark };
const QUICK = [10_000, 20_000, 50_000, 100_000];

const added = ref<PosPaymentInput[]>([]);
const method = ref<PosPaymentMethod>('CASH');
const amount = ref(0);
const received = ref(0);
const reference = ref('');
const error = ref<string | null>(null);

const paidSoFar = computed(() => added.value.reduce((s, p) => s + p.amount, 0));
const remaining = computed(() => Math.max(0, props.total - paidSoFar.value));

function resetCurrent() {
  amount.value = remaining.value;
  received.value = 0;
  reference.value = '';
}
resetCurrent();
watch(method, () => {
  error.value = null;
  resetCurrent();
});

/** Pago que se está editando, normalizado. */
const current = computed<PosPaymentInput | null>(() => {
  if (method.value === 'CASH') {
    const rec = received.value || amount.value;
    const amt = Math.min(rec, remaining.value);
    if (amt <= 0) return null;
    return { method: 'CASH', amount: amt, received: rec };
  }
  if (amount.value <= 0) return null;
  return { method: method.value, amount: amount.value, ...(reference.value.trim() ? { reference: reference.value.trim().slice(0, 60) } : {}) };
});

const all = computed(() => (current.value ? [...added.value, current.value] : added.value));
const preview = computed(() => {
  try {
    return { ok: true as const, ...settlePayments(props.total, all.value) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : 'Pago inválido' };
  }
});
const coveredNow = computed(() => all.value.reduce((s, p) => s + p.amount, 0));
const cashChange = computed(() => (current.value?.method === 'CASH' ? (current.value.received ?? 0) - current.value.amount : 0));

function quick(v: number | 'exact') {
  if (v === 'exact') {
    received.value = remaining.value;
    amount.value = remaining.value;
  } else {
    received.value = v;
    amount.value = Math.min(v, remaining.value);
  }
}

function addPartial() {
  error.value = null;
  const c = current.value;
  if (!c) return;
  if (c.amount > remaining.value) {
    error.value = 'Ese monto supera lo que falta por pagar';
    return;
  }
  added.value = [...added.value, c];
  method.value = method.value === 'CASH' ? 'CARD' : 'CASH';
  resetCurrent();
}

function removeAt(i: number) {
  added.value = added.value.filter((_, j) => j !== i);
  resetCurrent();
}

function confirm() {
  error.value = null;
  if (!preview.value.ok) {
    error.value = preview.value.message;
    return;
  }
  emit('pay', all.value);
}
</script>

<template>
  <PosModal title="Cobrar" size="lg" :closable="!busy" @close="emit('close')">
    <form class="space-y-4" @submit.prevent="confirm">
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="rounded-xl bg-muted p-2">
          <p class="text-xs text-fg-muted">Total</p>
          <p class="text-xl font-bold tabular-nums" data-testid="pay-total">{{ formatCOP(total) }}</p>
        </div>
        <div class="rounded-xl bg-muted p-2">
          <p class="text-xs text-fg-muted">Falta</p>
          <p class="text-xl font-bold tabular-nums" :class="total - coveredNow > 0 ? 'text-warning' : 'text-success'">{{ formatCOP(Math.max(0, total - coveredNow)) }}</p>
        </div>
        <div class="rounded-xl bg-success/10 p-2 text-success">
          <p class="text-xs">Cambio</p>
          <p class="text-xl font-bold tabular-nums" data-testid="pay-change">{{ formatCOP(preview.ok ? preview.change : Math.max(0, cashChange)) }}</p>
        </div>
      </div>

      <div v-if="added.length" class="space-y-1">
        <p class="text-sm font-semibold text-fg-muted">Pagos agregados</p>
        <div v-for="(p, i) in added" :key="i" class="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
          <span class="flex-1 font-medium">{{ POS_PAYMENT_METHODS[p.method] }}<span v-if="p.reference" class="text-fg-muted"> · Ref. {{ p.reference }}</span></span>
          <span class="font-bold tabular-nums">{{ formatCOP(p.amount) }}</span>
          <button type="button" class="rounded p-1 text-fg-muted hover:text-danger" :aria-label="`Quitar pago ${POS_PAYMENT_METHODS[p.method]}`" @click="removeAt(i)"><Trash2 class="h-4 w-4" /></button>
        </div>
      </div>

      <div v-if="remaining > 0" class="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Medio de pago">
        <button
          v-for="k in POS_PAYMENT_KEYS"
          :key="k"
          type="button"
          role="radio"
          :aria-checked="method === k"
          class="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-semibold"
          :class="method === k ? 'border-primary bg-primary/10 text-primary' : 'border-border'"
          @click="method = k"
        >
          <component :is="icons[k]" class="h-5 w-5" />
          {{ k === 'CARD' ? 'Datáfono' : POS_PAYMENT_METHODS[k] }}
        </button>
      </div>

      <div v-if="remaining > 0 && method === 'CASH'" class="space-y-3">
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary min-h-11 flex-1" data-quick="exact" @click="quick('exact')">Exacto</button>
          <button v-for="b in QUICK" :key="b" type="button" class="btn-secondary min-h-11 flex-1 tabular-nums" :data-quick="b" @click="quick(b)">{{ formatCOP(b) }}</button>
        </div>
        <div>
          <label class="label" for="pay-received">Recibido en efectivo</label>
          <MoneyInput id="pay-received" v-model="received" large :placeholder="formatCOP(remaining)" />
        </div>
      </div>
      <div v-else-if="remaining > 0" class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="label" for="pay-amount">Monto</label>
          <MoneyInput id="pay-amount" v-model="amount" large />
        </div>
        <div>
          <label class="label" for="pay-ref">{{ method === 'CARD' ? 'Referencia del voucher' : 'Referencia (opcional)' }}</label>
          <input id="pay-ref" v-model="reference" class="input" maxlength="60" autocomplete="off" />
        </div>
      </div>

      <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ error }}</p>
      <p v-else-if="!preview.ok && coveredNow > 0" class="text-sm text-fg-muted">{{ preview.message }}</p>

      <div class="flex flex-wrap gap-2">
        <button v-if="remaining > 0 && current && current.amount < remaining" type="button" class="btn-secondary flex-1" @click="addPartial"><Plus class="h-5 w-5" /> Agregar pago parcial (mixto)</button>
        <button class="btn-primary flex-[2] text-lg" :disabled="busy || !preview.ok" data-testid="pay-confirm">
          <Loader2 v-if="busy" class="h-5 w-5 animate-spin" />
          Confirmar {{ formatCOP(total) }}
        </button>
      </div>
    </form>
  </PosModal>
</template>
