<script setup lang="ts">
import { PAYMENT_METHODS_OUT, type PaymentMethodOut } from '@vendeya/shared';
import { ref, useId } from 'vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import AccountPicker from '@/modules/accounting/components/AccountPicker.vue';
import { METHOD_OUT_LABELS } from '../api';

/**
 * De dónde sale el dinero: un medio (usa la cuenta configurada en Contabilidad › Reglas › Recaudo) o una
 * cuenta específica de caja, banco o billetera (auxiliar 11…).
 */
const method = defineModel<PaymentMethodOut>('method', { default: 'CASH' });
const accountId = defineModel<string | null>('accountId', { default: null });
withDefaults(defineProps<{ label?: string; idPrefix?: string }>(), { label: '¿De dónde sale el dinero?' });
const uid = useId();
const specific = ref(!!accountId.value);
const options = PAYMENT_METHODS_OUT.map((m) => ({ value: m, label: METHOD_OUT_LABELS[m] }));

function toggle() {
  specific.value = !specific.value;
  if (!specific.value) accountId.value = null;
}
</script>

<template>
  <div class="space-y-2">
    <FormField v-if="!specific" :label="label" :for="`${idPrefix ?? uid}-method`">
      <Select :id="`${idPrefix ?? uid}-method`" v-model="method" :options="options" />
    </FormField>
    <FormField v-else label="Cuenta de caja, banco o billetera" :for="`${idPrefix ?? uid}-account`">
      <AccountPicker :id="`${idPrefix ?? uid}-account`" v-model="accountId" prefix="11" aria-label="Cuenta de caja, banco o billetera" />
    </FormField>
    <button type="button" class="text-xs font-medium text-primary hover:underline" @click="toggle">
      {{ specific ? 'Elegir por medio de pago' : 'Elegir una cuenta específica (banco o billetera)' }}
    </button>
  </div>
</template>
