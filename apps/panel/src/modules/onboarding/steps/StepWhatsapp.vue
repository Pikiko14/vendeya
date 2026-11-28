<script setup lang="ts">
import { BadgeCheck, Link2, MessageCircle, QrCode } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import type { Merchant } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import type { MerchantPatch } from '../../settings/api';
import StepShell from './StepShell.vue';

const props = defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: [patch?: MerchantPatch]; back: [] }>();
const auth = useAuthStore();

const phone = ref(props.merchant.whatsappPhone ?? props.merchant.phone ?? '');
const phoneError = ref<string | null>(null);

const options = [
  { code: ['FREE'], icon: Link2, title: 'Link de WhatsApp', plan: 'Gratis', text: 'Tus clientes te escriben a tu WhatsApp con el pedido listo desde el catálogo.' },
  { code: ['ENTREPRENEUR'], icon: QrCode, title: 'Conexión por QR', plan: 'Emprendedor', text: 'Conecta tu número escaneando un código QR y atiende desde el Chat Center con asistente de ventas.' },
  {
    code: ['PRO', 'DISTRIBUTOR'],
    icon: BadgeCheck,
    title: 'WhatsApp Cloud API oficial',
    plan: 'Pro y Distribuidor',
    text: 'La conexión oficial de Meta: estable, multi-agente y con campañas. Requiere verificar tu empresa en Meta.',
  },
];
const isCurrent = (codes: string[]) => !!auth.plan && codes.includes(auth.plan.code);
const current = computed(() => options.find((o) => isCurrent(o.code)));

function patch(): MerchantPatch | null {
  const v = phone.value.trim();
  if (v && !/^\+?[0-9 ()-]{7,20}$/.test(v)) {
    phoneError.value = 'Número inválido';
    return null;
  }
  phoneError.value = null;
  return v ? { whatsappPhone: v } : {};
}

function finish() {
  const p = patch();
  if (p) emit('next', p);
}
</script>

<template>
  <StepShell
    title="Conecta tu WhatsApp"
    description="Vende y atiende por el canal que más usan tus clientes."
    :saving="saving"
    show-back
    next-label="Guardar y terminar"
    skip-label="Lo haré después"
    @submit="finish"
    @skip="emit('next')"
    @back="emit('back')"
  >
    <div class="space-y-6">
      <FormField label="Número de WhatsApp del negocio" for="ob-wa" :error="phoneError" hint="Se usa para el botón de WhatsApp de tu catálogo.">
        <Input id="ob-wa" v-model="phone" type="tel" inputmode="tel" placeholder="300 123 4567" :invalid="!!phoneError">
          <template #leading><MessageCircle class="ml-3 h-4 w-4 text-success" aria-hidden="true" /></template>
        </Input>
      </FormField>

      <div>
        <p class="mb-2 text-[13px] font-medium text-fg">Formas de conectar según tu plan</p>
        <ul class="grid gap-3 md:grid-cols-3">
          <li v-for="o in options" :key="o.title" :class="cn('rounded-xl border p-4', isCurrent(o.code) ? 'border-primary bg-primary/5' : 'border-border')">
            <component :is="o.icon" :class="cn('h-5 w-5', isCurrent(o.code) ? 'text-primary' : 'text-fg-muted')" aria-hidden="true" />
            <p class="mt-2 font-medium text-fg">{{ o.title }}</p>
            <p class="text-xs font-medium text-fg-muted">Plan {{ o.plan }}</p>
            <p class="mt-2 text-sm text-fg-muted">{{ o.text }}</p>
            <p v-if="isCurrent(o.code)" class="mt-2 text-xs font-medium text-primary">Incluido en tu plan</p>
          </li>
        </ul>
      </div>
      <p class="text-sm text-fg-muted">
        {{
          current?.code.includes('FREE')
            ? 'Con tu plan actual, el catálogo enviará los pedidos a tu WhatsApp con un enlace. Podrás conectar el Chat Center al mejorar tu plan.'
            : 'Podrás completar la conexión desde la sección WhatsApp del panel cuando quieras.'
        }}
      </p>
    </div>
  </StepShell>
</template>
