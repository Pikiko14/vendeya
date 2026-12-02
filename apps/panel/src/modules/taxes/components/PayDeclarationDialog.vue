<script setup lang="ts">
import { formatCOP, type TaxObligation } from '@vendeya/shared';
import { CheckCircle2, FileText, X } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import FileDrop from '@/modules/purchases/components/FileDrop.vue';
import PaidFromField from '@/modules/purchases/components/PaidFromField.vue';
import { ATTACH_ACCEPT, attachmentError, friendlyError, obligationShort, payErrors, payPayload, periodLabel, taxesApi, todayISO, type Declaration, type PayForm } from '../api';
import TaxLink from './TaxLink.vue';

/**
 * Registrar el pago de una declaración presentada: fecha, valor (lo declarado + intereses de mora), de dónde salió
 * el dinero y el recibo. VendeYa crea solo el egreso contable y lo enlaza.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ obligation: TaxObligation; period: string; amountDue: number; filedAt?: string | null; jurisdiction?: string | null; jurisdictionName?: string | null }>();
const municipal = computed(() => props.obligation === 'ICA' || props.obligation === 'RETEICA');
const emit = defineEmits<{ paid: [d: Declaration] }>();

const form = reactive<PayForm>({ paidAt: todayISO(), interest: 0, method: 'TRANSFER', fromAccountId: null, reference: '' });
const file = ref<File | null>(null);
const fileError = ref<string | null>(null);
const tried = ref(false);
const saving = ref(false);
const serverError = ref<string | null>(null);
const result = ref<Declaration | null>(null);
const attachWarning = ref<string | null>(null);

watch(
  open,
  (o) => {
    if (!o) return;
    Object.assign(form, { paidAt: todayISO(), interest: 0, method: 'TRANSFER', fromAccountId: null, reference: '' });
    file.value = null;
    fileError.value = null;
    tried.value = false;
    serverError.value = null;
    result.value = null;
    attachWarning.value = null;
  },
  { immediate: true },
);

const errors = computed(() => payErrors(form, { amountDue: props.amountDue, filedAt: props.filedAt, today: todayISO() }));
const total = computed(() => props.amountDue + (form.interest ?? 0));

function pick(files: File[]) {
  const f = files[0];
  if (!f) return;
  fileError.value = attachmentError(f);
  file.value = fileError.value ? null : f;
}

async function submit() {
  tried.value = true;
  serverError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    let d = await taxesApi.pay(props.obligation, props.period, payPayload(form, props.amountDue), props.jurisdiction);
    if (file.value) {
      try {
        d = { ...d, ...(await taxesApi.attach(props.obligation, props.period, file.value, 'RECEIPT', props.jurisdiction)), posting: d.posting };
      } catch (e) {
        attachWarning.value = `El pago quedó registrado, pero no pudimos subir el recibo: ${friendlyError(e, 'intenta de nuevo')}`;
      }
    }
    result.value = d;
    emit('paid', d);
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo registrar el pago');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" :title="`Registrar pago · ${obligationShort(obligation, jurisdictionName)} de ${periodLabel(period)}`" :description="municipal ? 'Hazlo cuando ya hayas pagado en el banco o en la Secretaría de Hacienda del municipio.' : 'Hazlo cuando ya hayas pagado en el banco o en la DIAN (recibo 490).'">
    <div v-if="result" class="space-y-4" data-testid="pay-done" aria-live="polite">
      <p class="flex items-start gap-2 rounded-lg bg-success/5 p-3 text-sm">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span>Listo: la declaración quedó <strong>pagada</strong> ({{ formatCOP(result.paidAmount ?? total) }}).</span>
      </p>
      <p v-if="result.paymentVoucher" class="text-sm" data-testid="pay-voucher">
        Creamos automáticamente el egreso en tu contabilidad:
        <TaxLink :to="result.paymentVoucher.link ?? `/contabilidad/comprobantes/${result.paymentVoucher.id}`">{{ result.paymentVoucher.number }}</TaxLink>
      </p>
      <Alert v-else-if="result.posting?.status === 'PENDING'" variant="warning" title="El egreso quedó pendiente">
        {{ result.posting.reason || 'Lo intentaremos de nuevo; también puedes reintentarlo desde la declaración.' }}
      </Alert>
      <Alert v-if="attachWarning" variant="warning">{{ attachWarning }}</Alert>
    </div>
    <form v-else id="tax-pay-form" class="space-y-4" novalidate @submit.prevent="submit">
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Fecha del pago" for="tax-pay-date" required :error="tried ? errors.paidAt : null">
          <Input id="tax-pay-date" v-model="form.paidAt" type="date" :min="filedAt ?? undefined" :max="todayISO()" :invalid="tried && !!errors.paidAt" />
        </FormField>
        <FormField label="Intereses de mora" for="tax-pay-interest" optional :error="tried ? errors.interest : null" hint="Solo si pagaste después del vencimiento.">
          <Input id="tax-pay-interest" v-model="form.interest" type="number" min="0" step="1000" inputmode="numeric" prefix="$" :invalid="tried && !!errors.interest" />
        </FormField>
      </div>
      <PaidFromField v-model:method="form.method" v-model:account-id="form.fromAccountId" id-prefix="tax-pay-from" />
      <FormField label="Referencia" for="tax-pay-ref" optional :error="tried ? errors.reference : null" :hint="municipal ? 'Número del recibo de pago o de la transacción.' : 'Número del recibo 490 o de la transacción.'">
        <Input id="tax-pay-ref" v-model="form.reference" maxlength="80" />
      </FormField>
      <div>
        <p class="mb-1 text-[13px] font-medium">Recibo de pago <span class="font-normal text-fg-muted">(opcional, PDF o foto, hasta 5 MB)</span></p>
        <div v-if="file" class="flex items-center gap-2 rounded-lg border border-border p-3 text-sm" data-testid="pay-attachment">
          <FileText class="h-4 w-4 text-primary" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Quitar el archivo" @click="file = null"><X class="h-4 w-4" aria-hidden="true" /></Button>
        </div>
        <FileDrop v-else :accept="ATTACH_ACCEPT" title="Arrastra el recibo o elígelo" @files="pick" />
        <p v-if="fileError" class="mt-1 text-xs text-danger" role="alert">{{ fileError }}</p>
      </div>
      <p class="rounded-lg bg-muted/50 p-3 text-sm" aria-live="polite" data-testid="pay-total">
        Total pagado: <strong class="tabular-nums">{{ formatCOP(total) }}</strong>
        <span class="text-fg-muted"> · declarado {{ formatCOP(amountDue) }}<template v-if="form.interest"> + intereses {{ formatCOP(form.interest) }}</template></span>
      </p>
      <p v-if="tried && errors.amount" class="text-sm text-danger" role="alert">{{ errors.amount }}</p>
      <p class="text-xs text-fg-muted">Al guardar creamos solo el egreso contable del pago y lo verás enlazado aquí.</p>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <template v-if="result"><Button @click="open = false">Cerrar</Button></template>
      <template v-else>
        <Button variant="ghost" @click="open = false">Cancelar</Button>
        <Button type="submit" form="tax-pay-form" :loading="saving" data-testid="pay-submit">Registrar pago</Button>
      </template>
    </template>
  </Dialog>
</template>
