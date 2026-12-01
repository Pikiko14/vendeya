<script setup lang="ts">
import { FISCAL_RESPONSIBILITIES, ID_TYPES, PERSON_TYPES, TAX_REGIMES, type FiscalResponsibility, type IdType } from '@vendeya/shared';
import { computed, useId } from 'vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { DANE_CITIES, daneCityName } from '../api';
import { dvLabel, type FiscalDraft } from '../fiscal';

/**
 * Editor de datos fiscales (emisor o cliente). El DV del NIT se calcula en vivo.
 * `mode = 'merchant'` muestra nombre comercial y régimen; 'customer' es más corto.
 */
const draft = defineModel<FiscalDraft>({ required: true });
const props = withDefaults(defineProps<{ errors?: Record<string, string>; disabled?: boolean; mode?: 'merchant' | 'customer' }>(), { mode: 'customer', errors: () => ({}) });

const uid = useId();
const id = (f: string) => `${uid}-${f}`;
const listId = `${uid}-dane`;

const personOptions = Object.entries(PERSON_TYPES).map(([value, label]) => ({ value: value as keyof typeof PERSON_TYPES, label }));
const idOptions = (Object.keys(ID_TYPES) as IdType[]).map((k) => ({ value: k, label: ID_TYPES[k].label }));
const regimeOptions = [{ value: '' as const, label: 'Sin definir' }, ...Object.entries(TAX_REGIMES).map(([value, label]) => ({ value: value as keyof typeof TAX_REGIMES, label }))];
const respKeys = Object.keys(FISCAL_RESPONSIBILITIES) as FiscalResponsibility[];

const dv = computed(() => dvLabel(draft.value.idType, draft.value.idNumber));
const cityName = computed(() => daneCityName(draft.value.cityCode));
const isNit = computed(() => draft.value.idType === 'NIT');

function toggleResp(k: FiscalResponsibility, on: boolean) {
  const set = new Set(draft.value.responsibilities);
  if (on) {
    set.add(k);
    if (k !== 'R-99-PN') set.delete('R-99-PN');
  } else set.delete(k);
  draft.value.responsibilities = respKeys.filter((r) => set.has(r));
}
const err = (f: string) => props.errors[f];
</script>

<template>
  <fieldset :disabled="disabled" class="grid gap-4 sm:grid-cols-2">
    <FormField label="Tipo de persona" :for="id('pt')">
      <Select :id="id('pt')" v-model="draft.personType" :options="personOptions" />
    </FormField>
    <FormField label="Tipo de documento" :for="id('idt')">
      <Select :id="id('idt')" v-model="draft.idType" :options="idOptions" />
    </FormField>
    <FormField
      :label="isNit ? 'NIT (sin dígito de verificación)' : 'Número de documento'"
      :for="id('idn')"
      :error="err('idNumber') ?? err('dv')"
      :hint="isNit ? (dv ? `Dígito de verificación calculado: ${dv.slice(1)}` : 'Escribe solo los dígitos; el DV se calcula solo.') : undefined"
      required
    >
      <Input
        :id="id('idn')"
        v-model="draft.idNumber"
        :inputmode="isNit ? 'numeric' : 'text'"
        maxlength="20"
        autocomplete="off"
        :invalid="!!(err('idNumber') ?? err('dv'))"
        :suffix="dv || undefined"
        :aria-describedby="err('idNumber') ? `${id('idn')}-error` : undefined"
      />
    </FormField>
    <FormField :label="draft.personType === 'JURIDICA' ? 'Razón social' : 'Nombre completo'" :for="id('name')" :error="err('name')" required>
      <Input :id="id('name')" v-model="draft.name" maxlength="200" :invalid="!!err('name')" autocomplete="organization" />
    </FormField>
    <FormField v-if="mode === 'merchant'" label="Nombre comercial" :for="id('trade')" :error="err('tradeName')" optional>
      <Input :id="id('trade')" v-model="draft.tradeName" maxlength="200" />
    </FormField>
    <FormField v-if="mode === 'merchant'" label="Régimen" :for="id('reg')" :error="err('regime')">
      <Select :id="id('reg')" v-model="draft.regime" :options="regimeOptions" />
    </FormField>
    <FormField :label="mode === 'merchant' ? 'Correo de facturación' : 'Correo para recibir la factura'" :for="id('email')" :error="err('email')" required>
      <Input :id="id('email')" v-model="draft.email" type="email" maxlength="200" :invalid="!!err('email')" autocomplete="email" />
    </FormField>
    <FormField label="Teléfono" :for="id('phone')" :error="err('phone')" optional>
      <Input :id="id('phone')" v-model="draft.phone" type="tel" maxlength="20" :invalid="!!err('phone')" />
    </FormField>
    <FormField label="Dirección" :for="id('addr')" :error="err('address')" :optional="mode === 'customer'" :required="mode === 'merchant'" class="sm:col-span-2">
      <Input :id="id('addr')" v-model="draft.address" maxlength="200" :invalid="!!err('address')" autocomplete="street-address" />
    </FormField>
    <FormField
      label="Municipio (código DANE)"
      :for="id('city')"
      :error="err('cityCode')"
      :hint="cityName ? `${cityName}` : 'Código de 5 dígitos: 2 del departamento y 3 del municipio. Ej.: 11001 Bogotá, 05001 Medellín.'"
      :optional="mode === 'customer'"
      :required="mode === 'merchant'"
    >
      <Input :id="id('city')" v-model="draft.cityCode" :list="listId" inputmode="numeric" maxlength="5" placeholder="11001" :invalid="!!err('cityCode')" autocomplete="off" />
      <datalist :id="listId">
        <option v-for="c in DANE_CITIES" :key="c.code" :value="c.code">{{ c.name }} ({{ c.department }})</option>
      </datalist>
    </FormField>
    <fieldset class="sm:col-span-2">
      <legend class="mb-1.5 text-[13px] font-medium text-fg">Responsabilidades fiscales (casilla 53 del RUT)</legend>
      <div class="grid gap-2 sm:grid-cols-2">
        <Checkbox v-for="k in respKeys" :key="k" :model-value="draft.responsibilities.includes(k)" @update:model-value="toggleResp(k, $event)">
          <span class="font-mono text-xs text-fg-muted">{{ k }}</span> {{ FISCAL_RESPONSIBILITIES[k] }}
        </Checkbox>
      </div>
      <p v-if="err('responsibilities')" class="mt-1 text-xs text-danger" role="alert">{{ err('responsibilities') }}</p>
    </fieldset>
  </fieldset>
</template>
