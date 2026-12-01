<script setup lang="ts">
import { Monitor, Pencil, Plus } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { locationsWithoutRegister, posApi, registerStatus, type CashRegister } from '../api';
import RegisterDialog from '../components/RegisterDialog.vue';
import { usePosStore } from '../store';

const store = usePosStore();
const locations = useLocationsStore();
void locations.ensure();
void store.ensure();

const groups = computed(() => {
  const ids = [...new Set([...locations.list.map((l) => l.id as string), ...store.registers.map((r) => r.locationId)])];
  return ids
    .map((id) => ({
      id,
      name: locations.list.find((l) => l.id === id)?.name ?? store.registers.find((r) => r.locationId === id)?.locationName ?? 'Sede',
      items: store.registers.filter((r) => r.locationId === id).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.items.length || store.canManage);
});
const missing = computed(() => (locations.loaded ? locationsWithoutRegister(locations.list, store.registers) : []));

const dialogOpen = ref(false);
const editing = ref<CashRegister | null>(null);
function openCreate() {
  editing.value = null;
  dialogOpen.value = true;
}
function openEdit(r: CashRegister) {
  editing.value = r;
  dialogOpen.value = true;
}

const toggling = ref<string | null>(null);
async function toggleActive(r: CashRegister, active: boolean) {
  if (!active && r.openSession) {
    toast.error('La caja tiene un turno abierto', 'Ciérralo desde el punto de venta antes de desactivarla.');
    return;
  }
  if (!active && !(await confirm({ title: `¿Desactivar ${r.name}?`, description: 'Los cajeros ya no podrán abrir turnos en esta caja. Su historial se conserva.', confirmLabel: 'Desactivar', danger: true }))) return;
  toggling.value = r.id;
  try {
    const saved = await posApi.updateRegister(r.id, { active });
    store.upsert({ ...r, ...saved });
    toast.success(active ? 'Caja activada' : 'Caja desactivada');
  } catch (e) {
    notifyError(e, 'No se pudo cambiar el estado de la caja');
  } finally {
    toggling.value = null;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Cajas" description="Las cajas registradoras de cada sede. Los cajeros eligen una al abrir turno en el punto de venta.">
      <template v-if="store.canManage" #actions><Button @click="openCreate"><Plus class="h-4 w-4" /> Nueva caja</Button></template>
    </PageHeader>

    <Alert v-if="store.canManage && missing.length && store.registers.length" variant="info" class="mb-4">
      {{ missing.length === 1 ? 'La sede' : 'Las sedes' }} {{ missing.map((l) => l.name).join(', ') }} aún no {{ missing.length === 1 ? 'tiene' : 'tienen' }} caja activa.
    </Alert>

    <div v-if="!store.loaded" class="space-y-3"><Skeleton v-for="i in 3" :key="i" class="h-20" /></div>
    <Alert v-else-if="store.registersError" variant="danger" title="No pudimos cargar las cajas">
      <Button variant="link" size="sm" @click="store.ensure(true)">Reintentar</Button>
    </Alert>
    <Card v-else-if="!store.registers.length">
      <EmptyState :icon="Monitor" title="Crea tu primera caja" description="Una caja por cada punto de cobro: “Caja 1”, “Caja rápida”… Cada una tiene su turno y su arqueo.">
        <Button v-if="store.canManage" @click="openCreate"><Plus class="h-4 w-4" /> Nueva caja</Button>
      </EmptyState>
    </Card>
    <div v-else class="space-y-5">
      <Card v-for="g in groups" :key="g.id" :title="g.name" :padded="false">
        <p v-if="!g.items.length" class="mt-4 border-t border-border px-5 py-4 text-sm text-fg-muted">
          Sin cajas. <Button variant="link" size="sm" @click="openCreate">Crear una</Button>
        </p>
        <ul v-else class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="r in g.items" :key="r.id" class="flex flex-wrap items-center gap-3 px-5 py-3">
            <Monitor class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p :class="['truncate text-sm font-medium', r.active ? 'text-fg' : 'text-fg-muted']">{{ r.name }}</p>
              <p class="truncate text-xs text-fg-muted">{{ registerStatus(r) }}</p>
            </div>
            <Badge :variant="!r.active ? 'default' : r.openSession || r.busy ? 'success' : 'outline'" dot>{{ !r.active ? 'Inactiva' : r.openSession || r.busy ? 'Abierta' : 'Cerrada' }}</Badge>
            <template v-if="store.canManage">
              <Button variant="ghost" size="icon-sm" :aria-label="`Renombrar ${r.name}`" @click="openEdit(r)"><Pencil class="h-4 w-4" /></Button>
              <Switch :id="`reg-active-${r.id}`" :model-value="r.active" :disabled="toggling === r.id" :label="`${r.name} activa`" hide-label @update:model-value="toggleActive(r, $event)" />
            </template>
          </li>
        </ul>
      </Card>
    </div>

    <RegisterDialog v-model:open="dialogOpen" :register="editing" :registers="store.registers" :locations="locations.options" @saved="store.upsert" />
  </div>
</template>
