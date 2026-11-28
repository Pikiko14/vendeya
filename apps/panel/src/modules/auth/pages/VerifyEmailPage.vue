<script setup lang="ts">
import { CheckCircle2, XCircle } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import Button from '@/components/ui/Button.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/stores/auth';
import { authApi } from '../api';

const route = useRoute();
const auth = useAuthStore();
const state = ref<'loading' | 'ok' | 'error'>('loading');
const message = ref('');

onMounted(async () => {
  const token = typeof route.query.token === 'string' ? route.query.token : '';
  if (!token) {
    state.value = 'error';
    message.value = 'El enlace de verificación no es válido.';
    return;
  }
  try {
    await authApi.verifyEmail(token);
    state.value = 'ok';
    if (auth.isAuthenticated) await auth.loadMe().catch(() => undefined);
  } catch (e) {
    state.value = 'error';
    message.value = errorMessage(e);
  }
});
</script>

<template>
  <div class="text-center">
    <div v-if="state === 'loading'" class="py-10"><Spinner label="Verificando tu correo…" /></div>
    <template v-else-if="state === 'ok'">
      <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-success/10 text-success">
        <CheckCircle2 class="h-6 w-6" />
      </div>
      <h1 class="text-xl font-semibold text-fg">¡Correo verificado!</h1>
      <p class="mt-2 text-sm text-fg-muted">Gracias. Ya tienes acceso a todas las funciones de tu cuenta.</p>
      <Button :to="auth.isAuthenticated ? '/' : '/login'" block class="mt-6">{{ auth.isAuthenticated ? 'Ir al panel' : 'Iniciar sesión' }}</Button>
    </template>
    <template v-else>
      <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger/10 text-danger">
        <XCircle class="h-6 w-6" />
      </div>
      <h1 class="text-xl font-semibold text-fg">No pudimos verificar tu correo</h1>
      <p class="mt-2 text-sm text-fg-muted">{{ message }} Puedes pedir un nuevo enlace desde el panel.</p>
      <Button :to="auth.isAuthenticated ? '/' : '/login'" variant="outline" block class="mt-6">Continuar</Button>
    </template>
  </div>
</template>
