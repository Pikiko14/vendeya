<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Boxes, Search, SlidersHorizontal } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import AdjustDialog from './AdjustDialog.vue';
import { inventoryApi, variantLabel, type StockRow } from './api';

const auth = useAuthStore();
const locations = useLocationsStore();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const list = usePaged(inventoryApi.stock, { locationId: '', lowOnly: '' }, { pageSize: 25, errorTitle: 'No pudimos cargar las existencias' });
const lowOnly = computed({ get: () => list.filters.lowOnly === 'true', set: (v: boolean) => (list.filters.lowOnly = v ? 'true' : '') });
const locationOptions = computed(() => [{ value: '', label: 'Todas las sedes' }, ...locations.options]);
const adjusting = ref<StockRow | null>(null);
const editingMin = ref<Record<string, number | null>>({});

async function saveMin(r: StockRow) {
  const v = editingMin.value[r.id];
  if (v === undefined || v === null || v === r.minStock) return;
  try {
    await inventoryApi.setMin(r.variantId, r.locationId, Number(v));
    toast.success('Stock mínimo actualizado');
    await list.load();
  } catch (e) {
    notifyError(e);
  }
}

const totalValue = computed(() => list.items.value.reduce((s, r) => s + r.value, 0));
</script>

<template>
  <div>
    <PageHeader title="Existencias" description="Stock por sede: disponible = en bodega − reservado por pedidos sin confirmar." />
    <Card :padded="false">
      <div class="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-center">
        <Input v-model="list.q.value" type="search" placeholder="Buscar producto, SKU o código" aria-label="Buscar en existencias" class="sm:max-w-xs">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.locationId" :options="locationOptions" aria-label="Sede" class="sm:w-48" />
        <Switch id="low-only" v-model="lowOnly" label="Solo bajo mínimo" class="sm:ml-2" />
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="Boxes" :title="lowOnly ? 'Nada bajo el mínimo' : 'Sin existencias'" :description="lowOnly ? 'Todo está por encima de su stock mínimo.' : 'Registra una entrada de mercancía para empezar.'">
        <Button v-if="canEdit && !lowOnly" :to="{ name: 'inventory-entries' }">Registrar entrada</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Existencias" :class="list.loading.value ? 'opacity-60' : ''">
          <thead>
            <tr>
              <th>Producto</th>
              <th class="hidden md:table-cell">Sede</th>
              <th class="text-right">En bodega</th>
              <th class="text-right">Reservado</th>
              <th class="text-right">Disponible</th>
              <th class="hidden text-right lg:table-cell">Mínimo</th>
              <th class="hidden text-right xl:table-cell">Valor</th>
              <th><span class="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in list.items.value" :key="r.id">
              <td>
                <p class="min-w-[10rem] font-medium">{{ variantLabel(r.variant) }}</p>
                <p class="text-xs text-fg-muted">{{ r.variant.sku }}<span class="md:hidden"> · {{ locations.name(r.locationId) }}</span></p>
              </td>
              <td class="hidden text-fg-muted md:table-cell">{{ locations.name(r.locationId) }}</td>
              <td class="text-right tabular-nums">{{ r.onHand.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums text-fg-muted">{{ r.reserved.toLocaleString('es-CO') }}</td>
              <td class="text-right tabular-nums">
                <Badge :variant="r.available <= 0 ? 'danger' : r.low ? 'warning' : 'success'">{{ r.available.toLocaleString('es-CO') }}</Badge>
              </td>
              <td class="hidden text-right lg:table-cell">
                <Input
                  v-if="canEdit"
                  :model-value="editingMin[r.id] ?? r.minStock"
                  type="number"
                  min="0"
                  :aria-label="`Stock mínimo de ${variantLabel(r.variant)}`"
                  class="ml-auto w-20"
                  @update:model-value="editingMin[r.id] = $event as number"
                  @blur="saveMin(r)"
                  @keydown.enter="saveMin(r)"
                />
                <span v-else class="tabular-nums">{{ r.minStock }}</span>
              </td>
              <td class="hidden text-right tabular-nums text-fg-muted xl:table-cell">{{ formatCOP(r.value) }}</td>
              <td class="text-right">
                <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Ajustar ${variantLabel(r.variant)}`" @click="adjusting = r"><SlidersHorizontal class="h-4 w-4" /></Button>
              </td>
            </tr>
          </tbody>
        </Table>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4">
          <p class="text-sm text-fg-muted">Valor de esta página: <span class="font-medium tabular-nums text-fg">{{ formatCOP(totalValue) }}</span></p>
          <Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" />
        </div>
      </template>
    </Card>
    <AdjustDialog
      :open="!!adjusting"
      :preset="adjusting ? { variantId: adjusting.variantId, locationId: adjusting.locationId, label: variantLabel(adjusting.variant), onHand: adjusting.onHand } : null"
      @update:open="!$event && (adjusting = null)"
      @done="list.load()"
    />
  </div>
</template>
