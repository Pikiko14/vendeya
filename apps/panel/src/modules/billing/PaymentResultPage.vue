<script setup lang="ts">
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import Logo from '@/components/Logo.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/stores/auth';
import { billingApi } from './api';

/**
 * Regreso desde Wompi (redirect-url): Wompi agrega ?id=<transacción>. El backend consulta la transacción
 * en Wompi y activa el plan si está aprobada; mientras siga pendiente, se reintenta unas veces.
 */
const route = useRoute();
const auth = useAuthStore();
const txId = computed(() => (typeof route.query.id === 'string' && /^[A-Za-z0-9-]{4,80}$/.test(route.query.id) ? route.query.id : ''));
const state = ref<'checking' | 'approved' | 'pending' | 'declined' | 'error'>('checking');
const error = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
let attempts = 0;

async function check() {
  if (!txId.value) {
    state.value = 'error';
    error.value = 'No recibimos el número de la transacción.';
    return;
  }
  state.value = 'checking';
  try {
    const r = await billingApi.verifyPayment(txId.value);
    if (r.status === 'APPROVED' && r.applied) {
      await auth.loadMe();
      state.value = 'approved';
    } else if (r.status === 'APPROVED') {
      state.value = 'error';
      error.value = 'El pago fue aprobado pero no coincide con la factura. Escríbenos y lo revisamos.';
    } else if (r.status === 'PENDING') {
      state.value = 'pending';
      if (++attempts < 6) timer = setTimeout(check, 5000);
    } else {
      state.value = 'declined';
    }
  } catch (e) {
    state.value = 'error';
    error.value = errorMessage(e);
  }
}

onMounted(check);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-bg p-6">
    <div class="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-pop">
      <div class="flex justify-start"><Logo /></div>

      <template v-if="state === 'checking'">
        <RefreshCw class="mx-auto mt-6 h-10 w-10 animate-spin text-primary" aria-hidden="true" />
        <h1 class="mt-3 text-lg font-semibold text-fg">Confirmando tu pago…</h1>
        <p class="mt-1 text-sm text-fg-muted">Estamos consultando la transacción con Wompi.</p>
      </template>

      <template v-else-if="state === 'approved'">
        <CheckCircle2 class="mx-auto mt-6 h-12 w-12 text-success" aria-hidden="true" />
        <h1 class="mt-3 text-lg font-semibold text-fg">Pago aprobado</h1>
        <p class="mt-1 text-sm text-fg-muted">Tu plan ya está activo: {{ auth.plan?.name }}.</p>
      </template>

      <template v-else-if="state === 'pending'">
        <Clock class="mx-auto mt-6 h-12 w-12 text-warning" aria-hidden="true" />
        <h1 class="mt-3 text-lg font-semibold text-fg">Pago en proceso</h1>
        <p class="mt-1 text-sm text-fg-muted">Algunos medios (como PSE) tardan unos minutos. Activaremos tu plan apenas Wompi lo confirme.</p>
        <Button block variant="outline" class="mt-4" @click="check"><RefreshCw class="h-4 w-4" /> Volver a consultar</Button>
      </template>

      <template v-else-if="state === 'declined'">
        <XCircle class="mx-auto mt-6 h-12 w-12 text-danger" aria-hidden="true" />
        <h1 class="mt-3 text-lg font-semibold text-fg">Pago no aprobado</h1>
        <p class="mt-1 text-sm text-fg-muted">No se hizo ningún cobro. Puedes intentarlo de nuevo con otro medio de pago.</p>
      </template>

      <Alert v-else variant="danger" class="mt-6 text-left">{{ error }}</Alert>

      <Button block class="mt-5" :to="{ name: 'settings-plan' }">Ver mi plan</Button>
    </div>
  </div>
</template>
