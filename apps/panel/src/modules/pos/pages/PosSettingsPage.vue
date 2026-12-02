<script setup lang="ts">
import { formatCOP, POS_CASH_DIFF_SUPERVISOR_THRESHOLD, POS_DISCOUNT_SUPERVISOR_PCT } from '@vendeya/shared';
import { Save } from 'lucide-vue-next';
import { onMounted, reactive, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { posApi, type PosSettings } from '../api';
import SupervisorPinForm from '../components/SupervisorPinForm.vue';
import FiscalMissingNotices from '@/modules/fiscal/components/FiscalMissingNotices.vue';

const state = ref<'loading' | 'ready' | 'unavailable'>('loading');
const form = reactive({ discountSupervisorPct: POS_DISCOUNT_SUPERVISOR_PCT as number | null, defaultDocument: 'POS' as PosSettings['defaultDocument'], receiptFooter: '', allowOversell: false, cashDiffSupervisorThreshold: POS_CASH_DIFF_SUPERVISOR_THRESHOLD as number | null });
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const docOptions = [
  { value: 'POS' as const, label: 'Documento equivalente POS electrónico' },
  { value: 'NONE' as const, label: 'Solo tirilla (sin documento DIAN)' },
];

// Al corregir el valor se quita el error y vuelve la ayuda.
watch(
  () => form.cashDiffSupervisorThreshold,
  () => {
    if (errors.value.cashDiffSupervisorThreshold) errors.value = { ...errors.value, cashDiffSupervisorThreshold: '' };
  },
);

function apply(s: PosSettings) {
  form.discountSupervisorPct = s.discountSupervisorPct;
  form.defaultDocument = s.defaultDocument;
  form.receiptFooter = s.receiptFooter ?? '';
  form.allowOversell = !!s.allowOversell;
  form.cashDiffSupervisorThreshold = s.cashDiffSupervisorThreshold ?? POS_CASH_DIFF_SUPERVISOR_THRESHOLD;
}

onMounted(async () => {
  try {
    apply(await posApi.settings());
    state.value = 'ready';
  } catch {
    state.value = 'unavailable';
  }
});

async function save() {
  const e: Record<string, string> = {};
  const pct = form.discountSupervisorPct;
  if (pct === null || !Number.isInteger(pct) || pct < 0 || pct > 100) e.discountSupervisorPct = 'Escribe un porcentaje entero entre 0 y 100';
  const limit = form.cashDiffSupervisorThreshold;
  if (limit === null || !Number.isInteger(limit) || limit < 0 || limit > 100_000_000) e.cashDiffSupervisorThreshold = 'Escribe un valor en pesos, sin decimales (0 o más)';
  if (form.receiptFooter.length > 300) e.receiptFooter = 'Máximo 300 caracteres';
  else if (/[<>]/.test(form.receiptFooter)) e.receiptFooter = 'El texto no puede tener < ni >';
  errors.value = e;
  if (Object.keys(e).length) return;
  saving.value = true;
  try {
    apply(await posApi.updateSettings({ discountSupervisorPct: pct!, defaultDocument: form.defaultDocument, receiptFooter: form.receiptFooter.trim(), allowOversell: form.allowOversell, cashDiffSupervisorThreshold: limit! }));
    toast.success('Configuración guardada', 'La caja la toma la próxima vez que se sincronice.');
  } catch (err) {
    notifyError(err, 'No se pudo guardar la configuración');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Configuración del POS" description="Tu PIN de supervisor y las reglas de la caja." />
    <!-- Datos del emisor que salen en el recibo (razón social, NIT, dirección, régimen) y bolsas: Datos fiscales. -->
    <FiscalMissingNotices module="pos" />

    <Card title="Mi PIN de supervisor" description="Lo pide la caja para autorizar descuentos por encima del límite, anular ventas y cerrar caja con una diferencia grande. Es personal: cada propietario o administrador define el suyo.">
      <div class="mt-4"><SupervisorPinForm /></div>
    </Card>

    <Card title="Reglas de la caja">
      <div v-if="state === 'loading'" class="mt-4"><Skeleton :lines="3" /></div>
      <Alert v-else-if="state === 'unavailable'" variant="info" class="mt-4">Por ahora la caja usa los valores por defecto: descuentos de más del {{ POS_DISCOUNT_SUPERVISOR_PCT }} % requieren supervisor.</Alert>
      <form v-else class="mt-4 space-y-4" novalidate @submit.prevent="save">
        <FormField label="Descuento máximo sin supervisor" for="pos-pct" :error="errors.discountSupervisorPct" hint="Por encima de este porcentaje del total, la caja pide el PIN de un supervisor.">
          <Input id="pos-pct" v-model="form.discountSupervisorPct" type="number" min="0" max="100" step="1" suffix="%" class="w-40" :invalid="!!errors.discountSupervisorPct" />
        </FormField>
        <FormField
          label="Diferencia máxima al cerrar caja sin supervisor"
          for="pos-cash-diff"
          :error="errors.cashDiffSupervisorThreshold"
          :hint="form.cashDiffSupervisorThreshold === 0 ? 'Con 0, cualquier faltante o sobrante pide el PIN de un supervisor y el motivo.' : `Si al cerrar falta o sobra más de ${formatCOP(form.cashDiffSupervisorThreshold ?? 0)} en efectivo, la caja pide el PIN de un supervisor y el motivo. Con 0 lo pide siempre que haya diferencia.`"
        >
          <Input id="pos-cash-diff" v-model="form.cashDiffSupervisorThreshold" type="number" min="0" step="1000" inputmode="numeric" prefix="$" class="w-48" :invalid="!!errors.cashDiffSupervisorThreshold" />
        </FormField>
        <FormField label="Documento por defecto" for="pos-doc" hint="El cajero puede cambiarlo en cada venta (por ejemplo, factura con datos del cliente).">
          <Select id="pos-doc" v-model="form.defaultDocument" :options="docOptions" />
        </FormField>
        <FormField label="Mensaje al pie de la tirilla" for="pos-footer" :error="errors.receiptFooter" optional>
          <Textarea id="pos-footer" v-model="form.receiptFooter" :rows="2" maxlength="300" :invalid="!!errors.receiptFooter" />
        </FormField>
        <div class="rounded-lg border border-border p-3">
          <Switch id="pos-oversell" v-model="form.allowOversell" label="Permitir vender sin stock" />
          <p class="mt-1 text-xs text-fg-muted">
            Apagado (recomendado): la caja no deja vender más de lo disponible en la sede. Encendido: permite vender aunque no haya existencias y marca cada venta como «sobreventa» con una alerta para revisar el inventario. Los productos «bajo pedido» siempre se pueden vender.
          </p>
          <Alert v-if="form.allowOversell" variant="warning" class="mt-2">Con esto encendido el inventario puede quedar descuadrado. Revisa las alertas de sobreventa en el reporte del turno.</Alert>
        </div>
        <Button type="submit" :loading="saving"><Save class="h-4 w-4" /> Guardar</Button>
      </form>
    </Card>
  </div>
</template>
