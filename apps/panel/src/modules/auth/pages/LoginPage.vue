<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { ArrowLeft, KeyRound } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { z } from 'zod';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import { toApiError } from '@/lib/errors';
import { emailSchema, otpSchema } from '@/lib/validation';
import { safeRedirect } from '@/router/guards';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();

const mfaToken = ref<string | null>(null);
const formError = ref<string | null>(null);
const locked = ref(false);

const loginForm = useForm({
  validationSchema: toTypedSchema(z.object({ email: emailSchema, password: z.string({ required_error: 'Escribe tu contraseña' }).min(1, 'Escribe tu contraseña') })),
});
const [email, emailAttrs] = loginForm.defineField('email', { validateOnModelUpdate: false });
const [password, passwordAttrs] = loginForm.defineField('password', { validateOnModelUpdate: false });

const mfaForm = useForm({ validationSchema: toTypedSchema(z.object({ code: otpSchema })) });
const [code, codeAttrs] = mfaForm.defineField('code', { validateOnModelUpdate: false });

function goNext() {
  const target = safeRedirect(route.query.redirect);
  if (!auth.currentMerchantId && auth.user?.isPlatformAdmin && target === '/') return void router.replace({ name: 'platform' });
  void router.replace(target);
}

function handleError(e: unknown) {
  const err = toApiError(e);
  locked.value = err.code === 'ACCOUNT_LOCKED';
  formError.value = err.messages.join('. ');
}

const onLogin = loginForm.handleSubmit(async (v) => {
  formError.value = null;
  locked.value = false;
  try {
    const r = await auth.login(v.email, v.password);
    if (r.ok) goNext();
    else mfaToken.value = r.mfaToken;
  } catch (e) {
    handleError(e);
  }
});

const onMfa = mfaForm.handleSubmit(async (v) => {
  formError.value = null;
  try {
    await auth.verifyMfa(mfaToken.value!, v.code);
    goNext();
  } catch (e) {
    handleError(e);
  }
});

function backToLogin() {
  mfaToken.value = null;
  formError.value = null;
  mfaForm.resetForm();
}
</script>

<template>
  <div v-if="!mfaToken">
    <h1 class="text-2xl font-semibold tracking-tight text-fg">Inicia sesión</h1>
    <p class="mt-1.5 text-sm text-fg-muted">
      ¿No tienes cuenta?
      <RouterLink to="/registro" class="font-medium text-primary hover:underline">Crea tu tienda gratis</RouterLink>
    </p>

    <Alert v-if="formError" :variant="locked ? 'warning' : 'danger'" :title="locked ? 'Cuenta bloqueada temporalmente' : undefined" class="mt-6">
      {{ formError }}
      <template v-if="locked">
        <RouterLink to="/olvide-contrasena" class="mt-1 block font-medium text-primary hover:underline">Recuperar contraseña</RouterLink>
      </template>
    </Alert>

    <form class="mt-6 space-y-4" novalidate @submit="onLogin">
      <FormField label="Correo electrónico" for="email" :error="loginForm.errors.value.email">
        <Input id="email" v-model="email" v-bind="emailAttrs" type="email" autocomplete="email" inputmode="email" placeholder="tu@negocio.co" :invalid="!!loginForm.errors.value.email" autofocus />
      </FormField>
      <FormField label="Contraseña" for="password" :error="loginForm.errors.value.password">
        <template #label-extra>
          <RouterLink to="/olvide-contrasena" class="text-xs font-medium text-primary hover:underline">¿La olvidaste?</RouterLink>
        </template>
        <Input id="password" v-model="password" v-bind="passwordAttrs" type="password" autocomplete="current-password" :invalid="!!loginForm.errors.value.password" />
      </FormField>
      <Button type="submit" block size="lg" :loading="loginForm.isSubmitting.value">Entrar</Button>
    </form>
  </div>

  <div v-else>
    <div class="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
      <KeyRound class="h-5 w-5" />
    </div>
    <h1 class="text-2xl font-semibold tracking-tight text-fg">Verificación en dos pasos</h1>
    <p class="mt-1.5 text-sm text-fg-muted">Escribe el código de 6 dígitos de tu aplicación de autenticación.</p>

    <Alert v-if="formError" variant="danger" class="mt-6">{{ formError }}</Alert>

    <form class="mt-6 space-y-4" novalidate @submit="onMfa">
      <FormField label="Código" for="otp" :error="mfaForm.errors.value.code">
        <Input
          id="otp"
          v-model="code"
          v-bind="codeAttrs"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          placeholder="000000"
          class="h-12 [&_input]:text-center [&_input]:text-lg [&_input]:tracking-[0.5em]"
          :invalid="!!mfaForm.errors.value.code"
          autofocus
        />
      </FormField>
      <Button type="submit" block size="lg" :loading="mfaForm.isSubmitting.value">Verificar</Button>
      <Button variant="ghost" block @click="backToLogin"><ArrowLeft class="h-4 w-4" /> Volver</Button>
    </form>
  </div>
</template>
