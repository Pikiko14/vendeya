<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-vue-next';
import { computed } from 'vue';
import Table from '@/components/ui/Table.vue';
import { cn } from '@/lib/utils';
import { trialBalanceTotals, type TrialBalance } from '../api';
import { levelOf } from '../labels';
import { useAccountingStore } from '../store';

/** Balance de prueba: cuentas con saldo inicial, movimientos y saldo final; al pie, si cuadra. */
const props = defineProps<{ data: TrialBalance }>();
const store = useAccountingStore();
const totals = computed(() => trialBalanceTotals(props.data));
const hasBalances = computed(() => props.data.rows.some((r) => r.openingBalance !== undefined || r.closingBalance !== undefined));
// Saldos: «Cr» indica saldo crédito (lo normal en pasivos, patrimonio e ingresos).
const depth = (code: string) => [1, 2, 4, 6, 8].indexOf(levelOf(code));
/** Saldo con signo (débito +, crédito −) → "$500.000" o "$500.000 Cr". */
const bal = (n: number | undefined) => (n ? `${formatCOP(Math.abs(n))}${n < 0 ? ' Cr' : ''}` : formatCOP(0));
</script>

<template>
  <div>
    <div
      :class="cn('mb-3 flex items-center gap-2 rounded-lg p-3 text-sm', totals.balanced ? 'bg-success/5 text-success' : 'bg-danger/5 text-danger')"
      role="status"
      data-testid="acc-tb-status"
    >
      <CheckCircle2 v-if="totals.balanced" class="h-4 w-4 shrink-0" aria-hidden="true" />
      <AlertTriangle v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
      <span v-if="totals.balanced">Cuadra: débitos y créditos suman {{ formatCOP(totals.debit) }}.</span>
      <span v-else>No cuadra: hay una diferencia de {{ formatCOP(Math.abs(totals.diff)) }}. Avísale a soporte o a tu contador.</span>
    </div>
    <Table caption="Balance de prueba">
      <thead>
        <tr>
          <th>Cuenta</th>
          <th v-if="hasBalances" class="hidden text-right md:table-cell">Saldo inicial</th>
          <th class="text-right">Débitos</th>
          <th class="text-right">Créditos</th>
          <th v-if="hasBalances" class="hidden text-right md:table-cell">Saldo final</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in data.rows" :key="r.accountId ?? r.code" :class="levelOf(r.code) < 8 && 'bg-muted/20 font-medium'">
          <td :style="{ paddingLeft: `${1 + Math.max(0, depth(r.code)) * 0.75}rem` }">
            <span v-if="store.accountantMode" class="mr-1.5 font-mono text-xs text-fg-muted">{{ r.code }}</span>{{ store.accountantMode ? r.name : store.label(r) }}
          </td>
          <td v-if="hasBalances" class="hidden text-right tabular-nums md:table-cell">{{ bal(r.openingBalance) }}</td>
          <td class="text-right tabular-nums">{{ formatCOP(r.debit) }}</td>
          <td class="text-right tabular-nums">{{ formatCOP(r.credit) }}</td>
          <td v-if="hasBalances" class="hidden text-right tabular-nums md:table-cell">{{ bal(r.closingBalance) }}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr class="font-semibold" data-testid="acc-tb-totals">
          <td class="px-4 py-3">Totales</td>
          <td v-if="hasBalances" class="hidden md:table-cell" />
          <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(totals.debit) }}</td>
          <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(totals.credit) }}</td>
          <td v-if="hasBalances" class="hidden md:table-cell" />
        </tr>
      </tfoot>
    </Table>
  </div>
</template>
