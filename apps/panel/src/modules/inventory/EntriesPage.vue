<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { PackagePlus, Plus, Trash2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import PageHeader from '@/components/PageHeader.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { usePaged } from '@/composables/usePaged';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { inventoryApi, type Entry, type Supplier } from './api';
import { useVariantNames } from './useVariantNames';

const auth = useAuthStore();
const locations = useLocationsStore();
const names = useVariantNames();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const list = usePaged(inventoryApi.entries, {}, { errorTitle: 'No pudimos cargar las entradas' });
const suppliers = ref<Supplier[]>([]);
const supplierName = (id: string | null) => (id ? (suppliers.value.find((s) => s.id === id)?.name ?? 'Proveedor') : 'Sin proveedor');
void inventoryApi.suppliers().then((s) => (suppliers.value = s)).catch(() => undefined);

interface Line {
  variantId: string;
  label: string;
  sku: string;
  quantity: number | null;
  unitCost: number | null;
  lot: string;
  expiresAt: string;
}
const sheet = ref(false);
const form = ref<{ locationId: string; supplierId: string; reference: string; notes: string; items: Line[] }>({ locationId: '', supplierId: '', reference: '', notes: '', items: [] });
const saving = ref(false);
const total = computed(() => form.value.items.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0));
const supplierOptions = computed(() => [{ value: '', label: 'Sin proveedor' }, ...suppliers.value.map((s) => ({ value: s.id, label: s.name }))]);

function openNew() {
  form.value = { locationId: locations.list[0]?.id ?? '', supplierId: '', reference: '', notes: '', items: [] };
  sheet.value = true;
}

