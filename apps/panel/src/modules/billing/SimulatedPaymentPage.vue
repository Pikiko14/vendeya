<script setup lang="ts">
import { CheckCircle2, CreditCard, ShieldCheck } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Logo from '@/components/Logo.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { billingApi } from './api';

/** Pasarela simulada (solo desarrollo): aprueba el pago de una factura de suscripción. */
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const ref_ = computed(() => (typeof route.query.ref === 'string' && /^VYSUB-[a-z0-9-]{4,40}$/.test(route.query.ref) ? route.query.ref : ''));
const state = ref<'idle' | 'paying' | 'done' | 'error'>('idle');
const error = ref('');

async function payNow() {
  state.value = 'paying';
  try {
    await billingApi.simulatePayment(ref_.value);
    await auth.loadMe();
    state.value = 'done';
    toast.success('¡Pago aprobado!', `Ahora estás en el plan ${auth.plan?.name ?? ''}.`);
  } catch (e) {
    state.value = 'error';
    error.value = errorMessage(e);
  }
}
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-bg p-6">
    <div class="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-pop">
      <Logo />
      <template v-if="!ref_">
        <Alert variant="danger" class="mt-6">El enlace de pago no es válido.</Alert>
        <Button block class="mt-4" :to="{ name: 'settings-plan' }">Volver a mi plan</Button>
      </template>
      <template v-else-if="state !== 'done'">
        <h1 class="mt-6 flex items-center gap-2 text-lg font-semibold text-fg"><CreditCard class="h-5 w-5" aria-hidden="true" /> Pasarela de pagos (simulada)</h1>
        <p class="mt-1 text-sm text-fg-muted">Referencia <span class="font-mono text-xs">{{ ref_ }}</span></p>
        <Alert variant="info" class="mt-4">Entorno de pruebas: no se realiza ningún cobro real. En producción aquí verías la pasarela colombiana (PSE, tarjeta, Nequi).</Alert>
        <Alert v-if="state === 'error'" variant="danger" class="mt-3">{{ error }}</Alert>
        <Button block size="lg" class="mt-5" :loading="state === 'paying'" @click="payNow"><ShieldCheck class="h-4 w-4" /> Pagar (simulado)</Button>
        <Button block variant="ghost" class="mt-2" :to="{ name: 'settings-plan' }">Cancelar</Button>
      </template>
      <div v-else class="mt-6 text-center">
        <CheckCircle2 class="mx-auto h-12 w-12 text-success" aria-hidden="true" />
        <h1 class="mt-3 text-lg font-semibold text-fg">Pago aprobado</h1>
        <p class="mt-1 text-sm text-fg-muted">Tu plan ya está activo: {{ auth.plan?.name }}.</p>
        <Button block class="mt-5" @click="router.replace({ name: 'settings-plan' })">Ver mi plan</Button>
      </div>
    </div>
  </div>
</template>
