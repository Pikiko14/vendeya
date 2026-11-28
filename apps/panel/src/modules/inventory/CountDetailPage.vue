<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { Lock, Save, Search } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { inventoryApi, variantLabel, type StockCount } from './api';

const route = useRoute();
const auth = useAuthStore();
const locations = useLocationsStore();
const count = ref<StockCount | null>(null);
const counted = ref<Record<string, number | null>>({});
const filter = ref('');
const saving = ref(false);
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE') && count.value?.status === 'OPEN');

function apply(c: StockCount) {
  count.value = c;
  counted.value = Object.fromEntries((c.items ?? []).map((i) => [i.variantId, i.counted]));
}

onMounted(async () => {
  try {
    apply(await inventoryApi.count(route.params.id as string));
  } catch (e) {
    notifyError(e, 'No pudimos cargar el conteo');
  }
});

const rows = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return (count.value?.items ?? []).filter((i) => !q || variantLabel(i.variant).toLowerCase().includes(q) || i.variant?.sku.toLowerCase().includes(q) || i.variant?.barcode === q);
});
const diff = (variantId: string, expected: number) => {
  const c = counted.value[variantId];
  return c === null || c === undefined || (c as unknown) === '' ? null : Number(c) - expected;
};
const progress = computed(() => {
  const items = count.value?.items ?? [];
  return { done: items.filter((i) => counted.value[i.variantId] !== null && counted.value[i.variantId] !== undefined).length, total: items.length };
});
const totalDiff = computed(() => (count.value?.items ?? []).reduce((s, i) => s + Math.abs(diff(i.variantId, i.expected) ?? 0), 0));

async function save(silent = false) {
  if (!count.value) return;
  const items = Object.entries(counted.value)
    .filter(([, v]) => v !== null && v !== undefined && (v as unknown) !== '' && Number(v) >= 0)
    .map(([variantId, v]) => ({ variantId, counted: Number(v) }));
  saving.value = true;
  try {
    apply(await inventoryApi.setCountItems(count.value.id, items));
    if (!silent) toast.success('Avance guardado');
  } catch (e) {
    notifyError(e, 'No se pudo guardar el conteo');
    throw e;
  } finally {
    saving.value = false;
  }
}

async function close() {
  const pending = progress.value.total - progress.value.done;
  const ok = await confirm({
    title: '¿Cerrar el conteo?',
    description: `${pending ? `${pending} producto(s) sin contar se ignorarán. ` : ''}Generaremos ajustes por las diferencias (los que superen el umbral requerirán aprobación).`,
    confirmLabel: 'Cerrar y ajustar',
  });
  if (!ok || !count.value) return;
  try {
    await save(true);
    apply(await inventoryApi.closeCount(count.value.id));
    toast.success('Conteo cerrado', 'Los ajustes de diferencia quedaron registrados.');
  } catch (e) {
    notifyError(e, 'No se pudo cerrar el conteo');
  }
}
</script>

<template>
  <div>
    <PageHeader :title="count ? `Conteo · ${locations.name(count.locationId)}` : 'Conteo'" :back="{ name: 'inventory-counts' }" back-label="Conteos">
      <template v-if="count" #actions>
        <Badge :variant="count.status === 'OPEN' ? 'warning' : 'success'">{{ count.status === 'OPEN' ? 'Abierto' : `Cerrado ${formatDateTime(count.closedAt)}` }}</Badge>
        <template v-if="canEdit">
          <Button variant="outline" :loading="saving" @click="save()"><Save class="h-4 w-4" /> Guardar avance</Button>
          <Button @click="close"><Lock class="h-4 w-4" /> Cerrar conteo</Button>
        </template>
      </template>
    </PageHeader>
    <Card v-if="!count"><Skeleton :lines="6" /></Card>
    <template v-else>
      <div class="mb-4 grid gap-3 sm:grid-cols-3">
        <Card><p class="text-xs text-fg-muted">Contados</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ progress.done }} / {{ progress.total }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Diferencia total (unidades)</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ totalDiff.toLocaleString('es-CO') }}</p></Card>
        <Card><p class="text-xs text-fg-muted">Iniciado</p><p class="mt-1 text-sm font-medium">{{ formatDateTime(count.createdAt) }}</p></Card>
      </div>
      <Alert v-if="count.status === 'CLOSED'" variant="success" class="mb-4">Conteo cerrado. Revisa los ajustes generados en Inventario › Ajustes.</Alert>
      <Card :padded="false">
        <div class="border-b border-border p-4">
          <Input v-model="filter" type="search" placeholder="Filtrar por nombre, SKU o código" aria-label="Filtrar productos del conteo" class="sm:max-w-sm">
            <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
          </Input>
        </div>
        <Table caption="Productos del conteo">
          <thead>
            <tr>
              <th>Producto</th>
              <th class="text-right">Sistema</th>
              <th class="text-right">Contado</th>
              <th class="text-right">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in rows" :key="i.id">
              <td>
                <p class="font-medium">{{ variantLabel(i.variant) }}</p>
                <p class="text-xs text-fg-muted">{{ i.variant?.sku }}</p>
              </td>
              <td class="text-right tabular-nums text-fg-muted">{{ i.expected }}</td>
              <td class="text-right">
                <Input v-if="canEdit" v-model="counted[i.variantId]" type="number" min="0" :aria-label="`Cantidad contada de ${variantLabel(i.variant)}`" class="ml-auto w-24" />
                <span v-else class="tabular-nums">{{ i.counted ?? '—' }}</span>
              </td>
              <td class="text-right tabular-nums">
                <span v-if="diff(i.variantId, i.expected) === null" class="text-fg-muted">—</span>
                <Badge v-else :variant="diff(i.variantId, i.expected) === 0 ? 'success' : 'danger'">{{ (diff(i.variantId, i.expected) ?? 0) > 0 ? '+' : '' }}{{ diff(i.variantId, i.expected) }}</Badge>
              </td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </template>
  </div>
</template>
