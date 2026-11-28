<script setup lang="ts">
import { formatDate } from '@vendeya/shared';
import { CalendarClock, CheckCircle2 } from 'lucide-vue-next';
import { onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { useLocationsStore } from '@/stores/locations';
import { inventoryApi, variantLabel, type Lot, type StockAlert } from './api';
import { rememberVariant, useVariantNames } from './useVariantNames';

const locations = useLocationsStore();
const names = useVariantNames();
const alerts = ref<StockAlert[] | null>(null);
const lots = ref<Lot[] | null>(null);
const days = ref(30);

onMounted(async () => {
  try {
    alerts.value = await inventoryApi.alerts();
    alerts.value.forEach((a) => rememberVariant(a.variant));
  } catch (e) {
    notifyError(e, 'No pudimos cargar las alertas');
    alerts.value = [];
  }
});

watch(
  days,
  async (d) => {
    try {
      lots.value = await inventoryApi.expiring(d);
      await names.resolve(lots.value.map((l) => l.variantId));
    } catch (e) {
      notifyError(e);
      lots.value = [];
    }
  },
  { immediate: true },
);

const daysLeft = (iso: string | null) => (iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000) : null);
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Alertas de inventario" description="Productos agotados o bajo el mínimo, con una sugerencia de reposición según las ventas de los últimos 30 días." />
    <Card title="Stock bajo y agotados" :padded="false">
      <div v-if="!alerts" class="space-y-2 p-4"><Skeleton v-for="i in 4" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!alerts.length" :icon="CheckCircle2" title="Todo en orden" description="Ningún producto está por debajo de su mínimo." />
      <Table v-else caption="Alertas de stock" class="mt-4">
        <thead>
          <tr>
            <th>Producto</th>
            <th class="hidden sm:table-cell">Sede</th>
            <th class="text-right">Disponible</th>
            <th class="hidden text-right md:table-cell">Mínimo</th>
            <th class="hidden text-right md:table-cell">Vendidas 30 días</th>
            <th class="text-right">Pedir</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in alerts" :key="a.variantId + a.locationId">
            <td>
              <p class="font-medium">{{ variantLabel(a.variant) }}</p>
              <p class="text-xs text-fg-muted">{{ a.variant?.sku }}</p>
            </td>
            <td class="hidden text-fg-muted sm:table-cell">{{ locations.name(a.locationId) }}</td>
            <td class="text-right"><Badge :variant="a.status === 'OUT' ? 'danger' : 'warning'">{{ a.status === 'OUT' ? 'Agotado' : a.available }}</Badge></td>
            <td class="hidden text-right tabular-nums text-fg-muted md:table-cell">{{ a.minStock }}</td>
            <td class="hidden text-right tabular-nums text-fg-muted md:table-cell">{{ a.soldLast30 }}</td>
            <td class="text-right font-semibold tabular-nums text-primary">{{ a.suggestedReorder }}</td>
          </tr>
        </tbody>
      </Table>
      <template v-if="alerts?.length" #footer>
        <Button variant="outline" :to="{ name: 'inventory-entries' }">Registrar compra</Button>
      </template>
    </Card>

    <Card title="Lotes por vencer" :padded="false">
      <template #actions>
        <Select
          v-model="days"
          :options="[
            { value: 15, label: 'Próximos 15 días' },
            { value: 30, label: 'Próximos 30 días' },
            { value: 60, label: 'Próximos 60 días' },
            { value: 90, label: 'Próximos 90 días' },
          ]"
          aria-label="Ventana de vencimiento"
          class="w-44"
        />
      </template>
      <div v-if="!lots" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!lots.length" :icon="CalendarClock" title="Sin lotes por vencer" description="Registra lote y vencimiento en las entradas para verlos aquí." />
      <ul v-else class="mt-4 divide-y divide-border border-t border-border">
        <li v-for="l in lots" :key="l.id" class="flex items-center gap-3 px-5 py-3">
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-fg">{{ names.name(l.variantId) }}</p>
            <p class="text-xs text-fg-muted">Lote {{ l.lot }} · {{ locations.name(l.locationId) }} · {{ l.quantity }} unidades</p>
          </div>
          <Badge :variant="(daysLeft(l.expiresAt) ?? 99) <= 0 ? 'danger' : (daysLeft(l.expiresAt) ?? 99) <= 7 ? 'warning' : 'default'">
            {{ (daysLeft(l.expiresAt) ?? 0) <= 0 ? 'Vencido' : `Vence ${formatDate(l.expiresAt)}` }}
          </Badge>
        </li>
      </ul>
    </Card>
  </div>
</template>
