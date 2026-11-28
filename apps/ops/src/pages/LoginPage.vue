<script setup lang="ts">
import { Loader2, LogIn, WifiOff } from 'lucide-vue-next';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';
import { useDataStore } from '@/stores/data';
import { useSyncStore } from '@/stores/sync';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const base = import.meta.env.BASE_URL;

const email = ref(auth.profile?.email ?? '');
const password = ref('');
const code = ref('');
const mfaToken = ref<string | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function afterLogin() {
  password.value = '';
  const data = useDataStore();
  if (!data.loaded) await data.loadFromDb();
  void useSyncStore().sync({ forceData: true });
  const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') && !route.query.redirect.startsWith('//') ? route.query.redirect : '/';
  await router.replace(redirect);
}

async function submit() {
  error.value = null;
  loading.value = true;
  try {
    if (mfaToken.value) {
      await auth.verifyMfa(mfaToken.value, code.value.trim());
      return afterLogin();
    }
    const r = await auth.login(email.value.trim(), password.value);
    if (!r.ok) {
      mfaToken.value = r.mfaToken;
      return;
    }
    await afterLogin();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-dvh flex-col justify-center px-6 py-10">
    <div class="mx-auto w-full max-w-sm">
      <img :src="base + 'favicon.svg'" alt="" class="mb-6 h-14 w-14" />
      <h1 class="text-2xl font-bold">VendeYa Ops</h1>
      <p class="mb-8 text-fg-muted">Preventa en ruta y bodega, también sin señal.</p>

      <p v-if="!isOnline" class="mb-4 flex items-center gap-2 rounded-xl bg-warning/15 p-3 text-sm font-medium text-warning" role="status">
        <WifiOff class="h-4 w-4 shrink-0" /> Sin conexión. Para ingresar la primera vez necesitas internet.
      </p>

      <form class="space-y-4" @submit.prevent="submit">
        <template v-if="!mfaToken">
          <div>
            <label class="label" for="email">Correo</label>
            <input id="email" v-model="email" class="input" type="email" autocomplete="username" inputmode="email" required />
          </div>
          <div>
            <label class="label" for="password">Contraseña</label>
            <input id="password" v-model="password" class="input" type="password" autocomplete="current-password" required />
          </div>
        </template>
        <div v-else>
          <label class="label" for="code">Código de verificación (MFA)</label>
          <input id="code" v-model="code" class="input text-center text-2xl tracking-[0.4em]" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required />
          <p class="mt-2 text-sm text-fg-muted">Escribe el código de tu app autenticadora o un código de respaldo.</p>
        </div>
        <p v-if="error" class="rounded-xl bg-danger/10 p-3 text-sm font-medium text-danger" role="alert">{{ error }}</p>
        <button class="btn-primary w-full" :disabled="loading || !isOnline">
          <Loader2 v-if="loading" class="h-5 w-5 animate-spin" />
          <LogIn v-else class="h-5 w-5" />
          {{ mfaToken ? 'Verificar' : 'Ingresar' }}
        </button>
      </form>
    </div>
  </div>
</template>
