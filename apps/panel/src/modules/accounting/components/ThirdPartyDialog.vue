<script setup lang="ts">
import { FISCAL_RESPONSIBILITIES, TAX_REGIMES } from '@vendeya/shared';
import { computed, reactive, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { accountingApi, computeDv, thirdPartyBody, thirdPartyErrors, type ThirdParty, type ThirdPartyForm } from '../api';
import { DOC_TYPES, THIRD_PARTY_ROLES } from '../labels';

/** Crear o editar un tercero. El DV del NIT se muestra solo (el servidor lo recalcula). */
const open = defineModel<boolean>('open', { default: false });
/** `defaultRoles`: roles marcados al crear (p. ej. proveedor desde «Lo que debes»). */
const props = defineProps<{ thirdParty?: ThirdParty | null; defaultRoles?: string[] }>();
const emit = defineEmits<{ saved: [t: ThirdParty] }>();

const blank = (): ThirdPartyForm => ({ docType: 'CC', docNumber: '', personType: 'NATURAL', name: '', roles: [...(props.defaultRoles?.length ? props.defaultRoles : ['CUSTOMER'])], regime: '', responsibilities: [], cityCode: '', email: '', phone: '', active: true });
const form = reactive<ThirdPartyForm>(blank());
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const editing = computed(() => !!props.thirdParty);

watch(open, (o) => {
  if (!o) return;
  const t = props.thirdParty;
  Object.assign(
    form,
    blank(),
    t
      ? {
          docType: t.docType,
          docNumber: t.docNumber,
          personType: t.personType ?? 'NATURAL',
          name: t.name,
          roles: [...(t.roles ?? [])],
          regime: t.regime ?? '',
          responsibilities: [...(t.responsibilities ?? [])],
          cityCode: t.cityCode ?? '',
          email: t.email ?? '',
          phone: t.phone ?? '',
          active: t.active !== false,
        }
      : {},
  );
  errors.value = {};
});
watch(
  () => form.docType,
  (d) => !editing.value && (form.personType = d === 'NIT' || d === 'NIT_EXT' ? 'JURIDICA' : 'NATURAL'),
);

const docOptions = Object.entries(DOC_TYPES).map(([value, label]) => ({ value, label }));
const personOptions = [
  { value: 'NATURAL' as const, label: 'Persona natural' },
  { value: 'JURIDICA' as const, label: 'Empresa (persona jurídica)' },
];
const regimeOptions = [{ value: '', label: 'Sin definir' }, ...Object.entries(TAX_REGIMES).map(([value, label]) => ({ value, label: label as string }))];
const dv = computed(() => computeDv(form.docType, form.docNumber));
const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

async function save() {
  errors.value = thirdPartyErrors(form);
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const body = thirdPartyBody(form, editing.value);
    const t = props.thirdParty ? await accountingApi.updateThirdParty(props.thirdParty.id, body) : await accountingApi.createThirdParty(body);
    toast.success(props.thirdParty ? 'Tercero actualizado' : 'Tercero creado');
    emit('saved', t);
    open.value = false;
  } catch (e) {
    notifyError(e, 'No se pudo guardar el tercero');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" :title="thirdParty ? 'Editar tercero' : 'Nuevo tercero'" description="Cliente, proveedor, empleado u otro. Una misma persona puede tener varios roles.">
    <form id="acc-tp-form" class="space-y-4" novalidate @submit.prevent="save">
      <div class="grid gap-4 sm:grid-cols-[13rem_minmax(0,1fr)_5rem]">
        <FormField label="Tipo de documento" for="acc-tp-doctype" :error="errors.docType" required>
          <Select id="acc-tp-doctype" v-model="form.docType" :options="docOptions" :disabled="editing" />
        </FormField>
        <FormField
          label="Número"
          for="acc-tp-docnumber"
          :error="errors.docNumber"
          required
          :hint="editing ? 'El documento no se puede cambiar.' : form.docType === 'NIT' ? 'Sin dígito de verificación: lo calculamos.' : undefined"
        >
          <Input id="acc-tp-docnumber" v-model="form.docNumber" maxlength="20" inputmode="numeric" autocomplete="off" :disabled="editing" :invalid="!!errors.docNumber" />
        </FormField>
        <FormField v-if="form.docType === 'NIT'" label="DV" for="acc-tp-dv">
          <Input id="acc-tp-dv" :model-value="dv ?? ''" readonly aria-readonly="true" class="bg-muted/40 text-center font-semibold" data-testid="acc-tp-dv" />
        </FormField>
      </div>
      <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <FormField label="Nombre o razón social" for="acc-tp-name" :error="errors.name" required>
          <Input id="acc-tp-name" v-model="form.name" maxlength="200" :invalid="!!errors.name" />
        </FormField>
        <FormField label="Tipo de persona" for="acc-tp-person">
          <Select id="acc-tp-person" v-model="form.personType" :options="personOptions" />
        </FormField>
      </div>
      <fieldset>
        <legend class="text-[13px] font-medium text-fg">Roles</legend>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            v-for="(label, k) in THIRD_PARTY_ROLES"
            :key="k"
            type="button"
            :aria-pressed="form.roles.includes(String(k))"
            :class="cn('rounded-full border px-3 py-1 text-sm', form.roles.includes(String(k)) ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg hover:bg-muted')"
            @click="form.roles = toggleIn(form.roles, String(k))"
          >
            {{ label }}
          </button>
        </div>
        <p v-if="errors.roles" class="mt-1 text-xs text-danger" role="alert">{{ errors.roles }}</p>
      </fieldset>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Correo" for="acc-tp-email" :error="errors.email" optional>
          <Input id="acc-tp-email" v-model="form.email" type="email" maxlength="200" :invalid="!!errors.email" />
        </FormField>
        <FormField label="Teléfono" for="acc-tp-phone" :error="errors.phone" optional>
          <Input id="acc-tp-phone" v-model="form.phone" type="tel" maxlength="20" :invalid="!!errors.phone" />
        </FormField>
        <FormField label="Régimen" for="acc-tp-regime" optional>
          <Select id="acc-tp-regime" v-model="form.regime" :options="regimeOptions" />
        </FormField>
        <FormField label="Municipio (código DANE)" for="acc-tp-dane" :error="errors.cityCode" optional hint="5 dígitos. Ej.: 05001 Medellín, 11001 Bogotá.">
          <Input id="acc-tp-dane" v-model="form.cityCode" inputmode="numeric" maxlength="5" :invalid="!!errors.cityCode" />
        </FormField>
      </div>
      <fieldset>
        <legend class="text-[13px] font-medium text-fg">Responsabilidades fiscales <span class="font-normal text-fg-muted">(opcional)</span></legend>
        <div class="mt-2 grid gap-2 sm:grid-cols-2">
          <label v-for="(label, k) in FISCAL_RESPONSIBILITIES" :key="k" class="flex items-start gap-2 text-sm">
            <Checkbox :id="`acc-tp-resp-${k}`" :model-value="form.responsibilities.includes(k)" @update:model-value="form.responsibilities = toggleIn(form.responsibilities, k)" />
            <span>{{ label }} <span class="text-xs text-fg-muted">({{ k }})</span></span>
          </label>
        </div>
      </fieldset>
      <Switch v-if="editing" id="acc-tp-active" v-model="form.active" label="Activo" description="Si lo desactivas, deja de aparecer en las búsquedas para nuevos movimientos." />
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" form="acc-tp-form" :loading="saving">Guardar</Button>
    </template>
  </Dialog>
</template>