function add(v: PickedVariant) {
  const existing = form.value.items.find((l) => l.variantId === v.variantId);
  if (existing) existing.quantity = (Number(existing.quantity) || 0) + 1;
  else form.value.items.push({ variantId: v.variantId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}`, sku: v.sku, quantity: 1, unitCost: null, lot: '', expiresAt: '' });
}

async function save() {
  const f = form.value;
  if (!f.locationId) return toast.error('Elige la sede que recibe');
  if (!f.items.length) return toast.error('Agrega al menos un producto');
  if (f.items.some((l) => !(Number(l.quantity) >= 1) || l.unitCost === null || Number(l.unitCost) < 0)) return toast.error('Cada línea necesita cantidad (1 o más) y costo unitario');
  saving.value = true;
  try {
    await inventoryApi.createEntry({
      locationId: f.locationId,
      supplierId: f.supplierId || undefined,
      reference: f.reference.trim() || undefined,
      notes: f.notes.trim() || undefined,
      items: f.items.map((l) => ({
        variantId: l.variantId,
        quantity: Number(l.quantity),
        unitCost: Number(l.unitCost),
        lot: l.lot.trim() || undefined,
        expiresAt: l.expiresAt ? `${l.expiresAt}T23:59:59-05:00` : undefined,
      })),
    });
    toast.success('Entrada registrada', 'El stock y el costo promedio se actualizaron.');
    sheet.value = false;
    await list.load();
  } catch (e) {
    notifyError(e, 'No se pudo registrar la entrada');
  } finally {
    saving.value = false;
  }
}

const detail = ref<Entry | null>(null);
async function show(e: Entry) {
  try {
    detail.value = await inventoryApi.entry(e.id);
    await names.resolve(detail.value.items?.map((i) => i.variantId) ?? []);
  } catch (err) {
    notifyError(err);
  }
}
</script>

<template>
  <div>
    <PageHeader title="Entradas de mercancía" description="Compras a proveedores: suman stock y actualizan el costo promedio.">
      <template v-if="canEdit" #actions><Button @click="openNew"><Plus class="h-4 w-4" /> Nueva entrada</Button></template>
    </PageHeader>
    <Alert v-if="canEdit && list.loaded.value && list.items.value.length < 3" variant="info" class="mb-4" data-testid="entries-initial-tip">
      ¿Estás cargando la mercancía que ya tenías al empezar a usar VendeYa? Regístrala como
      <RouterLink :to="{ name: 'inventory-adjustments', query: { tipo: 'inicial' } }" class="font-medium text-primary hover:underline">inventario inicial</RouterLink>:
      así no queda como una deuda con un proveedor ni como ganancia en tu contabilidad. Las entradas son para las compras nuevas.
    </Alert>
    <Card :padded="false">
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="PackagePlus" title="Sin entradas registradas" description="Registra la mercancía que te llega para llevar el stock al día.">
        <Button v-if="canEdit" @click="openNew"><Plus class="h-4 w-4" /> Registrar entrada</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Entradas">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Proveedor</th>
              <th class="hidden md:table-cell">Sede</th>
              <th class="hidden md:table-cell">Referencia</th>
              <th class="text-right">Líneas</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in list.items.value" :key="e.id" class="cursor-pointer" tabindex="0" @click="show(e)" @keydown.enter="show(e)">
              <td class="whitespace-nowrap tabular-nums text-fg-muted">{{ formatDateTime(e.createdAt) }}</td>
              <td class="font-medium">{{ supplierName(e.supplierId) }}</td>
              <td class="hidden text-fg-muted md:table-cell">{{ locations.name(e.locationId) }}</td>
              <td class="hidden text-fg-muted md:table-cell">{{ e.reference ?? '—' }}</td>
              <td class="text-right tabular-nums">{{ e._count?.items ?? 0 }}</td>
              <td class="text-right tabular-nums">{{ formatCOP(e.total) }}</td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>

    <Sheet v-model:open="sheet" title="Nueva entrada de mercancía" size="lg">
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <FormField label="Sede que recibe" for="en-loc"><Select id="en-loc" v-model="form.locationId" :options="locations.options" /></FormField>
          <FormField label="Proveedor" for="en-sup"><Select id="en-sup" v-model="form.supplierId" :options="supplierOptions" /></FormField>
          <FormField label="Factura o remisión" for="en-ref"><Input id="en-ref" v-model="form.reference" maxlength="60" placeholder="FV-1234" /></FormField>
          <FormField label="Notas" for="en-notes"><Textarea id="en-notes" v-model="form.notes" :rows="1" maxlength="300" /></FormField>
        </div>
        <FormField label="Productos"><VariantPicker @pick="add" /></FormField>
        <ul v-if="form.items.length" class="space-y-2">
          <li v-for="(l, i) in form.items" :key="l.variantId" class="rounded-xl border border-border p-3">
            <div class="flex items-start justify-between gap-2">
              <p class="text-sm font-medium text-fg">{{ l.label }} <span class="text-xs font-normal text-fg-muted">{{ l.sku }}</span></p>
              <Button variant="ghost" size="icon-sm" :aria-label="`Quitar ${l.label}`" @click="form.items.splice(i, 1)"><Trash2 class="h-4 w-4" /></Button>
            </div>
            <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <FormField label="Cantidad" :for="`en-q-${i}`"><Input :id="`en-q-${i}`" v-model="l.quantity" type="number" min="1" /></FormField>
              <FormField label="Costo unitario" :for="`en-c-${i}`"><Input :id="`en-c-${i}`" v-model="l.unitCost" type="number" min="0" prefix="$" /></FormField>
              <FormField label="Lote" :for="`en-l-${i}`"><Input :id="`en-l-${i}`" v-model="l.lot" maxlength="40" /></FormField>
              <FormField label="Vence" :for="`en-e-${i}`"><Input :id="`en-e-${i}`" v-model="l.expiresAt" type="date" /></FormField>
            </div>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed border-border p-6 text-center text-sm text-fg-muted">Busca o escanea los productos que llegaron.</p>
      </div>
      <template #footer>
        <p class="mr-auto self-center text-sm text-fg-muted">Total: <span class="font-semibold tabular-nums text-fg">{{ formatCOP(total) }}</span></p>
        <Button variant="outline" @click="sheet = false">Cancelar</Button>
        <Button :loading="saving" @click="save">Registrar entrada</Button>
      </template>
    </Sheet>

    <Dialog :open="!!detail" :title="detail ? `Entrada del ${formatDate(detail.createdAt)}` : ''" size="lg" @update:open="!$event && (detail = null)">
      <div v-if="detail" class="space-y-3 text-sm">
        <p class="text-fg-muted">{{ supplierName(detail.supplierId) }} · {{ locations.name(detail.locationId) }}<span v-if="detail.reference"> · {{ detail.reference }}</span></p>
        <ul class="divide-y divide-border rounded-xl border border-border">
          <li v-for="it in detail.items" :key="it.id" class="flex items-center justify-between gap-3 px-3 py-2">
            <span class="min-w-0">
              <span class="block truncate font-medium">{{ names.name(it.variantId) }}</span>
              <span class="block text-xs text-fg-muted">{{ it.lot ? `Lote ${it.lot}` : '' }}{{ it.expiresAt ? ` · vence ${formatDate(it.expiresAt)}` : '' }}</span>
            </span>
            <span class="text-right tabular-nums">{{ it.quantity }} × {{ formatCOP(Number(it.unitCost)) }}</span>
          </li>
        </ul>
        <p class="text-right font-semibold">Total {{ formatCOP(detail.total) }}</p>
      </div>
    </Dialog>
  </div>
</template>
