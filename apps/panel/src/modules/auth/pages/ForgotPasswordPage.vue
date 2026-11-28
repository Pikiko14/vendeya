<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { ArrowLeft, MailCheck } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { ref } from 'vue';
import { z } from 'zod';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import { errorMessage } from '@/lib/errors';
import { emailSchema } from '@/lib/validation';
import { authApi } from '../api';

const sent = ref<string | null>(null);
const formError = ref<string | null>(null);
const { defineField, errors, handleSubmit, isSubmitting } = useForm({ validationSchema: toTypedSchema(z.object({ email: emailSchema })) });
const [email, emailAttrs] = defineField('email', { validateOnModelUpdate: false });

const onSubmit = handleSubmit(async (v) => {
  formError.value = null;
  try {
    const r = await authApi.forgotPassword(v.email);
    sent.value = r.message;
  } catch (e) {
    formError.value = errorMessage(e);
  }
});
</script>

<template>
  <div>
    <RouterLink to="/login" class="mb-6 inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
      <ArrowLeft class="h-4 w-4" /> Volver a iniciar sesión
    </RouterLink>
    <template v-if="!sent">
      <h1 class="text-2xl font-semibold tracking-tight text-fg">¿Olvidaste tu contraseña?</h1>
      <p class="mt-1.5 text-sm text-fg-muted">Te enviaremos un enlace para crear una nueva. El enlace vence pronto y sirve una sola vez.</p>
      <Alert v-if="formError" variant="danger" class="mt-6">{{ formError }}</Alert>
      <form class="mt-6 space-y-4" novalidate @submit="onSubmit">
        <FormField label="Correo electrónico" for="email" :error="errors.email">
          <Input id="email" v-model="email" v-bind="emailAttrs" type="email" autocomplete="email" :invalid="!!errors.email" autofocus />
        </FormField>
        <Button type="submit" block size="lg" :loading="isSubmitting">Enviar enlace</Button>
      </form>
    </template>
    <div v-else class="text-center">
      <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-success/10 text-success">
        <MailCheck class="h-6 w-6" />
      </div>
      <h1 class="text-xl font-semibold text-fg">Revisa tu correo</h1>
      <p class="mt-2 text-sm text-fg-muted">{{ sent }}</p>
    </div>
  </div>
</template>
