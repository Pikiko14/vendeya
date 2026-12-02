<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { PackageOpen, Repeat } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { addDays, friendlyError, purchasesApi, type UnlinkedEntry } from '../api';
import SupplierPicker from '../components/SupplierPicker.vue';
import { usePurchasesStore } from '../store';

/**
 * Entradas de mercancía registradas antes de Compras (sin factura). Convertirlas crea la factura de compra
 * sin mover el inventario y reemplaza el asiento provisional por el de la compra.
 */
const store = usePurchasesStore();
const router = useRouter();
const locations = useLocationsStore();
void locations.ensure();
const entries = shallowRef<UnlinkedEntry[] | null>(null);
const error = ref<string | null>(null);

async function load() {
  try {
    entries.value = await purchasesApi.unlinkedEntries();
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar las entradas');
  }
}
onMounted(load);

const entry = shallowRef<UnlinkedEntry | null>(null);
const open = computed({ get: () => !!entry.value, set: (v: boolean) => !v && (entry.value = null) });
const form = reactive({ thirdPartyId: null as string | null, supplierInvoiceNumber: '', issueDate: '', dueDate: '', cufe: '' });
const errors = ref<Record<string, string>>({});
const serverError = ref<string | null>(null);
const saving = ref(false);

function convert(e: UnlinkedEntry) {
  entry.value = e;
  Object.assign(form, { thirdPartyId: null, supplierInvoiceNumber: e.reference ?? '', issueDate: e.date, dueDate: addDays(e.date, 30), cufe: '' });
  errors.value = {};
  serverError.value = null;
}
async function save() {
  if (!entry.value) return;
  const e: Record<string, string> = {};
  if (!form.thirdPartyId) e.supplier = 'Elige o crea el proveedor';
  if (!/^[0-9A-Za-z\-/ .]{1,40}$/.test(form.supplierInvoiceNumber.trim())) e.number = 'Escribe el número de la factura';
  if (form.cufe.trim() && !/^[0-9a-fA-F]{40,128}$/.test(form.cufe.trim())) e.cufe = 'CUFE inválido';
  if (form.dueDate && form.issueDate && form.dueDate < form.issueDate) e.dueDate = 'El vencimiento no puede ser antes de la factura';
  errors.value = e;
  if (Object.keys(e).length) return;
  saving.value = true;
  try {
    const inv = await purchasesApi.convertEntry(entry.value.id, {
      thirdPartyId: form.thirdPartyId,
      supplierInvoiceNumber: form.supplierInvoiceNumber.trim(),
      ...(form.issueDate ? { issueDate: form.issueDate } : {}),
      ...(form.dueDate ? { dueDate: form.dueDate } : {}),
      ...(form.cufe.trim() ? { cufe: form.cufe.trim() } : {}),
    });
    toast.success('Entrada convertida en factura de compra', 'El inventario no cambia; la contabilidad se corrigió.');
    entry.value = null;
    await router.push({ name: 'purchase-invoice', params: { id: inv.id } });
  } catch (err) {
    serverError.value = friendlyError(err, 'No se pudo convertir la entrada');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Entradas sin factura" description="Mercancía que registraste en Inventario antes de usar Compras. Conviértela en factura de compra para saber cuánto le debes al proveedor; el inventario no se mueve." />
    <Alert v-if="error" variant="danger" title="No pudimos cargar">{{ error }}</Alert>
    <div v-else-if="!entries" class="space-y-2"><Skeleton v-for="i in 3" :key="i" class="h-12" /></div>
    <Card v-else-if="!entries.length"><EmptyState :icon="PackageOpen" title="Todo convertido" description="No tienes entradas de mercancía sin factura." /></Card>
    <Card v-else :padded="false">
      <Table caption="Entradas sin factura">
        <thead><tr><th>Fecha</th><th>Referencia</th><th class="hidden sm:table-cell">Sede</th><th class="text-right">Costo</th><th><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          <tr v-for="e in entries" :key="e.id">
            <td class="whitespace-nowrap">{{ accountingDay(e.date) }}</td>
            <td>{{ e.reference ?? '—' }}<span class="block text-xs text-fg-muted">{{ e.items }} producto{{ e.items === 1 ? '' : 's' }}<template v-if="store.accountantMode && e.accountingStatus"> · asiento {{ e.accountingStatus }}</template></span></td>
            <td class="hidden sm:table-cell">{{ locations.name(e.locationId) }}</td>
            <td class="text-right tabular-nums">{{ formatCOP(e.total) }}</td>
            <td class="text-right"><Button v-if="store.canManage" size="sm" variant="outline" @click="convert(e)"><Repeat class="h-4 w-4" /> Convertir</Button></td>
          </tr>
        </tbody>
      </Table>
    </Card>

    <Dialog v-model:open="open" variant="sheet" title="Convertir en factura de compra" :description="entry ? `Entrada de ${formatCOP(entry.total)} del ${accountingDay(entry.date)}. El costo se toma sin IVA.` : undefined">
      <form id="pur-convert" class="space-y-4" novalidate @submit.prevent="save">
        <FormField label="Proveedor" for="pur-conv-sup" :error="errors.supplier" required><SupplierPicker id="pur-conv-sup" v-model="form.thirdPartyId" :invalid="!!errors.supplier" /></FormField>
        <FormField label="Número de la factura" for="pur-conv-num" :error="errors.number" required><Input id="pur-conv-num" v-model="form.supplierInvoiceNumber" maxlength="40" /></FormField>
        <div class="grid grid-cols-2 gap-3">
          <FormField label="Fecha de la factura" for="pur-conv-date"><Input id="pur-conv-date" v-model="form.issueDate" type="date" /></FormField>
          <FormField label="Vence" for="pur-conv-due" :error="errors.dueDate"><Input id="pur-conv-due" v-model="form.dueDate" type="date" /></FormField>
        </div>
        <FormField label="CUFE" for="pur-conv-cufe" :error="errors.cufe" optional><Input id="pur-conv-cufe" v-model="form.cufe" maxlength="128" /></FormField>
        <p class="rounded-lg bg-muted/50 p-3 text-xs text-fg-muted">{{ store.term('Quitamos el registro provisional de la entrada y registramos la compra completa con lo que le debes al proveedor.', 'Se reversa el comprobante provisional de la entrada (Cr 22050501 provisional) y se contabiliza la compra: Db 14350501 · Cr 22050501 proveedores.') }}</p>
        <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="entry = null">Cancelar</Button>
        <Button type="submit" form="pur-convert" :loading="saving">Convertir</Button>
      </template>
    </Dialog>
  </div>
</template>
