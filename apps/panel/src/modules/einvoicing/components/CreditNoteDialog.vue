<script setup lang="ts">
import { CREDIT_NOTE_REASONS } from '@vendeya/shared';
import { Minus, Plus } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { clampCreditQty, creditNoteEstimate, docNumber, einvoicingApi, remainingQty, type EDocument } from '../api';
import EDocTotals from './EDocTotals.vue';

const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ invoice: EDocument }>();
const emit = defineEmits<{ created: [doc: EDocument] }>();

const reasonOptions = Object.entries(CREDIT_NOTE_REASONS).map(([value, label]) => ({ value, label: `${value}. ${label}` }));
const reason = ref<string>('1');
const description = ref('');
const full = ref(false);
const qty = reactive<Record<number, number>>({});
const busy = ref(false);
const error = ref<string | null>(null);

const creditable = computed(() => props.invoice.lines.filter((l) => remainingQty(l) > 0));
const fullyCredited = computed(() => !creditable.value.length);

watch(open, (v) => {
  if (!v) return;
  reason.value = '1';
  description.value = '';
  full.value = false;
  error.value = null;
  for (const k of Object.keys(qty)) delete qty[Number(k)];
});
// "Anulación" siempre es total.
watch(reason, (r) => {
  if (r === '2') full.value = true;
});

function setQty(lineNumber: number, v: number) {
  const line = props.invoice.lines.find((l) => l.lineNumber === lineNumber);
  if (line) qty[lineNumber] = clampCreditQty(v, line);
}

const estimate = computed(() => {
  if (full.value) {
    const all = Object.fromEntries(props.invoice.lines.map((l) => [l.lineNumber, remainingQty(l)]));
    return creditNoteEstimate(props.invoice.lines, all);
  }
  try {
    return creditNoteEstimate(props.invoice.lines, qty);
  } catch {
    return null;
  }
});

async function submit() {
  error.value = null;
  if (description.value.trim().length < 3) return (error.value = 'Describe brevemente el motivo de la nota.');
  const lines = Object.entries(qty)
    .map(([lineNumber, quantity]) => ({ lineNumber: Number(lineNumber), quantity }))
    .filter((l) => l.quantity > 0);
  if (!full.value && !lines.length) return (error.value = 'Elige al menos una línea y la cantidad a devolver.');
  busy.value = true;
  try {
    const doc = await einvoicingApi.creditNote(props.invoice.id, { reason: reason.value, description: description.value.trim(), ...(full.value ? { full: true } : { lines }) });
    toast.success('Nota crédito enviada a la DIAN', 'Te avisamos cuando quede aceptada.');
    open.value = false;
    emit('created', doc);
  } catch (e) {
    notifyError(e, 'No se pudo crear la nota crédito');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Nota crédito a la factura ${docNumber(invoice)}`" description="Corrige o anula la factura. El documento original no se modifica." size="lg">
    <Alert v-if="fullyCredited" variant="info">Esta factura ya fue acreditada por completo.</Alert>
    <div v-else class="space-y-4">
      <FormField label="Concepto de corrección (DIAN)" for="cn-reason">
        <Select id="cn-reason" v-model="reason" :options="reasonOptions" />
      </FormField>
      <Switch id="cn-full" v-model="full" :disabled="reason === '2'" label="Nota por el total pendiente" description="Devuelve todas las unidades que aún no tienen nota crédito." />
      <fieldset v-if="!full">
        <legend class="mb-2 text-[13px] font-medium text-fg">Unidades a devolver por línea</legend>
        <ul class="divide-y divide-border rounded-lg border border-border">
          <li v-for="l in invoice.lines" :key="l.lineNumber" class="flex flex-wrap items-center gap-3 px-3 py-2">
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ l.lineNumber }}. {{ l.description }}</p>
              <p class="text-xs text-fg-muted">Facturadas {{ l.quantity }} · disponibles para devolver {{ remainingQty(l) }}</p>
            </div>
            <div class="flex items-center gap-1" role="group" :aria-label="`Cantidad a devolver de ${l.description}`">
              <Button size="icon-sm" variant="outline" :disabled="!qty[l.lineNumber]" :aria-label="`Quitar una unidad de ${l.description}`" @click="setQty(l.lineNumber, (qty[l.lineNumber] ?? 0) - 1)"><Minus class="h-4 w-4" /></Button>
              <input
                :value="qty[l.lineNumber] ?? 0"
                type="number"
                inputmode="numeric"
                min="0"
                :max="remainingQty(l)"
                :disabled="!remainingQty(l)"
                class="h-8 w-14 rounded-lg border border-border bg-surface text-center text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                :aria-label="`Unidades a devolver de ${l.description}`"
                @change="setQty(l.lineNumber, Number(($event.target as HTMLInputElement).value)), (($event.target as HTMLInputElement).value = String(qty[l.lineNumber] ?? 0))"
              />
              <Button size="icon-sm" variant="outline" :disabled="(qty[l.lineNumber] ?? 0) >= remainingQty(l)" :aria-label="`Agregar una unidad de ${l.description}`" @click="setQty(l.lineNumber, (qty[l.lineNumber] ?? 0) + 1)"><Plus class="h-4 w-4" /></Button>
            </div>
          </li>
        </ul>
      </fieldset>
      <FormField label="Descripción" for="cn-desc" :error="error" required>
        <Textarea id="cn-desc" v-model="description" :rows="2" maxlength="500" placeholder="Ej.: el cliente devolvió 2 camisetas talla M" />
      </FormField>
      <div v-if="estimate" class="rounded-lg bg-muted/40 p-4">
        <p class="mb-2 text-sm font-medium">Resultado de la nota (estimado)</p>
        <EDocTotals :line-extension="estimate.lineExtension" :tax-subtotals="estimate.taxSubtotals" :tax-total="estimate.taxTotal" :payable="estimate.payable" estimate />
      </div>
    </div>
    <template #footer>
      <Button variant="outline" @click="open = false">Cancelar</Button>
      <Button :loading="busy" :disabled="fullyCredited" @click="submit">Emitir nota crédito</Button>
    </template>
  </Dialog>
</template>
