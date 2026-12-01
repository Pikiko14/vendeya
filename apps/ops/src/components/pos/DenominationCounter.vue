<script setup lang="ts">
import { COP_BILLS, COP_COINS, countCash, formatCOP, type DenominationCount } from '@vendeya/shared';
import { Minus, Plus } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';

/** Conteo de efectivo por denominación (billetes y monedas) con total en vivo (`countCash`). */
const model = defineModel<DenominationCount>({ required: true });

// Copia local: varios toques seguidos (antes de que el padre re-renderice) no pierden conteos.
const local = ref<DenominationCount>({ bills: { ...model.value.bills }, coins: { ...model.value.coins } });
watch(model, (m) => {
  if (m !== emitted) local.value = { bills: { ...m.bills }, coins: { ...m.coins } };
});
let emitted: DenominationCount | null = null;
const total = computed(() => countCash(local.value));
const groups = [
  { kind: 'bills' as const, title: 'Billetes', values: COP_BILLS },
  { kind: 'coins' as const, title: 'Monedas', values: COP_COINS },
];

function get(kind: 'bills' | 'coins', d: number) {
  return local.value[kind][String(d)] ?? 0;
}
function set(kind: 'bills' | 'coins', d: number, n: number) {
  const v = Math.max(0, Math.min(kind === 'bills' ? 100_000 : 1_000_000, Math.round(Number.isFinite(n) ? n : 0)));
  const next = { ...local.value[kind] };
  if (v) next[String(d)] = v;
  else delete next[String(d)];
  local.value = { ...local.value, [kind]: next };
  emitted = { bills: { ...local.value.bills }, coins: { ...local.value.coins } };
  model.value = emitted;
}
</script>

<template>
  <div class="space-y-4">
    <div v-for="g in groups" :key="g.kind">
      <p class="mb-2 text-sm font-semibold text-fg-muted">{{ g.title }}</p>
      <div class="grid gap-2 sm:grid-cols-2">
        <div v-for="d in g.values" :key="d" class="flex items-center gap-2 rounded-xl border border-border p-2">
          <span class="w-20 shrink-0 font-semibold tabular-nums">{{ formatCOP(d) }}</span>
          <div class="inline-flex items-center rounded-lg border border-border" role="group" :aria-label="`${g.title} de ${formatCOP(d)}`">
            <button type="button" class="flex h-10 w-10 items-center justify-center disabled:opacity-40" :disabled="!get(g.kind, d)" :aria-label="`Restar ${formatCOP(d)}`" @click="set(g.kind, d, get(g.kind, d) - 1)"><Minus class="h-4 w-4" /></button>
            <input
              :value="get(g.kind, d)"
              type="number"
              inputmode="numeric"
              min="0"
              class="h-10 w-14 border-x border-border bg-transparent text-center font-bold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              :aria-label="`Cantidad de ${g.kind === 'bills' ? 'billetes' : 'monedas'} de ${formatCOP(d)}`"
              :data-denomination="`${g.kind}-${d}`"
              @focus="($event.target as HTMLInputElement).select()"
              @change="set(g.kind, d, Number(($event.target as HTMLInputElement).value))"
            />
            <button type="button" class="flex h-10 w-10 items-center justify-center" :aria-label="`Sumar ${formatCOP(d)}`" @click="set(g.kind, d, get(g.kind, d) + 1)"><Plus class="h-4 w-4" /></button>
          </div>
          <span class="ml-auto text-right text-sm tabular-nums text-fg-muted">{{ formatCOP(d * get(g.kind, d)) }}</span>
        </div>
      </div>
    </div>
    <div class="flex items-center justify-between rounded-xl bg-primary/10 p-3 text-primary">
      <span class="font-semibold">Total contado</span>
      <span class="text-xl font-bold tabular-nums" data-testid="denomination-total">{{ formatCOP(total) }}</span>
    </div>
  </div>
</template>
