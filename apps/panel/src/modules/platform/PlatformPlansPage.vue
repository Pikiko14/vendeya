<script setup lang="ts">
import { formatCOP, PLAN_FEATURES, type PlanFeature } from '@vendeya/shared';
import { onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import { FEATURE_LABELS } from '@/lib/plans';
import { toast } from '@/stores/toast';
import { platformApi, type PlatformPlan } from './api';

const plans = ref<PlatformPlan[] | null>(null);
const saving = ref<string | null>(null);
onMounted(async () => {
  try {
    plans.value = await platformApi.plans();
  } catch (e) {
    notifyError(e, 'No pudimos cargar los planes');
  }
});

const NUMERIC = [
  { k: 'priceMonthly', l: 'Precio mensual', prefix: '$', nullable: false },
  { k: 'priceYearly', l: 'Precio anual', prefix: '$', nullable: false },
  { k: 'maxLocations', l: 'Sedes', nullable: false },
  { k: 'maxSkus', l: 'Productos (vacío = ilimitado)', nullable: true },
  { k: 'maxUsers', l: 'Usuarios', nullable: false },
  { k: 'maxPriceLists', l: 'Listas de precios (vacío = ilimitado)', nullable: true },
  { k: 'maxWhatsappNumbers', l: 'Números de WhatsApp', nullable: false },
  { k: 'campaignRecipientsMonthly', l: 'Destinatarios de campañas/mes', nullable: false },
  { k: 'aiCreditsMonthly', l: 'Créditos de IA/mes', nullable: false },
] as const;

function toggle(p: PlatformPlan, f: PlanFeature, on: boolean) {
  p.features = on ? [...new Set([...p.features, f])] : p.features.filter((x) => x !== f);
}

async function save(p: PlatformPlan) {
  saving.value = p.code;
  try {
    const body: Partial<PlatformPlan> = { name: p.name, active: p.active, features: p.features };
    for (const n of NUMERIC) {
      const v = p[n.k] as number | null | string;
      (body as Record<string, unknown>)[n.k] = v === null || v === '' ? (n.nullable ? null : 0) : Number(v);
    }
    Object.assign(p, await platformApi.editPlan(p.code, body));
    toast.success(`Plan ${p.name} actualizado`, 'Los comercios ven los cambios en menos de un minuto.');
  } catch (e) {
    notifyError(e, 'No se pudo guardar el plan');
  } finally {
    saving.value = null;
  }
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Planes" description="Precios, límites y funciones. Los cambios aplican a todos los comercios del plan (validados en el backend)." />
    <Skeleton v-if="!plans" class="h-64" />
    <Card v-for="p in plans ?? []" :key="p.code" :title="`${p.name} · ${p.code}`" :description="`${formatCOP(p.priceMonthly)}/mes · ${formatCOP(p.priceYearly)}/año`">
      <template #actions><Switch :id="`pl-active-${p.code}`" v-model="p.active" label="Activo" /></template>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label="Nombre" :for="`pl-name-${p.code}`"><Input :id="`pl-name-${p.code}`" v-model="p.name" maxlength="40" /></FormField>
        <FormField v-for="n in NUMERIC" :key="n.k" :label="n.l" :for="`pl-${n.k}-${p.code}`">
          <Input :id="`pl-${n.k}-${p.code}`" v-model="p[n.k]" type="number" min="0" :prefix="'prefix' in n ? n.prefix : undefined" />
        </FormField>
      </div>
      <fieldset class="mt-5">
        <legend class="mb-2 text-[13px] font-medium text-fg">Funciones</legend>
        <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Checkbox v-for="f in PLAN_FEATURES" :key="f" :model-value="p.features.includes(f)" @update:model-value="toggle(p, f, $event)">
            {{ FEATURE_LABELS[f] ?? (f === 'watermark' ? 'Marca de agua VendeYa' : f) }}
          </Checkbox>
        </div>
      </fieldset>
      <template #footer><Button :loading="saving === p.code" @click="save(p)">Guardar plan</Button></template>
    </Card>
  </div>
</template>
