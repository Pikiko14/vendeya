<script setup lang="ts">
import { Pencil, Plus, Trash2, Truck } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { inventoryApi, type Supplier } from './api';

const auth = useAuthStore();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'WAREHOUSE'));
const items = ref<Supplier[] | null>(null);
const dialog = ref(false);
const editing = ref<Supplier | null>(null);
const form = ref({ name: '', nit: '', phone: '', email: '' });
const errors = ref<Record<string, string>>({});

const schema = z.object({
  name: z.string().trim().min(2, 'Escribe el nombre').max(80),
  nit: z.string().trim().regex(/^[0-9.-]{5,20}$/, 'NIT inválido').or(z.literal('')),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido').or(z.literal('')),
  email: z.string().trim().email('Correo inválido').or(z.literal('')),
});

async function load() {
  try {
    items.value = await inventoryApi.suppliers();
  } catch (e) {
    notifyError(e);
    items.value = [];
  }
}
onMounted(load);

function open(s?: Supplier) {
  editing.value = s ?? null;
  form.value = { name: s?.name ?? '', nit: s?.nit ?? '', phone: s?.phone ?? '', email: s?.email ?? '' };
  errors.value = {};
  dialog.value = true;
}

async function save() {
  const r = schema.safeParse(form.value);
  if (!r.success) {
    errors.value = Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]));
    return;
  }
  const body = Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== '')) as Partial<Supplier>;
  try {
    if (editing.value) await inventoryApi.updateSupplier(editing.value.id, body);
    else await inventoryApi.createSupplier(body);
    dialog.value = false;
    toast.success('Proveedor guardado');
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo guardar el proveedor');
  }
}

async function remove(s: Supplier) {
  if (!(await confirm({ title: `¿Eliminar a ${s.name}?`, description: 'Las entradas anteriores conservan la referencia.', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await inventoryApi.deleteSupplier(s.id);
    await load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div>
    <PageHeader title="Proveedores" description="A quién le compras. Es la misma lista de Compras y gastos → Proveedores.">
      <template v-if="canEdit" #actions><Button @click="open()"><Plus class="h-4 w-4" /> Nuevo proveedor</Button></template>
    </PageHeader>
    <Alert variant="info" class="mb-4">
      Una sola lista de proveedores: lo que crees o cambies aquí también aparece en <b>Compras y gastos → Proveedores</b>, y al revés.
      Allá se completan los datos para la contabilidad (régimen, retenciones).
      <RouterLink v-if="auth.can('accounting')" :to="{ name: 'purchases-suppliers' }" class="font-medium text-primary hover:underline">Ir a Compras → Proveedores</RouterLink>
    </Alert>
    <Card :padded="false">
      <div v-if="!items" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" :icon="Truck" title="Sin proveedores" description="Registra a tus proveedores para saber a quién le compraste cada lote.">
        <Button v-if="canEdit" @click="open()"><Plus class="h-4 w-4" /> Agregar proveedor</Button>
      </EmptyState>
      <Table v-else caption="Proveedores">
        <thead>
          <tr>
            <th>Nombre</th>
            <th>NIT</th>
            <th class="hidden md:table-cell">Teléfono</th>
            <th class="hidden md:table-cell">Correo</th>
            <th><span class="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in items" :key="s.id">
            <td class="font-medium">{{ s.name }}</td>
            <td class="text-fg-muted">
              {{ s.nit ?? '—' }}
              <Badge v-if="!s.fiscalReady" variant="warning" class="ml-1" title="Agrega el NIT para usarlo en facturas de compra y retenciones">Falta NIT</Badge>
            </td>
            <td class="hidden text-fg-muted md:table-cell">{{ s.phone ?? '—' }}</td>
            <td class="hidden text-fg-muted md:table-cell">{{ s.email ?? '—' }}</td>
            <td class="whitespace-nowrap text-right">
              <template v-if="canEdit">
                <Button variant="ghost" size="icon-sm" :aria-label="`Editar ${s.name}`" @click="open(s)"><Pencil class="h-4 w-4" /></Button>
                <Button v-if="auth.hasRole('OWNER', 'ADMIN')" variant="ghost" size="icon-sm" :aria-label="`Eliminar ${s.name}`" @click="remove(s)"><Trash2 class="h-4 w-4" /></Button>
              </template>
            </td>
          </tr>
        </tbody>
      </Table>
    </Card>
    <Dialog v-model:open="dialog" :title="editing ? 'Editar proveedor' : 'Nuevo proveedor'" size="sm">
      <form id="sup-form" class="space-y-4" novalidate @submit.prevent="save">
        <FormField label="Nombre" for="sup-name" :error="errors.name" required><Input id="sup-name" v-model="form.name" maxlength="80" data-autofocus /></FormField>
        <FormField label="NIT" for="sup-nit" :error="errors.nit"><Input id="sup-nit" v-model="form.nit" maxlength="20" inputmode="numeric" /></FormField>
        <FormField label="Teléfono" for="sup-phone" :error="errors.phone"><Input id="sup-phone" v-model="form.phone" type="tel" maxlength="20" /></FormField>
        <FormField label="Correo" for="sup-email" :error="errors.email"><Input id="sup-email" v-model="form.email" type="email" maxlength="160" /></FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="sup-form">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
