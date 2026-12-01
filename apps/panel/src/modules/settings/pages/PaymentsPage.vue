<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { onMounted, ref } from 'vue';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import PaymentMethodsEditor from '@/components/PaymentMethodsEditor.vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import type { Merchant, PaymentMethod } from '@/lib/types';
import { paymentMethodsError } from '@/lib/validation';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { merchantApi } from '../api';

const auth = useAuthStore();
const merchant = ref<Merchant | null>(null);
const methods = ref<PaymentMethod[]>([]);
const methodsError = ref<string | null>(null);
const savingMethods = ref(false);

onMounted(async () => {
  try {
    merchant.value = await merchantApi.get();
    methods.value = [...(merchant.value.paymentMethods ?? [])];
  } catch (e) {
    notifyError(e, 'No pudimos cargar los métodos de pago');
  }
});

async function saveMethods() {
  methodsError.value = paymentMethodsError(methods.value);
  if (methodsError.value) {
    toast.error(methodsError.value);
    return;
  }
  savingMethods.value = true;
  try {
    methods.value = await merchantApi.setPaymentMethods(methods.value);
    toast.success('Métodos de pago guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los métodos de pago');
  } finally {
    savingMethods.value = false;
  }
}

// Pasarela en línea (solo propietario, planes Pro y Distribuidor). Las llaves privadas son de solo escritura.
const gw = useForm({
  validationSchema: toTypedSchema(
    z.object({
      provider: z.enum(['WOMPI', 'EPAYCO']),
      publicKey: z.string().trim().min(4, 'Escribe la llave pública').max(200),
      privateKey: z.string().trim().min(4, 'Escribe la llave privada').max(400),
      eventsSecret: z.string().trim().min(4, 'Escribe el secreto de eventos').max(400),
      integritySecret: z.string().trim().max(400).optional(),
    }).refine((v) => v.provider !== 'WOMPI' || (v.integritySecret ?? '').length >= 4, {
      path: ['integritySecret'],
      message: 'Wompi exige el secreto de integridad',
    }),
  ),
  initialValues: { provider: 'WOMPI' as const },
});
const o = { validateOnModelUpdate: false };
const [provider] = gw.defineField('provider');
const [publicKey, publicKeyAttrs] = gw.defineField('publicKey', o);
const [privateKey, privateKeyAttrs] = gw.defineField('privateKey', o);
const [eventsSecret, eventsSecretAttrs] = gw.defineField('eventsSecret', o);
const [integritySecret, integritySecretAttrs] = gw.defineField('integritySecret', o);
/** URL que el comercio pega en Wompi › Desarrolladores › URL de eventos. */
const wompiEventsUrl = `${window.location.origin}/api/webhooks/payments/wompi`;
const providerOptions = [
  { value: 'WOMPI' as const, label: 'Wompi (Bancolombia)' },
  { value: 'EPAYCO' as const, label: 'ePayco' },
];

const saveGateway = gw.handleSubmit(async (v) => {
  try {
    const r = await merchantApi.setPaymentGateway(v);
    if (merchant.value) merchant.value.paymentGateway = { provider: r.provider as 'WOMPI' | 'EPAYCO', publicKey: r.publicKey };
    gw.resetForm({ values: { provider: v.provider } });
    toast.success('Pasarela configurada', 'Las llaves se guardaron cifradas.');
  } catch (e) {
    notifyError(e, 'No se pudo configurar la pasarela');
  }
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Métodos de pago" description="Elige cómo te pagan tus clientes. Los datos de cuenta se muestran al comprador cuando confirma su pedido." />

    <Card v-if="!merchant"><Skeleton :lines="5" /></Card>
    <template v-else>
      <Card title="Métodos manuales" description="El cliente paga y te envía el comprobante.">
        <Alert v-if="methodsError" variant="danger" class="mb-4">{{ methodsError }}</Alert>
        <PaymentMethodsEditor v-model="methods" />
        <template #footer>
          <Button :loading="savingMethods" @click="saveMethods">Guardar métodos</Button>
        </template>
      </Card>

      <Card title="Pasarela de pagos en línea" description="Cobra con tarjeta, PSE y billeteras con confirmación automática del pago.">
        <PlanLock v-if="!auth.can('onlinePayments')" feature="onlinePayments" description="Conecta Wompi o ePayco y recibe pagos confirmados automáticamente. Disponible desde el plan Pro." />
        <Alert v-else-if="!auth.hasRole('OWNER')" variant="info">Solo el propietario del comercio puede configurar la pasarela de pagos.</Alert>
        <form v-else id="gw-form" class="space-y-4" novalidate @submit="saveGateway">
          <Alert v-if="merchant.paymentGateway" variant="success" :icon="CheckCircle2" title="Pasarela conectada">
            {{ merchant.paymentGateway.provider === 'WOMPI' ? 'Wompi' : 'ePayco' }} · llave pública {{ merchant.paymentGateway.publicKey }}. Para cambiarla, escribe las nuevas llaves.
          </Alert>
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField label="Proveedor" for="gw-provider">
              <Select id="gw-provider" v-model="provider" :options="providerOptions" />
            </FormField>
            <FormField label="Llave pública" for="gw-pub" :error="gw.errors.value.publicKey">
              <Input id="gw-pub" v-model="publicKey" v-bind="publicKeyAttrs" autocomplete="off" spellcheck="false" placeholder="pub_prod_…" :invalid="!!gw.errors.value.publicKey" />
            </FormField>
            <FormField label="Llave privada" for="gw-priv" :error="gw.errors.value.privateKey">
              <Input id="gw-priv" v-model="privateKey" v-bind="privateKeyAttrs" type="password" autocomplete="new-password" spellcheck="false" :invalid="!!gw.errors.value.privateKey" />
            </FormField>
            <FormField label="Secreto de eventos (webhook)" for="gw-events" :error="gw.errors.value.eventsSecret">
              <Input id="gw-events" v-model="eventsSecret" v-bind="eventsSecretAttrs" type="password" autocomplete="new-password" spellcheck="false" :invalid="!!gw.errors.value.eventsSecret" />
            </FormField>
            <FormField v-if="provider === 'WOMPI'" label="Secreto de integridad" for="gw-integrity" :error="gw.errors.value.integritySecret">
              <Input id="gw-integrity" v-model="integritySecret" v-bind="integritySecretAttrs" type="password" autocomplete="new-password" spellcheck="false" :invalid="!!gw.errors.value.integritySecret" />
            </FormField>
          </div>
          <Alert v-if="provider === 'WOMPI'" variant="info" title="En tu panel de Wompi">
            Copia las llaves desde Desarrolladores › Llaves y secretos (las de pruebas empiezan por pub_test_). En "URL de eventos" pega:
            <code class="mt-1 block select-all break-all rounded bg-muted px-2 py-1 font-mono text-xs">{{ wompiEventsUrl }}</code>
          </Alert>
          <p class="flex items-start gap-2 text-xs text-fg-muted">
            <ShieldCheck class="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            Las llaves privadas se cifran (AES-256-GCM) y nunca se vuelven a mostrar. Cada cambio queda en la auditoría.
          </p>
        </form>
        <template v-if="auth.can('onlinePayments') && auth.hasRole('OWNER')" #footer>
          <Button type="submit" form="gw-form" :loading="gw.isSubmitting.value"><KeyRound class="h-4 w-4" /> {{ merchant.paymentGateway ? 'Reemplazar llaves' : 'Conectar pasarela' }}</Button>
        </template>
      </Card>
    </template>
  </div>
</template>
