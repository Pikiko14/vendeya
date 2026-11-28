<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ChevronRight, ClipboardCheck, Plus } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { inventoryApi, type StockCount } from './api';

const auth = useAuthStore();
const locations = useLocationsStore();
const router = useRouter();
const allowed = computed(() => auth.can('stockCounts'));
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const counts = ref<StockCount[]>([]);
const loading = ref(true);
const dialog = ref(false);
const form = ref({ locationId: '', notes: '' });
const saving = ref(false);

onMounted(async () => {
  if (!allowed.value) return;
  try {
    counts.value = await inventoryApi.counts();
  } catch (e) {
    notifyError(e, 'No pudimos cargar los conteos');
  } finally {
    loading.value = false;
  }
});

function openNew() {
  form.value = { locationId: locations.list[0]?.id ?? '', notes: '' };
  dialog.value = true;
}

async function create() {
  saving.value = true;
  try {
    const c = await inventoryApi.createCount({ locationId: form.value.locationId, notes: form.value.notes.trim() || undefined });
    await router.push({ name: 'inventory-count', params: { id: c.id } });
  } catch (e) {
    notifyError(e, 'No se pudo iniciar el conteo');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Conteos de inventario" description="Cuenta físicamente una sede, compara contra el sistema y genera los ajustes de diferencia al cerrar.">
      <template v-if="allowed && canEdit" #actions><Button @click="openNew"><Plus class="h-4 w-4" /> Nuevo conteo</Button></template>
    </PageHeader>
    <PlanLock v-if="!allowed" feature="stockCounts" description="Conteos cíclicos o totales con diferencias y ajustes automáticos. Disponible desde el plan Pro." />
    <Card v-else :padded="false">
      <div v-if="loading" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!counts.length" :icon="ClipboardCheck" title="Sin conteos" description="Haz tu primer conteo para asegurarte de que el sistema coincide con la bodega.">
        <Button v-if="canEdit" @click="openNew"><Plus class="h-4 w-4" /> Iniciar conteo</Button>
      </EmptyState>
      <ul v-else class="divide-y divide-border">
        <li v-for="c in counts" :key="c.id">
          <RouterLink :to="{ name: 'inventory-count', params: { id: c.id } }" class="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-fg">{{ locations.name(c.locationId) }}</p>
              <p class="text-xs text-fg-muted">{{ formatDateTime(c.createdAt) }} · {{ c._count?.items ?? 0 }} producto(s){{ c.notes ? ` · ${c.notes}` : '' }}</p>
            </div>
            <Badge :variant="c.status === 'OPEN' ? 'warning' : 'success'">{{ c.status === 'OPEN' ? 'Abierto' : 'Cerrado' }}</Badge>
            <ChevronRight class="h-4 w-4 text-fg-muted" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
    </Card>
    <Dialog v-model:open="dialog" title="Nuevo conteo" description="Incluye todos los productos con stock registrado en la sede." size="sm">
      <div class="space-y-4">
        <FormField label="Sede" for="ct-loc"><Select id="ct-loc" v-model="form.locationId" :options="locations.options" /></FormField>
        <FormField label="Notas" for="ct-notes" optional><Textarea id="ct-notes" v-model="form.notes" :rows="2" maxlength="300" placeholder="Ej.: conteo mensual" /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button :loading="saving" @click="create">Iniciar conteo</Button>
      </template>
    </Dialog>
  </div>
</template>
