<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { Circle, MapPinned, MoreHorizontal, Pencil, Plus, Trash2, Truck } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { computed, onMounted, ref } from 'vue';
import { z } from 'zod';
import ChipsInput from '@/components/ChipsInput.vue';
import LocationMap from '@/components/LocationMap.vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Table from '@/components/ui/Table.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import type { DeliveryZone, Location, ZoneInput } from '@/lib/types';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { locationsApi, zonesApi } from '../api';

const loading = ref(true);
const zones = ref<DeliveryZone[]>([]);
const locations = ref<Location[]>([]);
const sheetOpen = ref(false);
const editing = ref<DeliveryZone | null>(null);

onMounted(async () => {
  try {
    [zones.value, locations.value] = await Promise.all([zonesApi.list(), locationsApi.list()]);
  } catch (e) {
    notifyError(e, 'No pudimos cargar las zonas');
  } finally {
    loading.value = false;
  }
});

const locationName = (id: string | null) => (id ? (locations.value.find((l) => l.id === id)?.name ?? 'Sede eliminada') : 'Todas las sedes');
const eta = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

const money = (label: string, max: number) =>
  z
    .number({ invalid_type_error: `Escribe ${label}`, required_error: `Escribe ${label}` })
    .int('Sin decimales')
    .min(0, 'No puede ser negativo')
    .max(max, `Máximo ${formatCOP(max)}`);

const schema = z
  .object({
    name: z.string().trim().min(2, 'Escribe un nombre').max(80),
    locationId: z.string().nullable(),
    type: z.enum(['NEIGHBORHOODS', 'RADIUS']),
    neighborhoods: z.array(z.string()).max(200),
    centerLat: z.number().nullable(),
    centerLng: z.number().nullable(),
    radiusKm: z.number({ invalid_type_error: 'Escribe el radio' }).min(0.1, 'Mínimo 0,1 km').max(100, 'Máximo 100 km').nullable(),
    cost: money('el costo', 1_000_000),
    minOrder: money('el pedido mínimo', 100_000_000),
    etaMinutes: z.number({ invalid_type_error: 'Escribe el tiempo' }).int().min(5, 'Mínimo 5 minutos').max(10080, 'Máximo 7 días'),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'NEIGHBORHOODS' && !v.neighborhoods.length) ctx.addIssue({ code: 'custom', path: ['neighborhoods'], message: 'Agrega al menos un barrio' });
    if (v.type === 'RADIUS') {
      if (v.centerLat === null || v.centerLng === null) ctx.addIssue({ code: 'custom', path: ['centerLat'], message: 'Marca el centro en el mapa' });
      if (!v.radiusKm) ctx.addIssue({ code: 'custom', path: ['radiusKm'], message: 'Escribe el radio' });
    }
  });

const { defineField, errors, handleSubmit, isSubmitting, resetForm } = useForm({ validationSchema: toTypedSchema(schema) });
const o = { validateOnModelUpdate: false };
const [name, nameAttrs] = defineField('name', o);
const [locationId] = defineField('locationId');
const [type] = defineField('type');
const [neighborhoods] = defineField('neighborhoods');
const [centerLat] = defineField('centerLat');
const [centerLng] = defineField('centerLng');
const [radiusKm, radiusAttrs] = defineField('radiusKm', o);
const [cost, costAttrs] = defineField('cost', o);
const [minOrder, minOrderAttrs] = defineField('minOrder', o);
const [etaMinutes, etaAttrs] = defineField('etaMinutes', o);
const [active] = defineField('active');

const locationOptions = computed(() => [{ value: null, label: 'Todas las sedes' }, ...locations.value.map((l) => ({ value: l.id as string | null, label: l.name }))]);

function open(z?: DeliveryZone) {
  editing.value = z ?? null;
  const base = locations.value.find((l) => l.lat !== null) ?? null;
  resetForm({
    values: z
      ? { ...z, radiusKm: z.radiusKm ?? 3 }
      : {
          name: '',
          locationId: null,
          type: 'NEIGHBORHOODS',
          neighborhoods: [],
          centerLat: base?.lat ?? null,
          centerLng: base?.lng ?? null,
          radiusKm: 3,
          cost: 5000,
          minOrder: 0,
          etaMinutes: 45,
          active: true,
        },
  });
  sheetOpen.value = true;
}

