<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { Boxes, MessagesSquare, ShoppingCart } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { onMounted, ref } from 'vue';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import type { MerchantSettings } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { merchantApi } from '../api';

const auth = useAuthStore();
const loaded = ref(false);

const int = (min: number, max: number, unit = '') =>
  z
    .number({ invalid_type_error: 'Escribe un número', required_error: 'Escribe un número' })
    .int('Sin decimales')
    .min(min, `Mínimo ${min}${unit}`)
    .max(max, `Máximo ${max.toLocaleString('es-CO')}${unit}`);

const schema = z.object({
  reservationMinutes: int(5, 1440, ' minutos'),
  lowStockThreshold: int(0, 1000, ' unidades'),
  conversationRetentionDays: int(30, 1825, ' días'),
  closedBehavior: z.enum(['SCHEDULED', 'CLOSED']),
  adjustmentApprovalThreshold: int(0, 100000, ' unidades'),
  autoAssignConversations: z.boolean(),
  slaMinutes: int(1, 1440, ' minutos'),
});

const DEFAULTS: Required<MerchantSettings> = {
  reservationMinutes: 30,
  lowStockThreshold: 3,
  conversationRetentionDays: 365,
  closedBehavior: 'SCHEDULED',
  adjustmentApprovalThreshold: 0,
  autoAssignConversations: false,
  slaMinutes: 15,
};

const { defineField, errors, handleSubmit, isSubmitting, resetForm, meta } = useForm({ validationSchema: toTypedSchema(schema), initialValues: DEFAULTS });
const o = { validateOnModelUpdate: false };
const [reservationMinutes, resAttrs] = defineField('reservationMinutes', o);
const [lowStockThreshold, lowAttrs] = defineField('lowStockThreshold', o);
const [conversationRetentionDays, retAttrs] = defineField('conversationRetentionDays', o);
const [closedBehavior] = defineField('closedBehavior');
const [adjustmentApprovalThreshold, adjAttrs] = defineField('adjustmentApprovalThreshold', o);
const [autoAssignConversations] = defineField('autoAssignConversations');
const [slaMinutes, slaAttrs] = defineField('slaMinutes', o);

onMounted(async () => {
  try {
    const m = await merchantApi.get();
    resetForm({ values: { ...DEFAULTS, ...(m.settings ?? {}) } });
  } catch (e) {
    notifyError(e, 'No pudimos cargar los ajustes');
  } finally {
    loaded.value = true;
  }
});

const onSubmit = handleSubmit(async (v) => {
  const body: MerchantSettings = { ...v };
  // El SLA solo aplica en el plan con SLA; no se envía si el plan no lo incluye.
  if (!auth.can('sla')) delete body.slaMinutes;
  try {
    const saved = await merchantApi.setSettings(body);
    resetForm({ values: { ...DEFAULTS, ...saved } });
    toast.success('Ajustes guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los ajustes');
  }
});
</script>

