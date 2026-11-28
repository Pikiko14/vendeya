<script setup lang="ts">
import { BUSINESS_TYPES } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { useForm } from 'vee-validate';
import { z } from 'zod';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import type { Merchant } from '@/lib/types';
import { cn } from '@/lib/utils';
import { BUSINESS_TYPE_LABELS } from '@/lib/validation';
import type { MerchantPatch } from '../../settings/api';
import StepShell from './StepShell.vue';

const props = defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: [patch: MerchantPatch]; back: [] }>();

const schema = z.object({
  name: z.string().trim().min(2, 'Escribe el nombre del negocio').max(80),
  legalIdType: z.enum(['NIT', 'CC']),
  legalId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9.-]{5,20}$/.test(v), 'Número inválido: solo dígitos, puntos y guion'),
  businessType: z.string(),
});

const { defineField, errors, handleSubmit } = useForm({
  validationSchema: toTypedSchema(schema),
  initialValues: {
    name: props.merchant.name,
    legalIdType: props.merchant.legalIdType ?? 'NIT',
    legalId: props.merchant.legalId ?? '',
    businessType: props.merchant.businessType ?? 'RETAIL',
  },
});
const [name, nameAttrs] = defineField('name', { validateOnModelUpdate: false });
const [legalIdType] = defineField('legalIdType');
const [legalId, legalIdAttrs] = defineField('legalId', { validateOnModelUpdate: false });
const [businessType] = defineField('businessType');

const typeOptions = BUSINESS_TYPES.map((t) => ({ value: t as string, label: BUSINESS_TYPE_LABELS[t] ?? t }));

const onSubmit = handleSubmit((v) =>
  emit('next', {
    name: v.name,
    legalIdType: v.legalIdType,
    businessType: v.businessType,
    ...(v.legalId ? { legalId: v.legalId } : {}),
  }),
);
</script>

<template>
  <StepShell title="Cuéntanos de tu negocio" description="Estos datos aparecen en tus recibos y en tu catálogo." :saving="saving" @submit="onSubmit">
    <div class="space-y-5">
      <FormField label="Nombre del negocio" for="ob-name" :error="errors.name" required>
        <Input id="ob-name" v-model="name" v-bind="nameAttrs" maxlength="80" :invalid="!!errors.name" autofocus />
      </FormField>
      <fieldset>
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Documento</legend>
        <div class="flex flex-col gap-3 sm:flex-row">
          <div class="inline-flex shrink-0 rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Tipo de documento">
            <button
              v-for="t in [{ v: 'NIT', l: 'NIT' }, { v: 'CC', l: 'Cédula' }] as const"
              :key="t.v"
              type="button"
              role="radio"
              :aria-checked="legalIdType === t.v"
              :class="cn('rounded-md px-4 py-1.5 text-sm font-medium', legalIdType === t.v ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')"
              @click="legalIdType = t.v"
            >
              {{ t.l }}
            </button>
          </div>
          <div class="flex-1">
            <Input
              id="ob-legal"
              v-model="legalId"
              v-bind="legalIdAttrs"
              inputmode="numeric"
              :placeholder="legalIdType === 'NIT' ? '900.123.456-7' : '1.020.304.050'"
              :aria-label="legalIdType === 'NIT' ? 'Número de NIT' : 'Número de cédula'"
              :invalid="!!errors.legalId"
            />
            <p v-if="errors.legalId" class="mt-1 text-xs text-danger" role="alert">{{ errors.legalId }}</p>
            <p v-else class="mt-1 text-xs text-fg-muted">Opcional por ahora. Lo necesitarás para facturar.</p>
          </div>
        </div>
      </fieldset>
      <FormField label="Tipo de negocio" for="ob-type">
        <Select id="ob-type" v-model="businessType" :options="typeOptions" />
      </FormField>
    </div>
  </StepShell>
</template>
