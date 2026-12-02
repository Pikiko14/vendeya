<script setup lang="ts">
import { formatCOP, type TaxObligation } from '@vendeya/shared';
import { CheckCircle2, FileText, X } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import FileDrop from '@/modules/purchases/components/FileDrop.vue';
import { ATTACH_ACCEPT, attachmentError, fileErrors, filePayload, friendlyError, hasSaldoAFavor, obligationShort, periodLabel, RESULT_CASILLAS, settlesOnFile, taxesApi, todayISO, type Declaration, type FileForm } from '../api';
import TaxLink from './TaxLink.vue';

/**
 * Registrar que la declaración ya se presentó en la DIAN: número del formulario, fecha, valores que quedaron y la
 * copia del formulario en PDF. Al guardar, VendeYa crea solo el movimiento contable del cierre (IVA) y lo enlaza.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{
  obligation: TaxObligation;
  period: string;
  /** Último día del periodo (se presenta después). */
  periodEnd?: string | null;
  /** Valores del borrador (casilla 88/87 a pagar, 93 saldo a favor). */
  draftAmountDue: number;
  draftSaldoAFavor?: number;
  reteIvaPeriods?: string[];
  /** ICA y ReteICA: municipio de la declaración. */
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
}>();
const emit = defineEmits<{ filed: [d: Declaration] }>();
const favor = computed(() => hasSaldoAFavor(props.obligation));
const casillas = computed(() => RESULT_CASILLAS[props.obligation]);
const municipal = computed(() => props.obligation === 'ICA' || props.obligation === 'RETEICA');

const form = reactive<FileForm>({ formNumber: '', filedAt: todayISO(), amountDue: 0, saldoAFavor: 0, notes: '' });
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
    Object.assign(form, { formNumber: '', filedAt: todayISO(), amountDue: props.draftAmountDue, saldoAFavor: props.draftSaldoAFavor ?? 0, notes: '' });
    file.value = null;
    fileError.value = null;
    tried.value = false;
    serverError.value = null;
    result.value = null;
    attachWarning.value = null;
  },
  { immediate: true },
);

