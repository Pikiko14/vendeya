<script setup lang="ts">
import { BUSINESS_TYPES } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { useForm } from 'vee-validate';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { z } from 'zod';
import PasswordStrength from '@/components/PasswordStrength.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Dialog from '@/components/ui/Dialog.vue';
import { errorMessage } from '@/lib/errors';
import { BUSINESS_TYPE_LABELS, emailSchema, optionalPhone, passwordSchema } from '@/lib/validation';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();
const formError = ref<string | null>(null);
const showTerms = ref(false);

const schema = z.object({
  name: z.string({ required_error: 'Escribe tu nombre' }).trim().min(2, 'Escribe tu nombre').max(80),
  email: emailSchema,
  password: passwordSchema,
  businessName: z.string({ required_error: 'Escribe el nombre del negocio' }).trim().min(2, 'Escribe el nombre del negocio').max(80),
  businessType: z.string().optional(),
  phone: optionalPhone,
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Debes aceptar los términos y la política de datos' }) }),
});

const { defineField, errors, handleSubmit, isSubmitting } = useForm({
  validationSchema: toTypedSchema(schema),
  initialValues: { businessType: 'RETAIL', acceptTerms: false as unknown as true },
});
const opts = { validateOnModelUpdate: false };
const [name, nameAttrs] = defineField('name', opts);
const [email, emailAttrs] = defineField('email', opts);
const [password, passwordAttrs] = defineField('password', opts);
const [businessName, businessNameAttrs] = defineField('businessName', opts);
const [businessType] = defineField('businessType');
const [phone, phoneAttrs] = defineField('phone', opts);
const [acceptTerms] = defineField('acceptTerms');

const typeOptions = BUSINESS_TYPES.map((t) => ({ value: t as string, label: BUSINESS_TYPE_LABELS[t] ?? t }));

const onSubmit = handleSubmit(async (v) => {
  formError.value = null;
  try {
    await auth.register({
      name: v.name,
      email: v.email,
      password: v.password,
      businessName: v.businessName,
      businessType: v.businessType || undefined,
      phone: v.phone || undefined,
      acceptTerms: true,
    });
    await router.replace({ name: 'onboarding' });
  } catch (e) {
    formError.value = errorMessage(e);
  }
});
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold tracking-tight text-fg">Crea tu tienda</h1>
    <p class="mt-1.5 text-sm text-fg-muted">
      Gratis, sin tarjeta. ¿Ya tienes cuenta?
      <RouterLink to="/login" class="font-medium text-primary hover:underline">Inicia sesión</RouterLink>
    </p>

    <Alert v-if="formError" variant="danger" class="mt-6">{{ formError }}</Alert>

    <form class="mt-6 space-y-4" novalidate @submit="onSubmit">
      <FormField label="Tu nombre" for="name" :error="errors.name" required>
        <Input id="name" v-model="name" v-bind="nameAttrs" autocomplete="name" :invalid="!!errors.name" autofocus />
      </FormField>
      <FormField label="Correo electrónico" for="email" :error="errors.email" required>
        <Input id="email" v-model="email" v-bind="emailAttrs" type="email" autocomplete="email" inputmode="email" :invalid="!!errors.email" />
      </FormField>
      <FormField label="Contraseña" for="password" :error="errors.password" hint="Mínimo 10 caracteres, con letras y números." required>
        <Input id="password" v-model="password" v-bind="passwordAttrs" type="password" autocomplete="new-password" :invalid="!!errors.password" />
      </FormField>
      <PasswordStrength :value="password" />
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Nombre del negocio" for="businessName" :error="errors.businessName" required>
          <Input id="businessName" v-model="businessName" v-bind="businessNameAttrs" autocomplete="organization" :invalid="!!errors.businessName" />
        </FormField>
        <FormField label="Tipo de negocio" for="businessType">
          <Select id="businessType" v-model="businessType" :options="typeOptions" />
        </FormField>
      </div>
      <FormField label="Celular" for="phone" :error="errors.phone" optional>
        <Input id="phone" v-model="phone" v-bind="phoneAttrs" type="tel" autocomplete="tel" inputmode="tel" placeholder="300 123 4567" :invalid="!!errors.phone" />
      </FormField>
      <div>
        <Checkbox id="acceptTerms" v-model="acceptTerms" :invalid="!!errors.acceptTerms">
          Acepto los
          <button type="button" class="font-medium text-primary hover:underline" @click.prevent="showTerms = true">
            Términos y Política de tratamiento de datos (Ley 1581 de 2012)
          </button>
        </Checkbox>
        <p v-if="errors.acceptTerms" class="mt-1 text-xs text-danger" role="alert">{{ errors.acceptTerms }}</p>
      </div>
      <Button type="submit" block size="lg" :loading="isSubmitting">Crear mi tienda</Button>
    </form>

    <Dialog v-model:open="showTerms" title="Términos y Política de tratamiento de datos" size="lg">
      <div class="space-y-3 text-sm leading-relaxed text-fg-muted">
        <p>
          Al crear tu cuenta autorizas a VendeYa a tratar tus datos personales (nombre, correo, celular y datos de tu negocio) con la
          finalidad de prestarte el servicio, enviarte comunicaciones operativas y cumplir obligaciones legales, conforme a la Ley 1581 de
          2012 y el Decreto 1377 de 2013.
        </p>
        <p>
          Como titular puedes conocer, actualizar, rectificar y solicitar la supresión de tus datos, así como revocar esta autorización,
          desde tu perfil o escribiendo a nuestro canal de soporte.
        </p>
        <p>
          Algunos proveedores tecnológicos (por ejemplo, Meta para WhatsApp y el proveedor de inteligencia artificial en el plan
          Distribuidor) pueden procesar datos fuera de Colombia, con garantías adecuadas de protección.
        </p>
        <p>Como comercio, eres responsable del tratamiento de los datos de tus clientes que gestiones en la plataforma.</p>
      </div>
      <template #footer>
        <Button
          @click="
            acceptTerms = true;
            showTerms = false;
          "
        >
          Acepto
        </Button>
      </template>
    </Dialog>
  </div>
</template>
