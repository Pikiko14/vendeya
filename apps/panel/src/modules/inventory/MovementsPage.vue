<script setup lang="ts">
import { formatCOP, formatDateTime, MOVEMENT_LABELS, MOVEMENT_TYPES, type MovementType } from '@vendeya/shared';
import { History, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Badge from '@/components/ui/Badge.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { useLocationsStore } from '@/stores/locations';
import { inventoryApi, variantLabel } from './api';

const locations = useLocationsStore();
const fromDate = ref('');
const toDate = ref('');
const picked = ref<{ id: string; label: string } | null>(null);
const list = usePaged(inventoryApi.movements, { variantId: '', locationId: '', type: '', from: '', to: '' }, { pageSize: 30, errorTitle: 'No pudimos cargar el kardex' });

const setDate = (key: 'from' | 'to', v: string) => {
  if (key === 'from') fromDate.value = v;
  else toDate.value = v;
  list.filters[key] = v ? (key === 'from' ? `${v}T00:00:00-05:00` : `${v}T23:59:59-05:00`) : '';
};

function pick(v: PickedVariant) {
  picked.value = { id: v.variantId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}` };
  list.filters.variantId = v.variantId;
}
function clearPick() {
  picked.value = null;
  list.filters.variantId = '';
}

const typeOptions = [{ value: '', label: 'Todos los movimientos' }, ...MOVEMENT_TYPES.map((t) => ({ value: t as string, label: MOVEMENT_LABELS[t] }))];
const locationOptions = computed(() => [{ value: '', label: 'Todas las sedes' }, ...locations.options]);
const label = (t: string) => MOVEMENT_LABELS[t as MovementType] ?? t;
</script>

<template>
  <div>
    <PageHeader title="Kardex" description="Historial inmutable de cada entrada, salida, ajuste y traslado, con el saldo resultante." />
    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="sm:col-span-2">
          <VariantPicker v-if="!picked" placeholder="Filtrar por producto…" @pick="pick" />
          <div v-else class="flex h-9 items-center justify-between rounded-lg border border-border px-3 text-sm">
            <span class="truncate font-medium">{{ picked.label }}</span>
            <button type="button" class="rounded p-1 text-fg-muted hover:text-fg" aria-label="Quitar filtro de producto" @click="clearPick"><X class="h-4 w-4" /></button>
          </div>
        </div>
        <Select v-model="list.filters.type" :options="typeOptions" aria-label="Tipo de movimiento" />
        <Select v-model="list.filters.locationId" :options="locationOptions" aria-label="Sede" />
        <Input :model-value="fromDate" type="date" aria-label="Desde" @update:model-value="setDate('from', String($event ?? ''))" />
        <Input :model-value="toDate" type="date" aria-label="Hasta" @update:model-value="setDate('to', String($event ?? ''))" />
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 8" :key="i" class="h-9" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="History" title="Sin movimientos" description="Ajusta los filtros o registra una entrada de mercancía." />
      <template v-else>
        <Table caption="Kardex" :class="list.loading.value ? 'opacity-60' : ''">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Producto</th>
              <th>Movimiento</th>
              <th class="text-right">Cantidad</th>
              <th class="text-right">Saldo</th>
              <th class="hidden text-right lg:table-cell">Costo unit.</th>
              <th class="hidden xl:table-cell">Detalle</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in list.items.value" :key="m.id">
              <td class="whitespace-nowrap tabular-nums text-fg-muted">{{ formatDateTime(m.createdAt) }}</td>
              <td>
                <p class="font-medium">{{ variantLabel(m.variant) }}</p>
                <p class="text-xs text-fg-muted">{{ locations.name(m.locationId) }}</p>
              </td>
              <td><Badge :variant="m.quantity > 0 ? 'success' : 'default'">{{ label(m.type) }}</Badge></td>
              <td :class="['text-right font-medium tabular-nums', m.quantity > 0 ? 'text-success' : 'text-danger']">{{ m.quantity > 0 ? '+' : '' }}{{ m.quantity.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">{{ m.balanceAfter.toLocaleString('es-CO') }}</td>
              <td class="hidden text-right tabular-nums text-fg-muted lg:table-cell">{{ m.unitCost !== null ? formatCOP(m.unitCost) : '—' }}</td>
              <td class="hidden max-w-[14rem] truncate text-xs text-fg-muted xl:table-cell" :title="m.note ?? ''">{{ m.note ?? (m.lot ? `Lote ${m.lot}` : m.referenceType ?? '') }}</td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