<template>
  <div>
    <PageHeader title="Ajustes" description="Reglas de operación de tu comercio: reservas, inventario y atención." />
    <Card v-if="!loaded"><Skeleton :lines="6" /></Card>
    <form v-else class="space-y-6" novalidate @submit="onSubmit">
      <Card>
        <template #header>
          <div class="flex items-center gap-2"><ShoppingCart class="h-4 w-4 text-fg-muted" aria-hidden="true" /><h2 class="text-[15px] font-semibold text-fg">Pedidos</h2></div>
        </template>
        <div class="grid gap-5 sm:grid-cols-2">
          <FormField label="Reserva de stock" for="p-res" :error="errors.reservationMinutes" hint="Tiempo que se apartan las unidades de un pedido sin pagar.">
            <Input id="p-res" v-model="reservationMinutes" v-bind="resAttrs" type="number" min="5" max="1440" suffix="minutos" inputmode="numeric" :invalid="!!errors.reservationMinutes" />
          </FormField>
          <fieldset class="sm:col-span-2">
            <legend class="mb-1.5 text-[13px] font-medium text-fg">Cuando la tienda está cerrada</legend>
            <div class="grid gap-2 sm:grid-cols-2" role="radiogroup">
              <button
                v-for="opt in [
                  { v: 'SCHEDULED', t: 'Recibir pedidos programados', d: 'Se atienden cuando abra la sede.' },
                  { v: 'CLOSED', t: 'No recibir pedidos', d: 'El catálogo muestra “cerrado”.' },
                ] as const"
                :key="opt.v"
                type="button"
                role="radio"
                :aria-checked="closedBehavior === opt.v"
                :class="cn('rounded-xl border p-3 text-left', closedBehavior === opt.v ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50')"
                @click="closedBehavior = opt.v"
              >
                <span class="block text-sm font-medium text-fg">{{ opt.t }}</span>
                <span class="block text-xs text-fg-muted">{{ opt.d }}</span>
              </button>
            </div>
          </fieldset>
        </div>
      </Card>

      <Card>
        <template #header>
          <div class="flex items-center gap-2"><Boxes class="h-4 w-4 text-fg-muted" aria-hidden="true" /><h2 class="text-[15px] font-semibold text-fg">Inventario</h2></div>
        </template>
        <div class="grid gap-5 sm:grid-cols-2">
          <FormField label="Alerta de stock bajo" for="p-low" :error="errors.lowStockThreshold" hint="Avisamos cuando un producto llegue a esta cantidad (si no tiene mínimo propio).">
            <Input id="p-low" v-model="lowStockThreshold" v-bind="lowAttrs" type="number" min="0" max="1000" suffix="unidades" inputmode="numeric" :invalid="!!errors.lowStockThreshold" />
          </FormField>
          <FormField
            label="Aprobación de ajustes"
            for="p-adj"
            :error="errors.adjustmentApprovalThreshold"
            hint="Ajustes de inventario mayores a esta cantidad requieren aprobación de un administrador. 0 = sin aprobación."
          >
            <Input id="p-adj" v-model="adjustmentApprovalThreshold" v-bind="adjAttrs" type="number" min="0" max="100000" suffix="unidades" inputmode="numeric" :invalid="!!errors.adjustmentApprovalThreshold" />
          </FormField>
        </div>
      </Card>

      <Card>
        <template #header>
          <div class="flex items-center gap-2"><MessagesSquare class="h-4 w-4 text-fg-muted" aria-hidden="true" /><h2 class="text-[15px] font-semibold text-fg">Conversaciones y atención</h2></div>
        </template>
        <div class="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Retención de conversaciones"
            for="p-ret"
            :error="errors.conversationRetentionDays"
            hint="Por protección de datos (Ley 1581), las conversaciones más antiguas se eliminan automáticamente."
          >
            <Input id="p-ret" v-model="conversationRetentionDays" v-bind="retAttrs" type="number" min="30" max="1825" suffix="días" inputmode="numeric" :invalid="!!errors.conversationRetentionDays" />
          </FormField>
          <div class="sm:pt-6">
            <Switch id="p-auto" v-model="autoAssignConversations" label="Asignar conversaciones automáticamente" description="Reparte los chats nuevos entre los agentes disponibles." />
          </div>
          <div class="sm:col-span-2">
            <FormField v-if="auth.can('sla')" label="Tiempo máximo de primera respuesta (SLA)" for="p-sla" :error="errors.slaMinutes" class="max-w-xs">
              <Input id="p-sla" v-model="slaMinutes" v-bind="slaAttrs" type="number" min="1" max="1440" suffix="minutos" inputmode="numeric" :invalid="!!errors.slaMinutes" />
            </FormField>
            <PlanLock v-else feature="sla" title="SLA de atención" description="Mide y alerta el tiempo de respuesta de tu equipo. Disponible en el plan Distribuidor." />
          </div>
        </div>
      </Card>

      <div class="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex justify-end gap-2 rounded-xl border border-border bg-surface/90 p-3 shadow-pop backdrop-blur md:bottom-4" v-if="meta.dirty">
        <p class="mr-auto self-center text-sm text-fg-muted">Tienes cambios sin guardar.</p>
        <Button variant="ghost" :disabled="isSubmitting" @click="resetForm()">Descartar</Button>
        <Button type="submit" :loading="isSubmitting">Guardar ajustes</Button>
      </div>
      <div v-else class="flex justify-end">
        <Button type="submit" :loading="isSubmitting" disabled>Guardar ajustes</Button>
      </div>
    </form>
  </div>
</template>
