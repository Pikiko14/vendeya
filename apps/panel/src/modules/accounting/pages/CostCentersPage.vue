<script setup lang="ts">
import { Network, Pencil, Plus } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { accountingApi, type CostCenter } from '../api';
import HelpTip from '../components/HelpTip.vue';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const locations = useLocationsStore();
void locations.ensure();
const loading = ref(true);
async function load() {
  loading.value = true;
  try {
    store.setCostCenters(await accountingApi.costCenters());
  } catch (e) {
    notifyError(e, 'No pudimos cargar los centros de costo');
  } finally {
    loading.value = false;
  }
}
void load();

const dialog = ref(false);
const editing = ref<CostCenter | null>(null);
const form = reactive({ name: '', code: '', locationId: '' as string, active: true });
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const locationOptions = computed(() => [{ value: '', label: 'Ninguna (área general)' }, ...locations.options]);

function openForm(c?: CostCenter) {
  editing.value = c ?? null;
  Object.assign(form, { name: c?.name ?? '', code: c?.code ?? '', locationId: c?.locationId ?? '', active: c?.active ?? true });
  errors.value = {};
  dialog.value = true;
}
async function save() {
  const e: Record<string, string> = {};
  const name = form.name.trim();
  if (name.length < 2) e.name = 'Escribe un nombre de al menos 2 caracteres';
  else if (name.length > 80) e.name = 'Máximo 80 caracteres';
  else if (/[<>]/.test(name)) e.name = 'El nombre no puede tener < ni >';
  else if (store.costCenters.some((c) => c.id !== editing.value?.id && c.name.trim().toLowerCase() === name.toLowerCase())) e.name = 'Ya existe un centro de costo con ese nombre';
  if (!editing.value) {
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,12}$/.test(code)) e.code = 'Escribe un código corto: hasta 12 letras o números (ej.: NORTE)';
    else if (store.costCenters.some((c) => c.code.toUpperCase() === code)) e.code = 'Ya existe un centro de costo con ese código';
  }
  errors.value = e;
  if (Object.keys(e).length) return;
  saving.value = true;
  try {
    const saved = editing.value
      ? await accountingApi.updateCostCenter(editing.value.id, { name, active: form.active })
      : await accountingApi.createCostCenter({ code: form.code.trim().toUpperCase(), name, locationId: form.locationId || null });
    const list = store.costCenters;
    store.setCostCenters(editing.value ? list.map((c) => (c.id === saved.id ? saved : c)) : [...list, saved]);
    toast.success(editing.value ? 'Centro de costo actualizado' : 'Centro de costo creado');
    dialog.value = false;
  } catch (err) {
    notifyError(err, 'No se pudo guardar el centro de costo');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Centros de costo" description="Para saber cuánto vende y gasta cada sede o área. Al configurar la contabilidad creamos uno por cada sede.">
      <template v-if="store.canManage" #actions><Button @click="openForm()"><Plus class="h-4 w-4" /> Nuevo centro</Button></template>
    </PageHeader>

    <Card :padded="false">
      <template #header>
        <h3 class="flex items-center gap-1.5 text-[15px] font-semibold text-fg">Tus centros de costo <HelpTip topic="costCenter" /></h3>
      </template>
      <div v-if="loading && !store.costCenters.length" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!store.costCenters.length" :icon="Network" title="Aún no hay centros de costo" description="Se crean al configurar la contabilidad, uno por sede. También puedes crear áreas como «Domicilios» o «Administración».">
        <Button v-if="store.canManage" variant="outline" @click="openForm()"><Plus class="h-4 w-4" /> Nuevo centro</Button>
      </EmptyState>
      <ul v-else class="mt-3 divide-y divide-border">
        <li v-for="c in store.costCenters" :key="c.id" class="flex items-center gap-3 px-5 py-3">
          <div class="min-w-0 flex-1">
            <p class="font-medium text-fg">{{ c.name }} <Badge v-if="!c.active" variant="warning" class="ml-1">Inactivo</Badge></p>
            <p class="text-xs text-fg-muted">{{ [c.code && `Código ${c.code}`, c.locationName || (c.locationId ? locations.name(c.locationId) : 'Área general')].filter(Boolean).join(' · ') }}</p>
          </div>
          <Button v-if="store.canManage" variant="ghost" size="icon-sm" :aria-label="`Editar ${c.name}`" @click="openForm(c)"><Pencil class="h-4 w-4" /></Button>
        </li>
      </ul>
    </Card>

    <Dialog v-model:open="dialog" :title="editing ? 'Editar centro de costo' : 'Nuevo centro de costo'">
      <form id="acc-cc-form" class="space-y-4" novalidate @submit.prevent="save">
        <FormField label="Nombre" for="acc-cc-name" :error="errors.name" required>
          <Input id="acc-cc-name" v-model="form.name" maxlength="80" placeholder="Ej.: Sede Norte" :invalid="!!errors.name" />
        </FormField>
        <FormField label="Código" for="acc-cc-code" :error="errors.code" :required="!editing" :hint="editing ? 'El código no se puede cambiar.' : 'Corto, sin espacios. Ej.: NORTE, DOMICILIOS.'">
          <Input id="acc-cc-code" v-model="form.code" maxlength="12" class="w-48 uppercase" :disabled="!!editing" :invalid="!!errors.code" />
        </FormField>
        <FormField label="Sede" for="acc-cc-loc" :hint="editing ? 'La sede no se puede cambiar.' : undefined">
          <Select id="acc-cc-loc" v-model="form.locationId" :options="locationOptions" :disabled="!!editing" />
        </FormField>
        <Switch v-if="editing" id="acc-cc-active" v-model="form.active" label="Activo" description="Si lo desactivas, deja de aparecer para nuevos movimientos." />
      </form>
      <template #footer>
        <Button variant="ghost" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="acc-cc-form" :loading="saving">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
