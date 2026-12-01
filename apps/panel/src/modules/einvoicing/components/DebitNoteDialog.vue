<script setup lang="ts">
import { DEBIT_NOTE_REASONS } from '@vendeya/shared';
import { computed, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { docNumber, einvoicingApi, safeEstimate, type EDocument } from '../api';
import { blankLine, lineErrors, toDraftLine, type LineForm } from '../lines';
import EDocTotals from './EDocTotals.vue';
import LinesEditor from './LinesEditor.vue';

const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ invoice: EDocument }>();
const emit = defineEmits<{ created: [doc: EDocument] }>();

const reasonOptions = Object.entries(DEBIT_NOTE_REASONS).map(([value, label]) => ({ value, label: `${value}. ${label}` }));
const reason = ref('1');
const description = ref('');
const lines = ref<LineForm[]>([blankLine()]);
const errors = ref<string[]>([]);
const busy = ref(false);

watch(open, (v) => {
  if (!v) return;
  reason.value = '1';
  description.value = '';
  lines.value = [blankLine(props.invoice.lines[0]?.taxCode ?? 'IVA_19')];
  errors.value = [];
});

const estimate = computed(() => safeEstimate(lines.value.filter((l) => l.unitPrice !== null).map(toDraftLine)));

async function submit() {
  const errs = lineErrors(lines.value);
  if (description.value.trim().length < 3) errs.unshift('Describe brevemente el motivo de la nota.');
  errors.value = errs;
  if (errs.length) return;
  busy.value = true;
  try {
    const doc = await einvoicingApi.debitNote(props.invoice.id, {
      reason: reason.value,
      description: description.value.trim(),
      lines: lines.value.map(toDraftLine).map(({ description: d, quantity, unitPriceGross, taxCode }) => ({ description: d, quantity, unitPriceGross, taxCode })),
    });
    toast.success('Nota débito enviada a la DIAN', 'Te avisamos cuando quede aceptada.');
    open.value = false;
    emit('created', doc);
  } catch (e) {
    notifyError(e, 'No se pudo crear la nota débito');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Nota débito a la factura ${docNumber(invoice)}`" description="Cobra un valor adicional (intereses, gastos o un ajuste de precio)." size="xl">
    <div class="space-y-4">
      <FormField label="Concepto de corrección (DIAN)" for="dn-reason"><Select id="dn-reason" v-model="reason" :options="reasonOptions" /></FormField>
      <FormField label="Descripción" for="dn-desc" required><Textarea id="dn-desc" v-model="description" :rows="2" maxlength="500" /></FormField>
      <LinesEditor v-model="lines" :discount="false" :max="50" />
      <Alert v-if="errors.length" variant="danger" title="Revisa la nota">
        <ul class="list-disc pl-4"><li v-for="e in errors" :key="e">{{ e }}</li></ul>
      </Alert>
      <div v-if="estimate" class="rounded-lg bg-muted/40 p-4">
        <p class="mb-2 text-sm font-medium">Resultado de la nota (estimado)</p>
        <EDocTotals :line-extension="estimate.lineExtension" :tax-subtotals="estimate.taxSubtotals" :tax-total="estimate.taxTotal" :payable="estimate.payable" estimate />
      </div>
    </div>
    <template #footer>
      <Button variant="outline" @click="open = false">Cancelar</Button>
      <Button :loading="busy" @click="submit">Emitir nota débito</Button>
    </template>
  </Dialog>
</template>