const errors = computed(() => fileErrors(form, { periodEnd: props.periodEnd, today: todayISO(), obligation: props.obligation }));
const changed = computed(() => form.amountDue !== props.draftAmountDue || (favor.value && form.saldoAFavor !== (props.draftSaldoAFavor ?? 0)));
const title = computed(() => `Registrar presentación · ${obligationShort(props.obligation, props.jurisdictionName)} de ${periodLabel(props.period)}`);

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
    let d = await taxesApi.file(props.obligation, props.period, filePayload(form, props.obligation, props.reteIvaPeriods), props.jurisdiction);
    if (file.value) {
      try {
        d = { ...d, ...(await taxesApi.attach(props.obligation, props.period, file.value, 'FORM', props.jurisdiction)), posting: d.posting };
      } catch (e) {
        attachWarning.value = `La presentación quedó registrada, pero no pudimos subir el PDF: ${friendlyError(e, 'intenta de nuevo')}`;
      }
    }
    result.value = d;
    emit('filed', d);
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo registrar la presentación');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" :title="title" :description="municipal ? `Hazlo después de presentarla ante la Secretaría de Hacienda de ${jurisdictionName ?? 'tu municipio'}. Copia los datos de la declaración presentada.` : 'Hazlo después de presentarla en el portal de la DIAN. Copia los datos del formulario que te devolvió la DIAN.'">
    <div v-if="result" class="space-y-4" data-testid="file-done" aria-live="polite">
      <p class="flex items-start gap-2 rounded-lg bg-success/5 p-3 text-sm">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span>Listo: la declaración quedó como <strong>presentada</strong> (formulario {{ result.formNumber }}).</span>
      </p>
      <p v-if="result.settlementVoucher" class="text-sm" data-testid="file-voucher">
        Creamos automáticamente el movimiento contable del cierre:
        <TaxLink :to="result.settlementVoucher.link ?? `/contabilidad/comprobantes/${result.settlementVoucher.id}`">{{ result.settlementVoucher.number }}</TaxLink>
      </p>
      <Alert v-else-if="result.posting?.status === 'PENDING'" variant="warning" title="El movimiento contable quedó pendiente">
        {{ result.posting.reason || 'Lo intentaremos de nuevo; también puedes reintentarlo desde la declaración.' }}
      </Alert>
      <p v-else-if="!settlesOnFile(obligation)" class="text-sm text-fg-muted">Los valores ya están en tu contabilidad; el movimiento se crea cuando registres el pago.</p>
      <Alert v-if="attachWarning" variant="warning">{{ attachWarning }}</Alert>
      <p v-if="(result.amountDue ?? 0) > 0" class="text-sm">Siguiente paso: cuando pagues {{ formatCOP(result.amountDue ?? 0) }} en el banco o en la DIAN, registra el pago.</p>
    </div>
    <form v-else id="tax-file-form" class="space-y-4" novalidate @submit.prevent="submit">
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Número del formulario" for="tax-file-number" required :error="tried ? errors.formNumber : null" :hint="municipal ? 'El número o radicado de la declaración, solo dígitos.' : 'El número que asigna la DIAN (MUISCA), solo dígitos.'">
          <Input id="tax-file-number" v-model="form.formNumber" inputmode="numeric" maxlength="20" autocomplete="off" :invalid="tried && !!errors.formNumber" data-testid="file-number" />
        </FormField>
        <FormField label="Fecha de presentación" for="tax-file-date" required :error="tried ? errors.filedAt : null">
          <Input id="tax-file-date" v-model="form.filedAt" type="date" :max="todayISO()" :invalid="tried && !!errors.filedAt" />
        </FormField>
        <FormField :label="`Valor a pagar (casilla ${casillas.pay})`" for="tax-file-amount" :error="tried ? errors.amountDue : null" hint="Viene del borrador; cámbialo si en la DIAN quedó distinto.">
          <Input id="tax-file-amount" v-model="form.amountDue" type="number" min="0" step="1000" inputmode="numeric" prefix="$" :invalid="tried && !!errors.amountDue" />
        </FormField>
        <FormField v-if="favor" :label="`Saldo a favor (casilla ${casillas.favor})`" for="tax-file-favor" :error="tried ? errors.saldoAFavor : null">
          <Input id="tax-file-favor" v-model="form.saldoAFavor" type="number" min="0" step="1000" inputmode="numeric" prefix="$" :invalid="tried && !!errors.saldoAFavor" />
        </FormField>
      </div>
      <p v-if="changed" class="rounded-lg bg-warning/10 p-3 text-xs" role="status">Los valores son distintos al borrador. Guardaremos los que escribiste (los que quedaron en la DIAN).</p>
      <FormField label="Notas" for="tax-file-notes" optional :error="tried ? errors.notes : null">
        <Textarea id="tax-file-notes" v-model="form.notes" :rows="2" maxlength="500" />
      </FormField>
      <div>
        <p class="mb-1 text-[13px] font-medium">Copia del formulario presentado <span class="font-normal text-fg-muted">(opcional, PDF o foto, hasta 5 MB)</span></p>
        <div v-if="file" class="flex items-center gap-2 rounded-lg border border-border p-3 text-sm" data-testid="file-attachment">
          <FileText class="h-4 w-4 text-primary" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Quitar el archivo" @click="file = null"><X class="h-4 w-4" aria-hidden="true" /></Button>
        </div>
        <FileDrop v-else :accept="ATTACH_ACCEPT" title="Arrastra el PDF del formulario o elígelo" @files="pick" />
        <p v-if="fileError" class="mt-1 text-xs text-danger" role="alert">{{ fileError }}</p>
      </div>
      <p class="rounded-lg bg-muted/50 p-3 text-xs text-fg-muted">
        <template v-if="obligation === 'IVA'">Al guardar creamos solo el movimiento contable del cierre del IVA (pasa el IVA del periodo a «IVA por pagar» o a saldo a favor) y lo verás enlazado aquí.</template>
        <template v-else-if="obligation === 'ICA'">Al guardar registramos solo el gasto del ICA (con avisos y bomberil), descontamos las retenciones de ICA que te hicieron y dejamos el valor a pagar o el saldo a favor. Lo verás enlazado aquí.</template>
        <template v-else-if="obligation === 'SIMPLE_ANUAL'">Al guardar creamos solo el movimiento del SIMPLE del año: aplica los anticipos que pagaste y deja el valor a pagar o el saldo a favor. Lo verás enlazado aquí.</template>
        <template v-else>Al guardar la marcamos como presentada. El movimiento contable se crea cuando registres el pago.</template>
      </p>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <template v-if="result"><Button @click="open = false">Cerrar</Button></template>
      <template v-else>
        <Button variant="ghost" @click="open = false">Cancelar</Button>
        <Button type="submit" form="tax-file-form" :loading="saving" data-testid="file-submit">Registrar presentación</Button>
      </template>
    </template>
  </Dialog>
</template>
