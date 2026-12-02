<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { Check, Plus, SlidersHorizontal, X } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import AdjustDialog from './AdjustDialog.vue';
import { ADJUSTMENT_STATUS_LABELS, inventoryApi, type Adjustment, type AdjustmentStatus } from './api';
import { useVariantNames } from './useVariantNames';

const auth = useAuthStore();
const locations = useLocationsStore();
const names = useVariantNames();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const isAdmin = computed(() => auth.hasRole('OWNER', 'ADMIN'));
const tab = ref<'PENDING' | 'ALL'>('PENDING');
const items = ref<Adjustment[]>([]);
const pendingCount = ref(0);
const loading = ref(true);
const route = useRoute();
/** `?tipo=inicial` (sugerido desde la importación y las entradas) abre el ajuste en «Inventario inicial». */
const startInitial = route.query.tipo === 'inicial';
const dialog = ref(startInitial && canEdit.value);
const dialogMode = ref<'INITIAL' | undefined>(startInitial ? 'INITIAL' : undefined);
watch(dialog, (o) => {
  if (!o) dialogMode.value = undefined;
});

async function load() {
  loading.value = true;
  try {
    const [all, pending] = await Promise.all([inventoryApi.adjustments(tab.value === 'ALL' ? undefined : 'PENDING'), tab.value === 'ALL' ? inventoryApi.adjustments('PENDING') : null]);
    items.value = all;
    pendingCount.value = (pending ?? all).length;
    await names.resolve(all.map((a) => a.variantId));
  } catch (e) {
    notifyError(e, 'No pudimos cargar los ajustes');
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(tab, load);

async function decide(a: Adjustment, approve: boolean) {
  if (!approve && !(await confirm({ title: '¿Rechazar este ajuste?', description: 'No se aplicará ningún cambio al inventario.', confirmLabel: 'Rechazar', danger: true }))) return;
  try {
    await (approve ? inventoryApi.approve(a.id) : inventoryApi.reject(a.id));
    toast.success(approve ? 'Ajuste aprobado y aplicado' : 'Ajuste rechazado');
    await load();
  } catch (e) {
    notifyError(e);
  }
}

const statusVariant = (s: AdjustmentStatus) => (s === 'APPROVED' ? 'success' : s === 'REJECTED' ? 'danger' : 'warning');
</script>

<template>
  <div>
    <PageHeader title="Ajustes de inventario" description="Correcciones y mermas. Los ajustes grandes del personal de bodega esperan aprobación.">
      <template v-if="canEdit" #actions><Button @click="dialog = true"><Plus class="h-4 w-4" /> Nuevo ajuste</Button></template>
    </PageHeader>
    <Tabs
      v-model="tab"
      :tabs="[
        { value: 'PENDING', label: 'Por aprobar', count: pendingCount },
        { value: 'ALL', label: 'Historial' },
      ]"
      class="mb-4"
    />
    <Card :padded="false">
      <div v-if="loading" class="space-y-2 p-4"><Skeleton v-for="i in 4" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!items.length" :icon="SlidersHorizontal" :title="tab === 'PENDING' ? 'Nada por aprobar' : 'Sin ajustes'" :description="tab === 'PENDING' ? 'Cuando alguien solicite un ajuste grande aparecerá aquí.' : 'Aún no se han registrado ajustes.'" />
      <ul v-else class="divide-y divide-border">
        <li v-for="a in items" :key="a.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
          <span :class="['w-16 text-right text-base font-semibold tabular-nums', a.quantity > 0 ? 'text-success' : 'text-danger']">{{ a.quantity > 0 ? '+' : '' }}{{ a.quantity }}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-fg">{{ names.name(a.variantId) }}</p>
            <p class="truncate text-xs text-fg-muted">{{ a.type === 'WASTE' ? 'Merma' : a.type === 'INITIAL' ? 'Inventario inicial' : 'Ajuste' }} · {{ locations.name(a.locationId) }} · {{ formatDateTime(a.createdAt) }} · “{{ a.reason }}”</p>
          </div>
          <Badge :variant="statusVariant(a.status)">{{ ADJUSTMENT_STATUS_LABELS[a.status] }}</Badge>
          <template v-if="a.status === 'PENDING' && isAdmin">
            <Button size="sm" @click="decide(a, true)"><Check class="h-4 w-4" /> Aprobar</Button>
            <Button size="sm" variant="outline" @click="decide(a, false)"><X class="h-4 w-4" /> Rechazar</Button>
          </template>
        </li>
      </ul>
    </Card>
    <AdjustDialog v-model:open="dialog" :initial-mode="dialogMode" @done="load" />
  </div>
</template>
