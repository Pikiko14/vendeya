<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { AlertTriangle, FileDown } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { cashBreakdown, diffKind, diffText, diffTone, methodRows, posApi, type PosSession } from '../api';

/** Detalle de un turno: esperado vs. contado por medio de pago y diferencia del efectivo. */
const props = defineProps<{ session: PosSession }>();

const rows = computed(() => methodRows(props.session));
const cash = computed(() => cashBreakdown(props.session));
const closed = computed(() => props.session.status === 'CLOSED');
const hasCashDetail = computed(() => props.session.cashSales !== undefined);
const kind = computed(() => diffKind(cash.value.difference));
const signed = (n: number | null) => (n === null ? '—' : n > 0 ? `+${formatCOP(n)}` : n < 0 ? `-${formatCOP(-n)}` : formatCOP(0));

const opening = ref(false);
async function openZ() {
  opening.value = true;
  const win = window.open('', '_blank');
  try {
    const { url } = await posApi.zReport(props.session.id);
    if (win) win.location.href = url;
    else window.location.assign(url);
  } catch (e) {
    win?.close();
    notifyError(e, 'No pudimos generar el informe Z');
  } finally {
    opening.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <dl class="grid grid-cols-2 gap-3 text-sm">
      <div><dt class="text-xs text-fg-muted">Caja</dt><dd class="font-medium">{{ session.registerName }}<span v-if="session.locationName" class="font-normal text-fg-muted"> · {{ session.locationName }}</span></dd></div>
      <div><dt class="text-xs text-fg-muted">Cajero</dt><dd class="font-medium">{{ session.cashierName }}</dd></div>
      <div><dt class="text-xs text-fg-muted">Apertura</dt><dd>{{ formatDateTime(session.openedAt) }}</dd></div>
      <div><dt class="text-xs text-fg-muted">Cierre</dt><dd>{{ session.closedAt ? formatDateTime(session.closedAt) : 'Turno abierto' }}</dd></div>
      <div><dt class="text-xs text-fg-muted">Ventas</dt><dd class="tabular-nums">{{ session.salesCount }} · {{ formatCOP(session.total) }}</dd></div>
      <div><dt class="text-xs text-fg-muted">Base</dt><dd class="tabular-nums">{{ formatCOP(session.openingFloat) }}</dd></div>
    </dl>

    <Alert v-if="!closed" variant="info">El arqueo aparece cuando el cajero cierre el turno.</Alert>
    <template v-else>
      <div
        data-testid="cash-diff"
        :class="cn('rounded-xl border p-4', kind === 'shortage' ? 'border-danger/30 bg-danger/5' : kind === 'overage' ? 'border-warning/30 bg-warning/5' : 'border-success/25 bg-success/5')"
      >
        <p class="text-xs text-fg-muted">Diferencia en efectivo</p>
        <p :class="cn('text-2xl font-semibold tabular-nums', diffTone(cash.difference))">{{ cash.difference === null ? '—' : diffText(cash.difference) }}</p>
        <p class="mt-1 text-xs text-fg-muted">
          Esperado {{ cash.expected === null ? '—' : formatCOP(cash.expected) }} · Contado {{ cash.counted === null ? '—' : formatCOP(cash.counted) }}
        </p>
      </div>

      <div v-if="hasCashDetail" class="rounded-xl border border-border p-4 text-sm">
        <p class="mb-2 font-medium">Efectivo esperado</p>
        <dl class="space-y-1 tabular-nums">
          <div class="flex justify-between"><dt class="text-fg-muted">Base de apertura</dt><dd>{{ formatCOP(session.openingFloat) }}</dd></div>
          <div class="flex justify-between"><dt class="text-fg-muted">+ Ventas en efectivo</dt><dd>{{ formatCOP(session.cashSales ?? 0) }}</dd></div>
          <div v-if="session.cashRefunds" class="flex justify-between"><dt class="text-fg-muted">− Devoluciones</dt><dd>{{ formatCOP(session.cashRefunds) }}</dd></div>
          <div v-if="session.ins" class="flex justify-between"><dt class="text-fg-muted">+ Ingresos</dt><dd>{{ formatCOP(session.ins) }}</dd></div>
          <div v-if="session.outs" class="flex justify-between"><dt class="text-fg-muted">− Egresos</dt><dd>{{ formatCOP(session.outs) }}</dd></div>
          <div v-if="session.withdrawals" class="flex justify-between"><dt class="text-fg-muted">− Retiros a caja fuerte</dt><dd>{{ formatCOP(session.withdrawals) }}</dd></div>
          <div class="flex justify-between border-t border-border pt-1 font-medium"><dt>= Esperado</dt><dd>{{ formatCOP(cash.expected ?? 0) }}</dd></div>
        </dl>
      </div>

      <Table v-if="rows.length" caption="Esperado contra contado por medio de pago">
        <thead>
          <tr><th>Medio</th><th class="text-right">Esperado</th><th class="text-right">Contado</th><th class="text-right">Diferencia</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.method">
            <td>{{ r.label }}</td>
            <td class="text-right tabular-nums">{{ formatCOP(r.expected) }}</td>
            <td class="text-right tabular-nums">{{ r.counted === null ? '—' : formatCOP(r.counted) }}</td>
            <td :class="cn('text-right tabular-nums font-medium', diffTone(r.difference))">{{ signed(r.difference) }}</td>
          </tr>
        </tbody>
      </Table>

      <Alert v-if="session.closedWithPending" variant="warning" :icon="AlertTriangle">Se cerró con ventas pendientes de sincronizar en el equipo; las cifras pueden cambiar cuando lleguen.</Alert>
      <p v-if="session.notes" class="rounded-lg bg-muted/50 p-3 text-sm"><span class="font-medium">Notas del cierre:</span> {{ session.notes }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" :loading="opening" @click="openZ"><FileDown class="h-4 w-4" /> Informe Z (PDF)</Button>
        <Badge v-if="session.voidedCount" variant="warning">{{ session.voidedCount }} venta(s) anulada(s)</Badge>
      </div>
    </template>
  </div>
</template>