const onSubmit = handleSubmit(async (v) => {
  const body: Partial<ZoneInput> = {
    name: v.name,
    type: v.type,
    cost: v.cost,
    minOrder: v.minOrder,
    etaMinutes: v.etaMinutes,
    active: v.active,
    ...(v.locationId ? { locationId: v.locationId } : {}),
    ...(v.type === 'NEIGHBORHOODS'
      ? { neighborhoods: v.neighborhoods }
      : { centerLat: v.centerLat!, centerLng: v.centerLng!, radiusKm: v.radiusKm!, neighborhoods: [] }),
  };
  try {
    if (editing.value) {
      const updated = await zonesApi.update(editing.value.id, body);
      zones.value = zones.value.map((x) => (x.id === updated.id ? updated : x));
      toast.success('Zona actualizada');
    } else {
      zones.value = [...zones.value, await zonesApi.create(body)].sort((a, b) => a.name.localeCompare(b.name, 'es'));
      toast.success('Zona creada');
    }
    sheetOpen.value = false;
  } catch (e) {
    notifyError(e, 'No se pudo guardar la zona');
  }
});

async function toggle(z: DeliveryZone) {
  try {
    const updated = await zonesApi.update(z.id, { active: !z.active });
    zones.value = zones.value.map((x) => (x.id === updated.id ? updated : x));
  } catch (e) {
    notifyError(e);
  }
}

