<script setup lang="ts">
import { countCash, formatCOP, formatDateTime, type DenominationCount } from '@vendeya/shared';
import { Loader2, RefreshCw, Vault, WifiOff } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';
import { usePosStore } from '@/stores/pos';
import DenominationCounter from './DenominationCounter.vue';
import MoneyInput from './MoneyInput.vue';

/** Apertura de caja: caja (de la sede asignada), base inicial (opcional por denominaciones) y cajero. */
const pos = usePosStore();
const auth = useAuthStore();
const registerId = ref('');
const byDenomination = ref(false);
const count = ref<DenominationCount>({ bills: {}, coins: {} });
const amount = ref(0);
const loading = ref(false);
const loadingRegisters = ref(false);
const error = ref<string | null>(null);

const float = computed(() => (byDenomination.value ? countCash(count.value) : amount.value));
const selected = computed(() => pos.registers.find((r) => r.id === registerId.value) ?? null);
const groups = computed(() => {
  const m = new Map<string, typeof pos.registers>();
  for (const r of pos.registers) {
    const k = r.location?.name ?? r.locationName ?? 'Sede';
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m];
});

async function loadRegisters() {
  loadingRegisters.value = true;
  error.value = null;
  try {
    await pos.loadRegisters();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loadingRegisters.value = false;
  }
}
onMounted(() => {
  if (isOnline.value) void loadRegisters();
});
watch(
  () => pos.registers,
  (list) => {
    if (!registerId.value && list.length === 1) registerId.value = list[0]!.id;
  },
  { immediate: true },
);

async function open() {
  if (!selected.value) return;
  error.value = null;
  loading.value = true;
  try {
    await pos.openSession({ register: selected.value, openingFloat: float.value, ...(byDenomination.value ? { openingCount: count.value } : {}) });
  } catch (e) {
    error.value = e instanceof Error && !('status' in e) ? e.message : errorMessage(e);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto max-w-2xl space-y-4 p-4">
      <div class="flex items-center gap-3">
        <div class="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Vault class="h-6 w-6" /></div>
        <div>
          <h1 class="text-2xl font-bold">Abrir caja</h1>
          <p class="text-sm text-fg-muted">Cajero: <strong>{{ auth.userName }}</strong></p>
        </div>
      </div>

      <div v-if="pos.lastClosed" class="card p-4 text-sm">
        <p class="font-semibold">Última caja cerrada: {{ pos.lastClosed.registerName }} · {{ formatDateTime(pos.lastClosed.closedAt) }}</p>
        <p class="text-fg-muted">Diferencia en efectivo: {{ formatCOP((pos.lastClosed.closeServer ?? pos.lastClosed.closeLocal)?.cashDifference ?? 0) }}</p>
      </div>

      <p v-if="!isOnline" class="flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm font-medium text-warning">
        <WifiOff class="h-4 w-4 shrink-0" /> Sin conexión: puedes abrir la caja y vender; la apertura se envía al volver la señal.
      </p>

      <section class="card space-y-3 p-4">
        <div class="flex items-center justify-between">
          <h2 class="font-semibold">Caja</h2>
          <button class="btn-ghost min-h-9 px-2 text-sm" :disabled="!isOnline || loadingRegisters" @click="loadRegisters"><RefreshCw class="h-4 w-4" :class="loadingRegisters && 'animate-spin'" /> Actualizar</button>
        </div>
        <p v-if="!pos.registers.length" class="text-sm text-fg-muted">{{ isOnline ? (loadingRegisters ? 'Cargando cajas…' : 'No tienes cajas asignadas. Pide al administrador que cree una caja en tu sede.') : 'Conéctate una vez para descargar las cajas de tu sede.' }}</p>
        <div v-for="[loc, regs] in groups" :key="loc">
          <p class="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">{{ loc }}</p>
          <div class="grid gap-2 sm:grid-cols-2">
            <label v-for="r in regs" :key="r.id" class="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-3" :class="registerId === r.id ? 'border-primary bg-primary/10' : 'border-border'">
              <input v-model="registerId" type="radio" name="register" :value="r.id" :aria-label="`${r.name} · ${loc}`" class="h-5 w-5" />
              <div class="min-w-0">
                <p class="font-semibold">{{ r.name }}</p>
                <p v-if="r.openSession" class="text-xs text-warning">
                  {{ r.openSession.mine ? 'Tienes un turno abierto aquí' : 'Turno abierto' }}{{ r.openSession.cashierName && !r.openSession.mine ? ` por ${r.openSession.cashierName}` : '' }}{{ r.openSession.deviceId && r.openSession.deviceId !== pos.deviceId ? ' en otro equipo' : '' }}
                </p>
                <p v-else-if="r.busy" class="text-xs text-warning">En uso por otro cajero</p>
              </div>
            </label>
          </div>
        </div>
      </section>

      <section class="card space-y-3 p-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold">Base inicial</h2>
          <label class="flex items-center gap-2 text-sm"><input v-model="byDenomination" type="checkbox" class="h-5 w-5" /> Contar por denominaciones</label>
        </div>
        <DenominationCounter v-if="byDenomination" v-model="count" />
        <MoneyInput v-else id="open-float" v-model="amount" large label="Base inicial en efectivo" />
      </section>

      <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ error }}</p>
      <button class="btn-primary w-full text-lg" :disabled="!selected || loading" data-testid="open-register" @click="open">
        <Loader2 v-if="loading" class="h-5 w-5 animate-spin" /> Abrir caja con {{ formatCOP(float) }}
      </button>
    </div>
  </div>
</template>
