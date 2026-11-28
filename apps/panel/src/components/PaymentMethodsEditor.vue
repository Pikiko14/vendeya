<script setup lang="ts">
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethodCode } from '@vendeya/shared';
import { Banknote, CreditCard, Landmark, Lock, Smartphone, Zap } from 'lucide-vue-next';
import type { Component } from 'vue';
import type { PaymentMethod } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import FormField from './ui/FormField.vue';
import Input from './ui/Input.vue';
import Switch from './ui/Switch.vue';
import Textarea from './ui/Textarea.vue';

const model = defineModel<PaymentMethod[]>({ required: true });
defineProps<{ disabled?: boolean }>();
const auth = useAuthStore();
const ui = useUiStore();

const META: Record<PaymentMethodCode, { icon: Component; description: string; keyLabel?: string; keyPlaceholder?: string }> = {
  BRE_B: { icon: Zap, description: 'Pagos inmediatos entre bancos con tu llave Bre-B.', keyLabel: 'Llave Bre-B', keyPlaceholder: '@minegocio o celular' },
  NEQUI: { icon: Smartphone, description: 'Recibe pagos a tu celular Nequi.', keyLabel: 'Número Nequi', keyPlaceholder: '300 123 4567' },
  DAVIPLATA: { icon: Smartphone, description: 'Recibe pagos a tu Daviplata.', keyLabel: 'Número Daviplata', keyPlaceholder: '300 123 4567' },
  TRANSFER: { icon: Landmark, description: 'Transferencia a tu cuenta bancaria.', keyLabel: 'Banco, tipo y número de cuenta', keyPlaceholder: 'Bancolombia ahorros 123-456789-00' },
  CASH_ON_DELIVERY: { icon: Banknote, description: 'El cliente paga en efectivo al recibir.' },
  ONLINE: { icon: CreditCard, description: 'Tarjetas, PSE y más con Wompi o ePayco.' },
};

function get(code: PaymentMethodCode): PaymentMethod {
  return model.value.find((m) => m.code === code) ?? { code, enabled: false };
}

function patch(code: PaymentMethodCode, changes: Partial<PaymentMethod>) {
  const exists = model.value.some((m) => m.code === code);
  model.value = exists ? model.value.map((m) => (m.code === code ? { ...m, ...changes } : m)) : [...model.value, { code, enabled: false, ...changes }];
}

const locked = (code: PaymentMethodCode) => code === 'ONLINE' && !auth.can('onlinePayments');
</script>

<template>
  <ul class="space-y-3">
    <li v-for="code in PAYMENT_METHODS" :key="code" :class="cn('rounded-xl border bg-surface p-4 transition-colors', get(code).enabled ? 'border-primary/40' : 'border-border')">
      <div class="flex items-start gap-3">
        <span :class="cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', get(code).enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-fg-muted')">
          <component :is="META[code].icon" class="h-4 w-4" aria-hidden="true" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-2 font-medium text-fg">
            {{ PAYMENT_METHOD_LABELS[code] }}
            <Lock v-if="locked(code)" class="h-3.5 w-3.5 text-fg-muted" aria-label="Requiere plan Pro" />
          </p>
          <p class="text-sm text-fg-muted">{{ META[code].description }}</p>
          <p v-if="locked(code)" class="mt-1 text-sm">
            <span class="text-fg-muted">Disponible desde el plan Pro.</span>
            <button type="button" class="ml-1 font-medium text-primary hover:underline" @click="ui.showUpgrade({ feature: 'onlinePayments' })">Mejora tu plan</button>
          </p>
        </div>
        <Switch
          :id="`pm-${code}`"
          :model-value="get(code).enabled"
          :disabled="disabled || locked(code)"
          :label="`Activar ${PAYMENT_METHOD_LABELS[code]}`" hide-label
          @update:model-value="patch(code, { enabled: $event })"
        />
      </div>
      <div v-if="get(code).enabled && META[code].keyLabel" class="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <FormField label="Titular" :for="`pm-${code}-name`">
          <Input :id="`pm-${code}-name`" :model-value="get(code).accountName" maxlength="80" :disabled="disabled" placeholder="Nombre del titular" @update:model-value="patch(code, { accountName: String($event ?? '') })" />
        </FormField>
        <FormField :label="META[code].keyLabel" :for="`pm-${code}-key`">
          <Input :id="`pm-${code}-key`" :model-value="get(code).accountKey" maxlength="80" :disabled="disabled" :placeholder="META[code].keyPlaceholder" @update:model-value="patch(code, { accountKey: String($event ?? '') })" />
        </FormField>
        <FormField label="Instrucciones para el cliente" :for="`pm-${code}-ins`" class="sm:col-span-2" optional>
          <Textarea :id="`pm-${code}-ins`" :model-value="get(code).instructions" maxlength="300" :rows="2" :disabled="disabled" placeholder="Ej.: envía el comprobante por WhatsApp" @update:model-value="patch(code, { instructions: $event ?? '' })" />
        </FormField>
      </div>
      <div v-else-if="get(code).enabled && code === 'CASH_ON_DELIVERY'" class="mt-4 border-t border-border pt-4">
        <FormField label="Instrucciones para el cliente" :for="`pm-${code}-ins`" optional>
          <Textarea :id="`pm-${code}-ins`" :model-value="get(code).instructions" maxlength="300" :rows="2" :disabled="disabled" placeholder="Ej.: ten el valor exacto, el domiciliario no lleva cambio" @update:model-value="patch(code, { instructions: $event ?? '' })" />
        </FormField>
      </div>
    </li>
  </ul>
</template>
