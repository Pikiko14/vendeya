<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { Calculator, ChevronRight } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { bogotaIso, daysAgoIso } from '@/modules/reports/api';
import { diffText, diffTone, hhmm, posApi, type PosReport, type PosSession } from '../api';
import SessionDetail from '../components/SessionDetail.vue';
import { usePosStore } from '../store';

const store = usePosStore();
void store.ensure();

const filters = reactive({ from: daysAgoIso(6), to: bogotaIso(), registerId: '', cashierId: '' });
const report = shallowRef<PosReport | null>(null);
const failed = ref(false);

async function load() {
  if (filters.from > filters.to) return toast.error('La fecha inicial debe ser anterior a la final');
  report.value = null;
  failed.value = false;
  try {
    report.value = await posApi.report({ ...filters });
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar los turnos');
  }
}
watch(filters, load);
onMounted(load);

const sessions = computed(() => [...(report.value?.sessions ?? [])].sort((a, b) => b.openedAt.localeCompare(a.openedAt)));
const registerOptions = computed(() => [{ value: '', label: 'Todas las cajas' }, ...store.registers.map((r) => ({ value: r.id, label: r.locationName ? `${r.name} · ${r.locationName}` : r.name }))]);
/** Los cajeros salen del reporte (no hace falta permiso de Equipo). */
const cashiers = ref<{ value: string; label: string }[]>([]);
watch(report, (r) => {
  for (const c of r?.byCashier ?? []) {
    const id = c.cashierId ?? c.id;
    const name = c.cashierName ?? c.name;
    if (id && name && !cashiers.value.some((x) => x.value === id)) cashiers.value = [...cashiers.value, { value: id, label: name }];
  }
});
const cashierOptions = computed(() => [{ value: '', label: 'Todos los cajeros' }, ...cashiers.value]);

const selected = ref<PosSession | null>(null);
const detailOpen = computed({ get: () => !!selected.value, set: (v: boolean) => !v && (selected.value = null) });
</script>

<template>
  <div>
    <PageHeader title="Turnos y arqueos" description="Cada apertura y cierre de caja con lo esperado, lo contado y la diferencia. Toca un turno para ver el detalle." />
    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Input v-model="filters.from" type="date" aria-label="Desde" title="Desde" class="min-w-0" />
        <Input v-model="filters.to" type="date" aria-label="Hasta" title="Hasta" class="min-w-0" />
        <Select v-model="filters.registerId" :options="registerOptions" aria-label="Caja" />
        <Select v-model="filters.cashierId" :options="cashierOptions" aria-label="Cajero" />
      </div>
      <Alert v-if="failed" variant="danger" title="No pudimos cargar los turnos" class="m-4"><Button variant="link" size="sm" @click="load">Reintentar</Button></Alert>
      <div v-else-if="!report" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!sessions.length" :icon="Calculator" title="Sin turnos en el periodo" description="Los turnos aparecen cuando un cajero abre caja en el punto de venta." />
      <template v-else>
        <Table caption="Turnos de caja" class="hidden lg:block">
          <thead>
            <tr>
              <th>Caja</th>
              <th>Cajero</th>
              <th>Apertura</th>
              <th>Cierre</th>
              <th class="text-right">Ventas</th>
              <th class="text-right">Total</th>
              <th class="text-right">Diferencia</th>
              <th><span class="sr-only">Ver</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in sessions" :key="s.id" class="cursor-pointer hover:bg-muted/40" @click="selected = s">
              <td class="font-medium">{{ s.registerName }}</td>
              <td>{{ s.cashierName }}</td>
              <td class="whitespace-nowrap text-fg-muted">{{ formatDateTime(s.openedAt) }}</td>
              <td class="whitespace-nowrap text-fg-muted">
                <Badge v-if="s.status !== 'CLOSED'" variant="success" dot>Abierto</Badge>
                <template v-else>{{ s.closedAt ? hhmm(s.closedAt) : '' }}</template>
              </td>
              <td class="text-right tabular-nums">{{ s.salesCount }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(s.total) }}</td>
              <td :class="cn('text-right tabular-nums font-medium', s.status === 'CLOSED' && diffTone(s.cashDifference))">{{ s.status === 'CLOSED' ? diffText(s.cashDifference) : '—' }}</td>
              <td class="text-right">
                <Button variant="ghost" size="icon-sm" :aria-label="`Ver turno de ${s.cashierName} en ${s.registerName}`" @click.stop="selected = s"><ChevronRight class="h-4 w-4" /></Button>
              </td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border lg:hidden">
          <li v-for="s in sessions" :key="s.id">
            <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40" @click="selected = s">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ s.registerName }} · {{ s.cashierName }}</p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(s.openedAt) }} · {{ s.salesCount }} ventas · {{ formatCOP(s.total) }}</p>
              </div>
              <span v-if="s.status === 'CLOSED'" :class="cn('text-xs font-medium tabular-nums', diffTone(s.cashDifference))">{{ diffText(s.cashDifference) }}</span>
              <Badge v-else variant="success" dot>Abierto</Badge>
            </button>
          </li>
        </ul>
      </template>
    </Card>

    <Sheet v-model:open="detailOpen" :title="selected ? `Turno de ${selected.cashierName}` : ''" :description="selected ? `${selected.registerName} · ${formatDateTime(selected.openedAt)}` : undefined" size="lg">
      <SessionDetail v-if="selected" :session="selected" />
    </Sheet>
  </div>
</template>
