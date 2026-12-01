<script setup lang="ts">
import { PUBLIC_DOMAIN } from '@/lib/domain';
import { BUSINESS_TYPES, slugify } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { useForm } from 'vee-validate';
import { onMounted, ref } from 'vue';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import type { Merchant } from '@/lib/types';
import { BUSINESS_TYPE_LABELS, optionalPhone } from '@/lib/validation';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { merchantApi, type MerchantPatch } from '../api';

const auth = useAuthStore();
const merchant = ref<Merchant | null>(null);

const schema = z.object({
  name: z.string().trim().min(2, 'Escribe el nombre del negocio').max(80),
  legalIdType: z.enum(['NIT', 'CC']),
  legalId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9.-]{5,20}$/.test(v), 'Solo dígitos, puntos y guion (5 a 20)'),
  businessType: z.string(),
  phone: optionalPhone,
  whatsappPhone: optionalPhone,
  email: z.string().trim().max(160).optional().refine((v) => !v || z.string().email().safeParse(v).success, 'Correo inválido'),
  city: z.string().trim().max(60).optional(),
  slug: z.string().trim().regex(/^[a-z0-9-]{3,40}$/, 'De 3 a 40 caracteres: minúsculas, números y guiones'),
});

const { defineField, errors, handleSubmit, isSubmitting, resetForm, meta } = useForm({ validationSchema: toTypedSchema(schema) });
const o = { validateOnModelUpdate: false };
const [name, nameAttrs] = defineField('name', o);
const [legalIdType] = defineField('legalIdType');
const [legalId, legalIdAttrs] = defineField('legalId', o);
const [businessType] = defineField('businessType');
const [phone, phoneAttrs] = defineField('phone', o);
const [whatsappPhone, waAttrs] = defineField('whatsappPhone', o);
const [email, emailAttrs] = defineField('email', o);
const [city, cityAttrs] = defineField('city', o);
const [slug, slugAttrs] = defineField('slug', o);

const typeOptions = BUSINESS_TYPES.map((t) => ({ value: t as string, label: BUSINESS_TYPE_LABELS[t] ?? t }));
const idOptions = [
  { value: 'NIT' as const, label: 'NIT' },
  { value: 'CC' as const, label: 'Cédula de ciudadanía' },
];

function fill(m: Merchant) {
  resetForm({
    values: {
      name: m.name,
      legalIdType: m.legalIdType,
      legalId: m.legalId ?? '',
      businessType: m.businessType,
      phone: m.phone ?? '',
      whatsappPhone: m.whatsappPhone ?? '',
      email: m.email ?? '',
      city: m.city ?? '',
      slug: m.slug,
    },
  });
}

onMounted(async () => {
  try {
    merchant.value = await merchantApi.get();
    fill(merchant.value);
  } catch (e) {
    notifyError(e, 'No pudimos cargar los datos del negocio');
  }
});

const onSubmit = handleSubmit(async (v) => {
  const patch: MerchantPatch = { name: v.name, legalIdType: v.legalIdType, businessType: v.businessType, slug: v.slug };
  // El backend rechaza cadenas vacías: solo se envían los campos con valor.
  for (const k of ['legalId', 'phone', 'whatsappPhone', 'email', 'city'] as const) if (v[k]) patch[k] = v[k];
  try {
    merchant.value = await merchantApi.update(patch);
    fill(merchant.value);
    await auth.loadMe();
    toast.success('Datos del negocio guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los cambios');
  }
});
</script>

<template>
  <div>
    <PageHeader title="Negocio" description="La información general de tu negocio. Aparece en tu catálogo, recibos y mensajes." />
    <Card v-if="!merchant"><Skeleton :lines="6" /></Card>
    <form v-else novalidate @submit="onSubmit">
      <Card>
        <div class="grid gap-5 sm:grid-cols-2">
          <FormField label="Nombre del negocio" for="b-name" :error="errors.name" required class="sm:col-span-2">
            <Input id="b-name" v-model="name" v-bind="nameAttrs" maxlength="80" :invalid="!!errors.name" />
          </FormField>
          <FormField label="Tipo de documento" for="b-idtype">
            <Select id="b-idtype" v-model="legalIdType" :options="idOptions" />
          </FormField>
          <FormField label="Número de documento" for="b-legal" :error="errors.legalId">
            <Input id="b-legal" v-model="legalId" v-bind="legalIdAttrs" inputmode="numeric" maxlength="20" :invalid="!!errors.legalId" />
          </FormField>
          <FormField label="Tipo de negocio" for="b-type">
            <Select id="b-type" v-model="businessType" :options="typeOptions" />
          </FormField>
          <FormField label="Ciudad" for="b-city" :error="errors.city">
            <Input id="b-city" v-model="city" v-bind="cityAttrs" maxlength="60" autocomplete="address-level2" />
          </FormField>
          <FormField label="Teléfono" for="b-phone" :error="errors.phone">
            <Input id="b-phone" v-model="phone" v-bind="phoneAttrs" type="tel" inputmode="tel" :invalid="!!errors.phone" />
          </FormField>
          <FormField label="WhatsApp del negocio" for="b-wa" :error="errors.whatsappPhone" hint="Para el botón de WhatsApp del catálogo.">
            <Input id="b-wa" v-model="whatsappPhone" v-bind="waAttrs" type="tel" inputmode="tel" :invalid="!!errors.whatsappPhone" />
          </FormField>
          <FormField label="Correo de contacto" for="b-email" :error="errors.email" class="sm:col-span-2">
            <Input id="b-email" v-model="email" v-bind="emailAttrs" type="email" maxlength="160" :invalid="!!errors.email" />
          </FormField>
          <FormField label="Dirección de tu catálogo" for="b-slug" :error="errors.slug" hint="Si la cambias, los enlaces anteriores dejarán de funcionar." class="sm:col-span-2">
            <Input id="b-slug" v-model="slug" v-bind="slugAttrs" :prefix="`${PUBLIC_DOMAIN}/t/`" maxlength="40" :invalid="!!errors.slug" @blur="slug = slugify(String(slug ?? ''))" />
          </FormField>
        </div>
        <template #footer>
          <Button variant="ghost" :disabled="!meta.dirty || isSubmitting" @click="merchant && fill(merchant)">Descartar</Button>
          <Button type="submit" :loading="isSubmitting" :disabled="!meta.dirty">Guardar cambios</Button>
        </template>
      </Card>
    </form>
  </div>
</template>
