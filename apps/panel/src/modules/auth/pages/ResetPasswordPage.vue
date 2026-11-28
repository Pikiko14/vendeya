<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { CheckCircle2 } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { z } from 'zod';
import PasswordStrength from '@/components/PasswordStrength.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import { errorMessage } from '@/lib/errors';
import { passwordSchema } from '@/lib/validation';
import { authApi } from '../api';

const route = useRoute();
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''));
const done = ref(false);
const formError = ref<string | null>(null);

const { defineField, errors, handleSubmit, isSubmitting } = useForm({
  validationSchema: toTypedSchema(
    z
      .object({ password: passwordSchema, confirm: z.string({ required_error: 'Confirma la contraseña' }) })
      .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden' }),
  ),
});
const [password, passwordAttrs] = defineField('password', { validateOnModelUpdate: false });
const [confirmPwd, confirmAttrs] = defineField('confirm', { validateOnModelUpdate: false });

const onSubmit = handleSubmit(async (v) => {
  formError.value = null;
  try {
    await authApi.resetPassword(token.value, v.password);
    done.value = true;
  } catch (e) {
    formError.value = errorMessage(e);
  }
});
</script>

<template>
  <div>
    <template v-if="!token">
      <Alert variant="danger" title="Enlace inválido">El enlace para restablecer la contraseña no es válido. Solicita uno nuevo.</Alert>
      <Button to="/olvide-contrasena" block class="mt-4">Solicitar enlace</Button>
    </template>
    <template v-else-if="!done">
      <h1 class="text-2xl font-semibold tracking-tight text-fg">Crea una nueva contraseña</h1>
      <p class="mt-1.5 text-sm text-fg-muted">Por seguridad, cerraremos tus otras sesiones abiertas.</p>
      <Alert v-if="formError" variant="danger" class="mt-6">{{ formError }}</Alert>
      <form class="mt-6 space-y-4" novalidate @submit="onSubmit">
        <FormField label="Nueva contraseña" for="password" :error="errors.password" hint="Mínimo 10 caracteres, con letras y números.">
          <Input id="password" v-model="password" v-bind="passwordAttrs" type="password" autocomplete="new-password" :invalid="!!errors.password" autofocus />
        </FormField>
        <PasswordStrength :value="password" />
        <FormField label="Confirmar contraseña" for="confirm" :error="errors.confirm">
          <Input id="confirm" v-model="confirmPwd" v-bind="confirmAttrs" type="password" autocomplete="new-password" :invalid="!!errors.confirm" />
        </FormField>
        <Button type="submit" block size="lg" :loading="isSubmitting">Guardar contraseña</Button>
      </form>
    </template>
    <div v-else class="text-center">
      <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-success/10 text-success">
        <CheckCircle2 class="h-6 w-6" />
      </div>
      <h1 class="text-xl font-semibold text-fg">Contraseña actualizada</h1>
      <p class="mt-2 text-sm text-fg-muted">Ya puedes iniciar sesión con tu nueva contraseña.</p>
      <Button to="/login" block class="mt-6">Iniciar sesión</Button>
    </div>
  </div>
</template>
