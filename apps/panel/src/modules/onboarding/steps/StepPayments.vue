<script setup lang="ts">
import { ref } from 'vue';
import PaymentMethodsEditor from '@/components/PaymentMethodsEditor.vue';
import Alert from '@/components/ui/Alert.vue';
import { notifyError } from '@/lib/notify';
import type { Merchant, PaymentMethod } from '@/lib/types';
import { paymentMethodsError } from '@/lib/validation';
import { toast } from '@/stores/toast';
import { merchantApi } from '../../settings/api';
import StepShell from './StepShell.vue';

const props = defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: []; back: [] }>();

const methods = ref<PaymentMethod[]>(props.merchant.paymentMethods?.length ? [...props.merchant.paymentMethods] : [{ code: 'CASH_ON_DELIVERY', enabled: true }]);
const error = ref<string | null>(null);
const busy = ref(false);

async function submit() {
  error.value = paymentMethodsError(methods.value);
  if (error.value) {
    toast.error(error.value);
    return;
  }
  busy.value = true;
  try {
    await merchantApi.setPaymentMethods(methods.value);
    emit('next');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los métodos de pago');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <StepShell
    title="¿Cómo te pagan tus clientes?"
    description="Activa los métodos que aceptas. Los datos de cuenta se muestran al comprador al confirmar su pedido."
    :saving="saving || busy"
    show-back
    @submit="submit"
    @back="emit('back')"
  >
    <Alert v-if="error" variant="danger" class="mb-4">{{ error }}</Alert>
    <PaymentMethodsEditor v-model="methods" />
  </StepShell>
</template>
