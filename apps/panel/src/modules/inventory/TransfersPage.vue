<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ArrowLeftRight, ArrowRight, Check, Plus, Trash2, X } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { inventoryApi, TRANSFER_STATUS_LABELS, type Transfer, type TransferStatus } from './api';
import { useVariantNames } from './useVariantNames';

const auth = useAuthStore();
const locations = useLocationsStore();
const names = useVariantNames();
const allowed = computed(() => auth.can('transfers'));
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const tab = ref<TransferStatus | ''>('IN_TRANSIT');
const items = ref<Transfer[]>([]);
const loading = ref(true);
const expanded = ref<string | null>(null);

async function load() {
  if (!allowed.value) return;
  loading.value = true;
  try {
    items.value = await inventoryApi.transfers(tab.value || undefined);
    await names.resolve(items.value.flatMap((t) => t.items.map((i) => i.variantId)));
  } catch (e) {
    notifyError(e, 'No pudimos cargar los traslados');
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(tab, load);

// Nuevo traslado
const sheet = ref(false);
const form = ref<{ from: string; to: string; notes: string; items: { variantId: string; label: string; quantity: number | null }[] }>({ from: '', to: '', notes: '', items: [] });
const saving = ref(false);

function openNew() {
  if (locations.list.length < 2) return toast.info('Necesitas al menos dos sedes para trasladar mercancía');
  form.value = { from: locations.list[0]!.id, to: locations.list[1]!.id, notes: '', items: [] };
  sheet.value = true;
}
function add(v: PickedVariant) {
  if (form.value.items.some((i) => i.variantId === v.variantId)) return;
  form.value.items.push({ variantId: v.variantId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}`, quantity: 1 });
}
async function save() {
  const f = form.value;
  if (f.from === f.to) return toast.error('Origen y destino deben ser distintos');
  if (!f.items.length || f.items.some((i) => !(Number(i.quantity) >= 1))) return toast.error('Agrega productos con cantidad de 1 o más');
  saving.value = true;
  try {
    await inventoryApi.createTransfer({ fromLocationId: f.from, toLocationId: f.to, notes: f.notes.trim() || undefined, items: f.items.map((i) => ({ variantId: i.variantId, quantity: Number(i.quantity) })) });
    toast.success('Traslado creado', 'La mercancía salió del origen y queda en tránsito hasta que la reciban.');
    sheet.value = false;
    tab.value = 'IN_TRANSIT';
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo crear el traslado');
  } finally {
    saving.value = false;
  }
}

async function receive(t: Transfer) {
  if (!(await confirm({ title: '¿Confirmar recepción?', description: `Sumaremos la mercancía a ${locations.name(t.toLocationId)}.`, confirmLabel: 'Recibir' }))) return;
  try {
    await inventoryApi.receive(t.id);
    toast.success('Traslado recibido');
    await load();
  } catch (e) {
    notifyError(e);
  }
}
async function cancel(t: Transfer) {
  if (!(await confirm({ title: '¿Cancelar el traslado?', description: `La mercancía regresa a ${locations.name(t.fromLocationId)}.`, confirmLabel: 'Cancelar traslado', cancelLabel: 'Volver', danger: true }))) return;
  try {
    await inventoryApi.cancelTransfer(t.id);
    toast.success('Traslado cancelado');
    await load();
  } catch (e) {
    notifyError(e);
  }
}

const statusVariant = (s: TransferStatus) => (s === 'RECEIVED' ? 'success' : s === 'CANCELLED' ? 'default' : 'warning');
</script>

<template>
  <div>
    <PageHeader title="Traslados entre sedes" description="Mueve mercancía de una sede o bodega a otra con trazabilidad completa.">
      <template v-if="allowed && canEdit" #actions><Button @click="openNew"><Plus class="h-4 w-4" /> Nuevo traslado</Button></template>
    </PageHeader>
    <PlanLock v-if="!allowed" feature="transfers" description="Lleva mercancía entre tus sedes con registro de salida, tránsito y recepción. Disponible desde el plan Pro." />
    <template v-else>
      <Tabs
        v-model="tab"
        :tabs="[
          { value: 'IN_TRANSIT', label: 'En tránsito' },
          { value: 'RECEIVED', label: 'Recibidos' },
          { value: 'CANCELLED', label: 'Cancelados' },
          { value: '', label: 'Todos' },
        ]"
        class="mb-4"
      />
      <Card :padded="false">
        <div v-if="loading" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-12" /></div>
        <EmptyState v-else-if="!items.length" :icon="ArrowLeftRight" title="Sin traslados" description="Crea un traslado para mover mercancía entre sedes.">
          <Button v-if="canEdit" @click="openNew"><Plus class="h-4 w-4" /> Nuevo traslado</Button>
        </EmptyState>
        <ul v-else class="divide-y divide-border">
          <li v-for="t in items" :key="t.id" class="px-4 py-3">
            <div class="flex flex-wrap items-center gap-3">
              <button type="button" class="min-w-0 flex-1 text-left" :aria-expanded="expanded === t.id" @click="expanded = expanded === t.id ? null : t.id">
                <p class="flex items-center gap-2 text-sm font-medium text-fg">{{ locations.name(t.fromLocationId) }} <ArrowRight class="h-3.5 w-3.5 text-fg-muted" aria-label="hacia" /> {{ locations.name(t.toLocationId) }}</p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(t.createdAt) }} · {{ t.items.length }} producto(s) · {{ t.items.reduce((s, i) => s + i.quantity, 0) }} unidades</p>
              </button>
              <Badge :variant="statusVariant(t.status)">{{ TRANSFER_STATUS_LABELS[t.status] }}</Badge>
              <template v-if="t.status === 'IN_TRANSIT' && canEdit">
                <Button size="sm" @click="receive(t)"><Check class="h-4 w-4" /> Recibir</Button>
                <Button size="sm" variant="ghost" @click="cancel(t)"><X class="h-4 w-4" /> Cancelar</Button>
              </template>
            </div>
            <ul v-if="expanded === t.id" class="mt-2 space-y-1 rounded-lg bg-muted/40 p-3 text-sm">
              <li v-for="i in t.items" :key="i.id" class="flex justify-between"><span>{{ names.name(i.variantId) }}</span><span class="tabular-nums">{{ i.quantity }}</span></li>
              <li v-if="t.notes" class="pt-1 text-xs text-fg-muted">Notas: {{ t.notes }}</li>
            </ul>
          </li>
        </ul>
      </Card>
    </template>

    <Sheet v-model:open="sheet" title="Nuevo traslado">
      <div class="space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <FormField label="Desde" for="tr-from"><Select id="tr-from" v-model="form.from" :options="locations.options" /></FormField>
          <FormField label="Hacia" for="tr-to"><Select id="tr-to" v-model="form.to" :options="locations.options" /></FormField>
        </div>
        <FormField label="Productos"><VariantPicker @pick="add" /></FormField>
        <ul class="space-y-2">
          <li v-for="(i, idx) in form.items" :key="i.variantId" class="flex items-center gap-2 rounded-lg border border-border p-2">
            <span class="min-w-0 flex-1 truncate text-sm">{{ i.label }}</span>
            <Input v-model="i.quantity" type="number" min="1" :aria-label="`Cantidad de ${i.label}`" class="w-24" />
            <Button variant="ghost" size="icon-sm" :aria-label="`Quitar ${i.label}`" @click="form.items.splice(idx, 1)"><Trash2 class="h-4 w-4" /></Button>
          </li>
        </ul>
        <FormField label="Notas" for="tr-notes" optional><Textarea id="tr-notes" v-model="form.notes" :rows="2" maxlength="300" /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="sheet = false">Cancelar</Button>
        <Button :loading="saving" @click="save">Crear traslado</Button>
      </template>
    </Sheet>
  </div>
</template>