async function remove(z: DeliveryZone) {
  if (!(await confirm({ title: `¿Eliminar la zona “${z.name}”?`, description: 'Los clientes de esta zona ya no podrán pedir domicilio.', confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await zonesApi.remove(z.id);
    zones.value = zones.value.filter((x) => x.id !== z.id);
    toast.success('Zona eliminada');
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div>
    <PageHeader title="Zonas de entrega" description="Define a dónde llevas pedidos: por barrios o por un radio desde tu sede, con costo, pedido mínimo y tiempo estimado.">
      <template #actions>
        <Button @click="open()"><Plus class="h-4 w-4" /> Nueva zona</Button>
      </template>
    </PageHeader>

    <Card v-if="loading"><Skeleton :lines="4" /></Card>
    <Card v-else-if="!zones.length">
      <EmptyState :icon="Truck" title="Aún no tienes zonas de entrega" description="Sin zonas, tus clientes solo podrán recoger en tienda. Crea una por barrios o por radio.">
        <Button @click="open()"><Plus class="h-4 w-4" /> Crear zona de entrega</Button>
      </EmptyState>
    </Card>
    <Card v-else :padded="false">
      <Table caption="Zonas de entrega" class="hidden xl:block">
        <thead>
          <tr>
            <th>Zona</th>
            <th>Cobertura</th>
            <th class="text-right">Costo</th>
            <th class="text-right">Pedido mínimo</th>
            <th>Tiempo</th>
            <th>Estado</th>
            <th><span class="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="z in zones" :key="z.id">
            <td>
              <p class="whitespace-nowrap font-medium">{{ z.name }}</p>
              <p class="whitespace-nowrap text-xs text-fg-muted">{{ locationName(z.locationId) }}</p>
            </td>
            <td class="max-w-[16rem]">
              <span v-if="z.type === 'RADIUS'" class="inline-flex items-center gap-1.5 text-fg-muted"><Circle class="h-3.5 w-3.5" aria-hidden="true" /> Radio de {{ z.radiusKm?.toLocaleString('es-CO') }} km</span>
              <span v-else class="block truncate text-fg-muted" :title="z.neighborhoods.join(', ')">{{ z.neighborhoods.length }} barrio(s): {{ z.neighborhoods.slice(0, 3).join(', ') }}{{ z.neighborhoods.length > 3 ? '…' : '' }}</span>
            </td>
            <td class="text-right tabular-nums">{{ z.cost ? formatCOP(z.cost) : 'Gratis' }}</td>
            <td class="text-right tabular-nums">{{ z.minOrder ? formatCOP(z.minOrder) : '—' }}</td>
            <td class="whitespace-nowrap">{{ eta(z.etaMinutes) }}</td>
            <td><Switch :model-value="z.active" :label="`Zona ${z.name} activa`" hide-label @update:model-value="toggle(z)" /></td>
            <td class="text-right">
              <DropdownMenu label="Acciones de zona">
                <template #trigger><Button variant="ghost" size="icon-sm" :aria-label="`Acciones de ${z.name}`"><MoreHorizontal class="h-4 w-4" /></Button></template>
                <DropdownItem :icon="Pencil" @select="open(z)">Editar</DropdownItem>
                <DropdownItem :icon="Trash2" danger @select="remove(z)">Eliminar</DropdownItem>
              </DropdownMenu>
            </td>
          </tr>
        </tbody>
      </Table>
      <ul class="divide-y divide-border xl:hidden">
        <li v-for="z in zones" :key="z.id" class="flex items-start gap-3 p-4">
          <button type="button" class="min-w-0 flex-1 text-left" @click="open(z)">
            <p class="flex items-center gap-2 font-medium text-fg">{{ z.name }} <Badge v-if="!z.active">Inactiva</Badge></p>
            <p class="text-xs text-fg-muted">{{ z.type === 'RADIUS' ? `Radio ${z.radiusKm} km` : `${z.neighborhoods.length} barrio(s)` }} · {{ eta(z.etaMinutes) }}</p>
            <p class="mt-1 text-sm text-fg">{{ z.cost ? formatCOP(z.cost) : 'Gratis' }}<span v-if="z.minOrder" class="text-fg-muted"> · mínimo {{ formatCOP(z.minOrder) }}</span></p>
          </button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Eliminar ${z.name}`" @click="remove(z)"><Trash2 class="h-4 w-4" /></Button>
        </li>
      </ul>
    </Card>

    <Sheet v-model:open="sheetOpen" :title="editing ? 'Editar zona' : 'Nueva zona de entrega'" size="lg">
      <form id="zone-form" class="space-y-5" novalidate @submit="onSubmit">
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="Nombre" for="z-name" :error="errors.name" required>
            <Input id="z-name" v-model="name" v-bind="nameAttrs" maxlength="80" placeholder="Ej.: Norte de Bogotá" :invalid="!!errors.name" />
          </FormField>
          <FormField label="Despacha desde" for="z-loc">
            <Select id="z-loc" v-model="locationId" :options="locationOptions" />
          </FormField>
        </div>
        <fieldset>
          <legend class="mb-1.5 text-[13px] font-medium text-fg">Tipo de cobertura</legend>
          <div class="grid grid-cols-2 gap-2" role="radiogroup">
            <button
              v-for="t in [
                { v: 'NEIGHBORHOODS', l: 'Por barrios', d: 'Lista de barrios', i: MapPinned },
                { v: 'RADIUS', l: 'Por radio', d: 'Distancia desde un punto', i: Circle },
              ] as const"
              :key="t.v"
              type="button"
              role="radio"
              :aria-checked="type === t.v"
              :class="cn('flex items-start gap-3 rounded-xl border p-3 text-left', type === t.v ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50')"
              @click="type = t.v"
            >
              <component :is="t.i" :class="cn('mt-0.5 h-4 w-4', type === t.v ? 'text-primary' : 'text-fg-muted')" aria-hidden="true" />
              <span>
                <span class="block text-sm font-medium text-fg">{{ t.l }}</span>
                <span class="block text-xs text-fg-muted">{{ t.d }}</span>
              </span>
            </button>
          </div>
        </fieldset>
        <FormField v-if="type === 'NEIGHBORHOODS'" label="Barrios" for="z-neigh" :error="errors.neighborhoods" hint="Escribe un barrio y presiona Enter. Puedes pegar una lista separada por comas.">
          <ChipsInput id="z-neigh" v-model="neighborhoods" placeholder="Chapinero, Usaquén, Cedritos…" :invalid="!!errors.neighborhoods" />
        </FormField>
        <template v-else>
          <FormField label="Radio" for="z-radius" :error="errors.radiusKm">
            <Input id="z-radius" v-model="radiusKm" v-bind="radiusAttrs" type="number" min="0.1" max="100" step="0.5" suffix="km" class="max-w-[10rem]" :invalid="!!errors.radiusKm" />
          </FormField>
          <FormField label="Centro de la zona" :error="errors.centerLat" hint="Haz clic en el mapa para mover el centro.">
            <LocationMap v-model:lat="centerLat" v-model:lng="centerLng" :radius-km="radiusKm" height="260px" />
          </FormField>
        </template>
        <div class="grid gap-4 sm:grid-cols-3">
          <FormField label="Costo del domicilio" for="z-cost" :error="errors.cost" :hint="cost ? formatCOP(cost) : 'Gratis'">
            <Input id="z-cost" v-model="cost" v-bind="costAttrs" type="number" min="0" step="100" prefix="$" inputmode="numeric" :invalid="!!errors.cost" />
          </FormField>
          <FormField label="Pedido mínimo" for="z-min" :error="errors.minOrder" :hint="minOrder ? formatCOP(minOrder) : 'Sin mínimo'">
            <Input id="z-min" v-model="minOrder" v-bind="minOrderAttrs" type="number" min="0" step="1000" prefix="$" inputmode="numeric" :invalid="!!errors.minOrder" />
          </FormField>
          <FormField label="Tiempo estimado" for="z-eta" :error="errors.etaMinutes">
            <Input id="z-eta" v-model="etaMinutes" v-bind="etaAttrs" type="number" min="5" max="10080" step="5" suffix="min" inputmode="numeric" :invalid="!!errors.etaMinutes" />
          </FormField>
        </div>
        <Switch id="z-active" v-model="active" label="Zona activa" description="Las zonas inactivas no aparecen en el catálogo." />
      </form>
      <template #footer>
        <Button variant="outline" @click="sheetOpen = false">Cancelar</Button>
        <Button type="submit" form="zone-form" :loading="isSubmitting">{{ editing ? 'Guardar cambios' : 'Crear zona' }}</Button>
      </template>
    </Sheet>
  </div>
</template>
