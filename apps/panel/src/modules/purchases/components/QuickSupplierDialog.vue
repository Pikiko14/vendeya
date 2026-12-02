<script setup lang="ts">
import { FISCAL_RESPONSIBILITIES, TAX_REGIMES } from '@vendeya/shared';
import { computed, reactive, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { accountingApi, computeDv, thirdPartyBody, thirdPartyErrors, type ThirdParty, type ThirdPartyForm } from '@/modules/accounting/api';
import { DOC_TYPES } from '@/modules/accounting/labels';
import { existingThirdParty, friendlyError, type QuickSupplier } from '../api';

/**
 * Crear un proveedor sin salir del formulario: tipo y número de documento (con el DV calculado), nombre,
 * régimen, responsabilidades y si declara renta. Se guarda como tercero con rol «Proveedor». Si el
 * documento ya existe, ofrece usar ese tercero (agregándole el rol «Proveedor» si le falta).
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ initial?: Partial<QuickSupplier> | null }>();
const emit = defineEmits<{ saved: [t: Pick<ThirdParty, 'id' | 'name'>] }>();

const blank = (): ThirdPartyForm => ({ docType: 'NIT', docNumber: '', personType: 'JURIDICA', name: '', roles: ['SUPPLIER'], regime: '', responsibilities: [], cityCode: '', email: '', phone: '', active: true });
const form = reactive<ThirdPartyForm>(blank());
const errors = ref<Record<string, string>>({});
const serverError = ref<string | null>(null);
const saving = ref(false);
const declarant = ref<'' | 'yes' | 'no'>('');
const existing = ref<ReturnType<typeof existingThirdParty>>(null);
const using = ref(false);
const declarantOptions = [
  { value: '' as const, label: 'No sé (se usa la tarifa de declarantes)' },
  { value: 'yes' as const, label: 'Sí declara renta' },
  { value: 'no' as const, label: 'No declara renta' },
];

let initializing = false;
watch(open, (o) => {
  if (!o) return;
  const i = props.initial ?? {};
  initializing = true;
  Object.assign(form, blank(), {
    docType: i.docType ?? 'NIT',
    docNumber: i.docNumber ?? '',
    personType: i.personType ?? (i.docType && i.docType !== 'NIT' && i.docType !== 'NIT_EXT' ? 'NATURAL' : 'JURIDICA'),
    name: i.name ?? '',
    regime: i.regime ?? '',
    responsibilities: [...(i.responsibilities ?? [])],
    email: i.email ?? '',
    phone: i.phone ?? '',
  });
  initializing = false;
  declarant.value = i.declarant === true ? 'yes' : i.declarant === false ? 'no' : '';
  errors.value = {};
  serverError.value = null;
  existing.value = null;
}, { immediate: true });
watch(
  () => form.docType,
  (d) => {
    if (!initializing) form.personType = d === 'NIT' || d === 'NIT_EXT' ? 'JURIDICA' : 'NATURAL';
  },
  { flush: 'sync' },
);

const docOptions = Object.entries(DOC_TYPES).map(([value, label]) => ({ value, label }));
const personOptions = [
  { value: 'NATURAL' as const, label: 'Persona natural' },
  { value: 'JURIDICA' as const, label: 'Empresa (persona jurídica)' },
];
const regimeOptions = [{ value: '', label: 'No sé / sin definir' }, ...Object.entries(TAX_REGIMES).map(([value, label]) => ({ value, label: label as string }))];
const dv = computed(() => computeDv(form.docType, form.docNumber));
const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

async function save() {
  errors.value = thirdPartyErrors(form);
  serverError.value = null;
  existing.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const body = thirdPartyBody({ ...form, roles: ['SUPPLIER'] }, false);
    if (declarant.value) body.declarant = declarant.value === 'yes';
    const t = await accountingApi.createThirdParty(body);
    toast.success('Proveedor creado', t.name);
    emit('saved', t);
    open.value = false;
  } catch (e) {
    existing.value = existingThirdParty(e);
    if (!existing.value) serverError.value = friendlyError(e, 'No se pudo crear el proveedor');
  } finally {
    saving.value = false;
  }
}

/** «Ya tienes este proveedor»: se elige el existente (con el rol Proveedor y activo). */
async function useExisting() {
  const x = existing.value;
  if (!x) return;
  using.value = true;
  serverError.value = null;
  try {
    const patch: Record<string, unknown> = {};
    if (!x.roles.includes('SUPPLIER')) patch.roles = [...x.roles, 'SUPPLIER'].slice(0, 4);
    if (!x.active) patch.active = true;
    if (Object.keys(patch).length) await accountingApi.updateThirdParty(x.thirdPartyId, patch);
    emit('saved', { id: x.thirdPartyId, name: x.name });
    open.value = false;
  } catch (e) {
    serverError.value = friendlyError(e, 'No pudimos usar ese proveedor');
  } finally {
    using.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" title="Nuevo proveedor" description="Con el documento y el régimen calculamos las retenciones y sabemos si necesitas documento soporte.">
    <form id="pur-supplier-form" class="space-y-4" novalidate @submit.prevent="save">
      <div class="grid gap-4 sm:grid-cols-[13rem_minmax(0,1fr)_5rem]">
        <FormField label="Tipo de documento" for="pur-sup-doctype" :error="errors.docType" required>
          <Select id="pur-sup-doctype" v-model="form.docType" :options="docOptions" />
        </FormField>
        <FormField label="Número" for="pur-sup-docnumber" :error="errors.docNumber" required :hint="form.docType === 'NIT' ? 'Sin dígito de verificación: lo calculamos.' : undefined">
          <Input id="pur-sup-docnumber" v-model="form.docNumber" maxlength="20" inputmode="numeric" autocomplete="off" :invalid="!!errors.docNumber" data-autofocus />
        </FormField>
        <FormField v-if="form.docType === 'NIT'" label="DV" for="pur-sup-dv">
          <Input id="pur-sup-dv" :model-value="dv ?? ''" readonly aria-readonly="true" class="bg-muted/40 text-center font-semibold" data-testid="pur-sup-dv" />
        </FormField>
      </div>
      <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <FormField label="Nombre o razón social" for="pur-sup-name" :error="errors.name" required>
          <Input id="pur-sup-name" v-model="form.name" maxlength="200" :invalid="!!errors.name" />
        </FormField>
        <FormField label="Tipo de persona" for="pur-sup-person">
          <Select id="pur-sup-person" v-model="form.personType" :options="personOptions" />
        </FormField>
      </div>
      <FormField label="¿Declara renta?" for="pur-sup-declarant" hint="Si no declara, la retención es mayor: compras 3,5 % y servicios 6 %.">
        <Select id="pur-sup-declarant" v-model="declarant" :options="declarantOptions" data-testid="pur-sup-declarant" />
      </FormField>
      <FormField label="Régimen" for="pur-sup-regime" hint="Míralo en el RUT o en la factura del proveedor. Si no es responsable de IVA y es persona natural, te sugerimos el documento soporte.">
        <Select id="pur-sup-regime" v-model="form.regime" :options="regimeOptions" />
      </FormField>
      <fieldset>
        <legend class="text-[13px] font-medium text-fg">Responsabilidades fiscales <span class="font-normal text-fg-muted">(opcional)</span></legend>
        <div class="mt-2 grid gap-2 sm:grid-cols-2">
          <label v-for="(label, k) in FISCAL_RESPONSIBILITIES" :key="k" class="flex items-start gap-2 text-sm">
            <Checkbox :id="`pur-sup-resp-${k}`" :model-value="form.responsibilities.includes(k)" @update:model-value="form.responsibilities = toggleIn(form.responsibilities, k)" />
            <span>{{ label }} <span class="text-xs text-fg-muted">({{ k }})</span></span>
          </label>
        </div>
      </fieldset>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Correo" for="pur-sup-email" :error="errors.email" optional>
          <Input id="pur-sup-email" v-model="form.email" type="email" maxlength="200" :invalid="!!errors.email" />
        </FormField>
        <FormField label="Teléfono" for="pur-sup-phone" :error="errors.phone" optional>
          <Input id="pur-sup-phone" v-model="form.phone" type="tel" maxlength="20" :invalid="!!errors.phone" />
        </FormField>
      </div>
      <div v-if="existing" class="flex flex-wrap items-center gap-2 rounded-lg bg-primary/5 p-3 text-sm" role="alert" data-testid="pur-sup-existing">
        <span class="min-w-0 flex-1">Ya tienes este proveedor: <strong>{{ existing.name }}</strong><template v-if="existing.displayDocument"> ({{ existing.displayDocument }})</template><template v-if="!existing.active"> · está desactivado</template>.</span>
        <Button size="sm" :loading="using" data-testid="pur-sup-use-existing" @click="useExisting">{{ existing.active ? 'Usar' : 'Activar y usar' }} «{{ existing.name }}»</Button>
      </div>
      <p v-if="serverError" :class="cn('rounded-lg bg-danger/5 p-3 text-sm text-danger')" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" form="pur-supplier-form" :loading="saving" data-testid="pur-sup-save">Crear proveedor</Button>
    </template>
  </Dialog>
</template>
