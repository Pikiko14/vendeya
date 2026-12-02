<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { computed, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toast } from '@/stores/toast';
import { creditNotePayload, creditNoteRowErrors, creditNoteRows, friendlyError, purchasesApi, type CreditNoteRow, type PurchaseLineView, type ReceivedDocument } from '../api';

/**
 * Registra en Compras la nota crédito electrónica del proveedor, prellenada desde el XML: se aplica sobre la
 * compra que registró la factura original (`POST /purchases/credit-notes`), con el CUDE de la nota.
 * Devolución → unidades (sale del inventario); descuento o ajuste → valor sin IVA.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ doc: ReceivedDocument }>();
const emit = defineEmits<{ registered: [r: { id: string; total: number; payableReduction: number }] }>();

const rows = ref<CreditNoteRow[]>([]);
const reason = ref('');
const returnStock = ref(false);
const purchaseLines = ref<PurchaseLineView[]>([]);
const errors = ref<Record<number, string>>({});
const formError = ref<string | null>(null);
const serverError = ref<string | null>(null);
const saving = ref(false);

const draft = computed(() => props.doc.creditNoteDraft ?? null);
const lineOptions = computed(() => [
  { value: '' as string, label: 'Elige la línea de la compra' },
  ...purchaseLines.value.map((l) => ({ value: l.id, label: `${l.lineNo}. ${l.description ?? 'Línea'}${l.base !== undefined ? ` · queda ${formatCOP(Math.max(0, (l.base ?? 0) - (l.creditedBase ?? 0)))}` : ''}` })),
]);

watch(
  open,
  async (o) => {
    if (!o || !draft.value) return;
    rows.value = creditNoteRows(draft.value);
    reason.value = draft.value.body?.reason ?? [props.doc.discrepancy?.label, props.doc.discrepancy?.description].filter(Boolean).join(': ');
    returnStock.value = draft.value.returnStock;
    errors.value = {};
    formError.value = null;
    serverError.value = null;
    purchaseLines.value = [];
    if (draft.value.invoiceId) {
      try {
        purchaseLines.value = (await purchasesApi.invoice(draft.value.invoiceId)).lines ?? [];
      } catch {
        purchaseLines.value = [];
      }
    }
  },
  { immediate: true },
);

/** Al elegir otra línea de la compra a mano, se acredita por valor (con el tope de lo que queda). */
function pickLine(r: CreditNoteRow, id: string) {
  const l = purchaseLines.value.find((x) => x.id === id);
  r.invoiceLineId = id || null;
  r.invoiceLineDescription = l?.description ?? null;
  r.available = l && l.base !== undefined ? Math.max(0, (l.base ?? 0) - (l.creditedBase ?? 0)) : null;
  r.mode = 'AMOUNT';
  if (r.quantity !== null && r.amount === null) r.amount = draft.value?.lines.find((x) => x.lineNumber === r.lineNumber)?.amount ?? null;
  r.quantity = null;
  if (id) r.include = true;
}

async function submit() {
  serverError.value = null;
  const check = creditNoteRowErrors(rows.value);
  errors.value = check.errors;
  formError.value = check.message ?? (reason.value.trim().length < 3 ? 'Escribe el motivo de la nota' : null);
  if (!check.ok || formError.value || !draft.value?.invoiceId) return;
  saving.value = true;
  try {
    const r = await purchasesApi.createCreditNote(creditNotePayload(props.doc, rows.value, { reason: reason.value, returnStock: returnStock.value }));
    toast.success(`Nota crédito ${props.doc.number} registrada: le debes ${formatCOP(r.payableReduction)} menos al proveedor`);
    emit('registered', r);
    open.value = false;
  } catch (e) {
    serverError.value = friendlyError(e, 'No pudimos registrar la nota crédito');
  } finally {
    saving.value = false;
  }
}

defineExpose({ rows, reason, returnStock, submit, pickLine });
</script>

<template>
  <Dialog v-model:open="open" :title="`Registrar nota crédito ${doc.number}`" description="La aplicamos a la compra de la factura original. Revisa las líneas antes de confirmar." size="xl">
    <form id="rcv-credit-form" class="space-y-4" novalidate @submit.prevent="submit">
      <ul v-if="draft?.warnings.length" class="list-disc space-y-1 rounded-lg bg-warning/10 p-3 pl-7 text-sm text-fg">
        <li v-for="w in draft.warnings" :key="w">{{ w }}</li>
      </ul>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <caption class="sr-only">Líneas de la nota crédito</caption>
          <thead class="text-left text-xs text-fg-muted">
            <tr>
              <th class="py-1 pr-2">Incluir</th>
              <th class="py-1 pr-2">En la nota</th>
              <th class="py-1 pr-2">Línea de la compra</th>
              <th class="py-1 text-right">Devuelve</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.lineNumber" class="border-t border-border align-top" :data-testid="`rcv-cn-row-${r.lineNumber}`">
              <td class="py-2 pr-2"><Checkbox v-model="r.include"><span class="sr-only">Incluir línea {{ r.lineNumber }}</span></Checkbox></td>
              <td class="py-2 pr-2">
                {{ r.description }}
                <span v-if="r.problem" class="block text-xs text-warning">{{ r.problem }}</span>
              </td>
              <td class="min-w-48 py-2 pr-2">
                <Select :model-value="r.invoiceLineId ?? ''" :options="lineOptions" :aria-label="`Línea de la compra para la línea ${r.lineNumber}`" @update:model-value="pickLine(r, String($event ?? ''))" />
                <span v-if="errors[r.lineNumber]" class="mt-1 block text-xs text-danger" role="alert">{{ errors[r.lineNumber] }}</span>
              </td>
              <td class="w-40 py-2 text-right">
                <Input v-if="r.mode === 'QUANTITY'" v-model="r.quantity" type="number" min="1" step="1" suffix="und." :aria-label="`Unidades devueltas de la línea ${r.lineNumber}`" />
                <Input v-else v-model="r.amount" type="number" min="1" step="1" prefix="$" :aria-label="`Valor sin IVA de la línea ${r.lineNumber}`" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <FormField label="Motivo" for="rcv-cn-reason" required>
        <Textarea id="rcv-cn-reason" v-model="reason" :rows="2" maxlength="300" />
      </FormField>
      <Switch
        id="rcv-cn-return"
        v-model="returnStock"
        label="Sacar del inventario lo devuelto"
        description="Actívalo si le devolviste mercancía al proveedor. Si es solo un descuento o ajuste de precio, déjalo apagado."
      />
      <p class="text-xs text-fg-muted">Número {{ doc.number }} · CUDE {{ doc.cufe.slice(0, 16) }}… (queda guardado en la nota de Compras).</p>
      <p v-if="formError" class="text-sm text-danger" role="alert">{{ formError }}</p>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert" data-testid="rcv-cn-error">{{ serverError }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" form="rcv-credit-form" :loading="saving" data-testid="rcv-cn-confirm">Registrar nota crédito</Button>
    </template>
  </Dialog>
</template>
