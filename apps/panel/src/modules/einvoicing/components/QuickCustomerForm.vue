<script setup lang="ts">
import { ID_TYPES, PERSON_TYPES, type IdType, type PersonType } from '@vendeya/shared';
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { toApiError } from '@/lib/errors';
import { customersApi } from '@/modules/customers/api';
import { toast } from '@/stores/toast';
import { DANE_CITIES, daneCityName, einvoicingApi } from '../api';
import { dvLabel } from '../fiscal';
import { emptyQuickCustomer, validateQuickCustomer, type QuickCustomerForm } from '../manualInvoice';

/**
 * Alta rápida de cliente sin salir de la factura: crea el cliente y guarda sus datos de facturación.
 */
const props = defineProps<{ initialName?: string }>();
const emit = defineEmits<{
  created: [customer: { id: string; name: string; phone: string; email: string | null }, fiscalSaved: boolean];
  cancel: [];
}>();

const uid = useId();
const id = (f: string) => `${uid}-${f}`;
const form = ref<QuickCustomerForm>(emptyQuickCustomer(props.initialName ?? ''));
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const idOptions = (Object.keys(ID_TYPES) as IdType[]).map((k) => ({ value: k, label: ID_TYPES[k].label }));
const personOptions = (Object.keys(PERSON_TYPES) as PersonType[]).map((k) => ({ value: k, label: PERSON_TYPES[k] }));
const isNit = computed(() => form.value.idType === 'NIT');
const dv = computed(() => dvLabel(form.value.idType, form.value.idNumber));
const cityName = computed(() => daneCityName(form.value.cityCode));
watch(isNit, (nit) => (form.value.personType = nit ? 'JURIDICA' : 'NATURAL'));

const first = ref<HTMLElement | null>(null);
onMounted(() => nextTick(() => (first.value?.querySelector('select') as HTMLElement | null)?.focus()));

async function submit() {
  const r = validateQuickCustomer(form.value);
  if (!r.ok) {
    errors.value = r.errors;
    await nextTick();
    (document.querySelector(`[id^="${uid}"][aria-invalid="true"]`) as HTMLElement | null)?.focus();
    return;
  }
  errors.value = {};
  saving.value = true;
  try {
    const c = await customersApi.create(r.customer);
    let fiscalSaved = true;
    try {
      await einvoicingApi.saveCustomerFiscal(c.id, r.fiscal);
    } catch (e) {
      fiscalSaved = false;
      toast.error(toApiError(e).messages[0] ?? 'Creamos el cliente, pero no pudimos guardar sus datos de facturación.');
    }
    if (fiscalSaved) toast.success(`Cliente ${c.name} creado`);
    emit('created', { id: c.id, name: c.name, phone: c.phone, email: c.email }, fiscalSaved);
  } catch (e) {
    const err = toApiError(e);
    toast.error(err.messages[0] ?? 'No se pudo crear el cliente');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="rounded-lg border border-dashed border-border p-4" :aria-labelledby="id('title')" novalidate @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <p :id="id('title')" class="mb-3 text-sm font-medium">Nuevo cliente</p>
    <div ref="first" class="grid gap-3 sm:grid-cols-2">
      <FormField label="Tipo de documento" :for="id('idType')" required>
        <Select :id="id('idType')" v-model="form.idType" :options="idOptions" />
      </FormField>
      <FormField :label="isNit ? 'NIT (sin DV)' : 'Número de documento'" :for="id('idNumber')" :error="errors.idNumber" required>
        <Input :id="id('idNumber')" v-model="form.idNumber" :inputmode="isNit ? 'numeric' : 'text'" autocomplete="off" :invalid="!!errors.idNumber" :aria-describedby="isNit ? id('dv') : undefined">
          <template v-if="isNit" #trailing>
            <span class="mr-3 whitespace-nowrap text-sm font-medium tabular-nums text-fg-muted" aria-hidden="true">{{ dv || '-?' }}</span>
          </template>
        </Input>
        <p v-if="isNit" :id="id('dv')" class="mt-1 text-xs text-fg-muted" aria-live="polite">{{ dv ? `Dígito de verificación calculado: ${dv.slice(1)}` : 'Escribe el NIT para calcular el dígito de verificación.' }}</p>
      </FormField>
      <FormField v-if="isNit" label="Tipo de persona" :for="id('personType')">
        <Select :id="id('personType')" v-model="form.personType" :options="personOptions" />
      </FormField>
      <FormField :label="form.personType === 'JURIDICA' ? 'Razón social' : 'Nombre completo'" :for="id('name')" :error="errors.name" required :class="isNit ? '' : 'sm:col-span-2'">
        <Input :id="id('name')" v-model="form.name" maxlength="80" autocomplete="off" :invalid="!!errors.name" />
      </FormField>
      <FormField label="Correo de facturación" :for="id('email')" :error="errors.email" required hint="Aquí le llegan la factura y el XML.">
        <Input :id="id('email')" v-model="form.email" type="email" autocomplete="off" :invalid="!!errors.email" />
      </FormField>
      <FormField label="Celular" :for="id('phone')" :error="errors.phone" required>
        <Input :id="id('phone')" v-model="form.phone" type="tel" inputmode="tel" placeholder="300 123 4567" :invalid="!!errors.phone" />
      </FormField>
      <FormField label="Municipio (código DANE)" :for="id('city')" :error="errors.cityCode" optional :hint="cityName ?? 'Ej.: 11001 Bogotá, 05001 Medellín.'" class="sm:col-span-2">
        <Input :id="id('city')" v-model="form.cityCode" inputmode="numeric" maxlength="5" :list="id('dane')" :invalid="!!errors.cityCode" />
        <datalist :id="id('dane')">
          <option v-for="c in DANE_CITIES" :key="c.code" :value="c.code">{{ c.name }} ({{ c.department }})</option>
        </datalist>
      </FormField>
    </div>
    <div class="mt-4 flex flex-wrap justify-end gap-2">
      <Button variant="ghost" :disabled="saving" @click="emit('cancel')">Cancelar</Button>
      <Button type="submit" :loading="saving">Crear cliente</Button>
    </div>
  </form>
</template>
