<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { useForm } from 'vee-validate';
import { z } from 'zod';
import type { Location, LocationInput } from '@/lib/types';
import { optionalPhone } from '@/lib/validation';
import LocationMap from './LocationMap.vue';
import FormField from './ui/FormField.vue';
import Input from './ui/Input.vue';
import Select from './ui/Select.vue';
import Switch from './ui/Switch.vue';

const props = defineProps<{ initial?: Partial<Location> | null; compact?: boolean; disabled?: boolean }>();

const schema = z.object({
  name: z.string({ required_error: 'Escribe el nombre de la sede' }).trim().min(2, 'Escribe el nombre de la sede').max(80),
  type: z.enum(['STORE', 'WAREHOUSE']),
  sellsToPublic: z.boolean(),
  address: z.string().trim().max(200).optional(),
  city: z.string().trim().max(60).optional(),
  neighborhood: z.string().trim().max(80).optional(),
  phone: optionalPhone,
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  openOnHolidays: z.boolean(),
  active: z.boolean(),
});

const i = props.initial ?? {};
const { defineField, errors, validate, values } = useForm({
  validationSchema: toTypedSchema(schema),
  initialValues: {
    name: i.name ?? '',
    type: i.type ?? 'STORE',
    sellsToPublic: i.sellsToPublic ?? true,
    address: i.address ?? '',
    city: i.city ?? '',
    neighborhood: i.neighborhood ?? '',
    phone: i.phone ?? '',
    lat: i.lat ?? null,
    lng: i.lng ?? null,
    openOnHolidays: i.openOnHolidays ?? false,
    active: i.active ?? true,
  },
});
const o = { validateOnModelUpdate: false };
const [name, nameAttrs] = defineField('name', o);
const [type] = defineField('type');
const [sellsToPublic] = defineField('sellsToPublic');
const [address, addressAttrs] = defineField('address', o);
const [city, cityAttrs] = defineField('city', o);
const [neighborhood, neighborhoodAttrs] = defineField('neighborhood', o);
const [phone, phoneAttrs] = defineField('phone', o);
const [lat] = defineField('lat');
const [lng] = defineField('lng');
const [openOnHolidays] = defineField('openOnHolidays');
const [active] = defineField('active');

const empty = (v: string | undefined | null) => (v && v.trim() ? v.trim() : undefined);

/** Valida y devuelve los datos listos para el API (o null si hay errores). */
async function getValues(): Promise<LocationInput | null> {
  const r = await validate();
  if (!r.valid) return null;
  const v = values;
  return {
    name: v.name!.trim(),
    type: v.type,
    sellsToPublic: v.sellsToPublic,
    address: empty(v.address),
    city: empty(v.city),
    neighborhood: empty(v.neighborhood),
    phone: empty(v.phone),
    lat: v.lat ?? undefined,
    lng: v.lng ?? undefined,
    openOnHolidays: v.openOnHolidays,
    active: v.active,
  } as LocationInput;
}

defineExpose({ getValues });

const typeOptions = [
  { value: 'STORE' as const, label: 'Tienda / punto de venta' },
  { value: 'WAREHOUSE' as const, label: 'Bodega' },
];
</script>

<template>
  <div class="space-y-4">
    <div v-if="!compact" class="grid gap-4 sm:grid-cols-2">
      <FormField label="Nombre de la sede" for="loc-name" :error="errors.name" required>
        <Input id="loc-name" v-model="name" v-bind="nameAttrs" maxlength="80" :disabled="disabled" :invalid="!!errors.name" />
      </FormField>
      <FormField label="Tipo" for="loc-type">
        <Select id="loc-type" v-model="type" :options="typeOptions" :disabled="disabled" />
      </FormField>
    </div>
    <FormField label="Dirección" for="loc-address" :error="errors.address">
      <Input id="loc-address" v-model="address" v-bind="addressAttrs" maxlength="200" placeholder="Calle 10 # 43A-15, local 3" autocomplete="street-address" :disabled="disabled" />
    </FormField>
    <div class="grid gap-4 sm:grid-cols-3">
      <FormField label="Barrio" for="loc-neigh" :error="errors.neighborhood">
        <Input id="loc-neigh" v-model="neighborhood" v-bind="neighborhoodAttrs" maxlength="80" placeholder="El Poblado" :disabled="disabled" />
      </FormField>
      <FormField label="Ciudad" for="loc-city" :error="errors.city">
        <Input id="loc-city" v-model="city" v-bind="cityAttrs" maxlength="60" placeholder="Medellín" autocomplete="address-level2" :disabled="disabled" />
      </FormField>
      <FormField label="Teléfono" for="loc-phone" :error="errors.phone">
        <Input id="loc-phone" v-model="phone" v-bind="phoneAttrs" type="tel" inputmode="tel" placeholder="604 123 4567" :disabled="disabled" :invalid="!!errors.phone" />
      </FormField>
    </div>
    <FormField label="Ubicación en el mapa" hint="La usamos para calcular zonas de entrega por radio y mostrar la sede más cercana.">
      <LocationMap v-model:lat="lat" v-model:lng="lng" :readonly="disabled" />
    </FormField>
    <div v-if="!compact" class="grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
      <Switch id="loc-public" v-model="sellsToPublic" :disabled="disabled" label="Vende al público" description="Aparece en el catálogo y recibe pedidos." />
      <Switch id="loc-holidays" v-model="openOnHolidays" :disabled="disabled" label="Abre en festivos" description="Si está apagado, cierra los festivos de Colombia." />
      <Switch id="loc-active" v-model="active" :disabled="disabled" label="Sede activa" description="Las sedes inactivas no operan." />
    </div>
  </div>
</template>
