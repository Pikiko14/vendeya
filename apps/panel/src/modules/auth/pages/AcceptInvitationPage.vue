<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { Users } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { z } from 'zod';
import PasswordStrength from '@/components/PasswordStrength.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import { errorMessage } from '@/lib/errors';
import { passwordSchema } from '@/lib/validation';
import { useAuthStore } from '@/stores/auth';
import { authApi } from '../api';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''));
const hasAccount = ref(false);
const formError = ref<string | null>(null);

const schema = computed(() =>
  toTypedSchema(
    z.object({
      name: hasAccount.value ? z.string().optional() : z.string({ required_error: 'Escribe tu nombre' }).trim().min(2, 'Escribe tu nombre').max(80),
      password: hasAccount.value ? z.string({ required_error: 'Escribe tu contraseña' }).min(1, 'Escribe tu contraseña') : passwordSchema,
    }),
  ),
);

const { defineField, errors, handleSubmit, isSubmitting } = useForm({ validationSchema: schema });
const [name, nameAttrs] = defineField('name', { validateOnModelUpdate: false });
const [password, passwordAttrs] = defineField('password', { validateOnModelUpdate: false });

const onSubmit = handleSubmit(async (v) => {
  formError.value = null;
  try {
    const t = await authApi.acceptInvitation({ token: token.value, name: hasAccount.value ? undefined : v.name, password: v.password });
    await auth.startSession(t);
    await router.replace('/');
  } catch (e) {
    formError.value = errorMessage(e);
  }
});
</script>

<template>
  <div>
    <template v-if="!token">
      <Alert variant="danger" title="Invitación inválida">El enlace de invitación no es válido. Pide a tu administrador que te envíe uno nuevo.</Alert>
    </template>
    <template v-else>
      <div class="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Users class="h-5 w-5" /></div>
      <h1 class="text-2xl font-semibold tracking-tight text-fg">Únete al equipo</h1>
      <p class="mt-1.5 text-sm text-fg-muted">Te invitaron a trabajar en un comercio en VendeYa. Completa tus datos para entrar.</p>

      <Alert v-if="formError" variant="danger" class="mt-6">{{ formError }}</Alert>

      <form class="mt-6 space-y-4" novalidate @submit="onSubmit">
        <Switch id="has-account" v-model="hasAccount" label="Ya tengo una cuenta en VendeYa" description="Usa la contraseña de tu cuenta actual." />
        <FormField v-if="!hasAccount" label="Tu nombre" for="name" :error="errors.name">
          <Input id="name" v-model="name" v-bind="nameAttrs" autocomplete="name" :invalid="!!errors.name" />
        </FormField>
        <FormField
          :label="hasAccount ? 'Contraseña de tu cuenta' : 'Crea una contraseña'"
          for="password"
          :error="errors.password"
          :hint="hasAccount ? undefined : 'Mínimo 10 caracteres, con letras y números.'"
        >
          <Input id="password" v-model="password" v-bind="passwordAttrs" type="password" :autocomplete="hasAccount ? 'current-password' : 'new-password'" :invalid="!!errors.password" />
        </FormField>
        <PasswordStrength v-if="!hasAccount" :value="password" />
        <Button type="submit" block size="lg" :loading="isSubmitting">Aceptar invitación</Button>
      </form>
    </template>
  </div>
</template>
