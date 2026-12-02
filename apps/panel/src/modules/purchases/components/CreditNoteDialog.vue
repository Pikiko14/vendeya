<script setup lang="ts">
import { baseQuantity, formatCOP, formatQuantity, fractionalQuantityMessage } from '@vendeya/shared';
import { computed, reactive, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toast } from '@/stores/toast';
import { friendlyError, isInt, isQty, purchasesApi, todayISO, type CreditNoteInput, type PurchaseInvoice } from '../api';

/** Nota crédito o devolución al proveedor sobre una compra: unidades devueltas (mercancía) o valor a descontar (gastos). */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ invoice: PurchaseInvoice }>();
const emit = defineEmits<{ saved: [] }>();

const form = reactive({ supplierNoteNumber: '', issueDate: todayISO(), reason: '', cufe: '', returnStock: true });
const values = ref<Record<string, number | null>>({});
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const serverError = ref<string | null>(null);

const lines = computed(() =>
  props.invoice.lines.map((l) => ({
    ...l,
    product: !!l.variantId,
    factor: l.unitFactor ?? 1,
    unitLabel: l.unitName ?? 'unidades',
    // En la unidad de compra (12,5 kg): lo comprado menos lo devuelto, desde las unidades del inventario.
    maxQty: Math.max(0, Math.round((((l.baseQuantity ?? l.quantity) - (l.returnedBaseQty ?? l.returnedQty ?? 0)) / (l.unitFactor ?? 1)) * 1000) / 1000),
    maxAmount: Math.max(0, (l.base ?? 0) - (l.creditedBase ?? 0)),
  })),
);

watch(open, (o) => {
  if (!o) return;
  Object.assign(form, { supplierNoteNumber: '', issueDate: todayISO(), reason: '', cufe: '', returnStock: true });
  values.value = {};
  errors.value = {};
  serverError.value = null;
}, { immediate: true });

function build(): CreditNoteInput | null {
  const e: Record<string, string> = {};
  if (!/^[0-9A-Za-z\-/ .]{1,40}$/.test(form.supplierNoteNumber.trim())) e.number = 'Escribe el número de la nota del proveedor';
  if (form.reason.trim().length < 3) e.reason = 'Cuéntanos el motivo';
  if (form.cufe.trim() && !/^[0-9a-fA-F]{40,128}$/.test(form.cufe.trim())) e.cufe = 'CUFE inválido';
  const out: CreditNoteInput['lines'] = [];
  for (const l of lines.value) {
    const v = values.value[l.id];
    if (v === null || v === undefined || (v as unknown) === '') continue;
    const qtyMode = l.product && form.returnStock;
    if (qtyMode ? !isQty(v) : !isInt(v) || v <= 0) e[l.id] = qtyMode ? 'Escribe la cantidad (máximo 3 decimales)' : 'Valor inválido';
    else if (qtyMode && baseQuantity(v, l.factor) === null) e[l.id] = fractionalQuantityMessage(v, l.unitLabel, l.factor);
    else if (qtyMode && v > l.maxQty) e[l.id] = `Máximo ${formatQuantity(l.maxQty)} ${l.unitLabel}`;
    else if ((!l.product || !form.returnStock) && v > l.maxAmount) e[l.id] = `Máximo ${formatCOP(l.maxAmount)}`;
    else out.push(l.product && form.returnStock ? { invoiceLineId: l.id, quantity: v } : { invoiceLineId: l.id, amount: v });
  }
  if (!out.length && !Object.keys(e).some((k) => lines.value.some((l) => l.id === k))) e.lines = 'Indica qué devuelves o cuánto te descuentan';
  errors.value = e;
  if (Object.keys(e).length) return null;
  const b: CreditNoteInput = { invoiceId: props.invoice.id, supplierNoteNumber: form.supplierNoteNumber.trim(), issueDate: form.issueDate, reason: form.reason.trim(), returnStock: form.returnStock, lines: out };
  if (form.cufe.trim()) b.cufe = form.cufe.trim();
  return b;
}

async function save() {
  serverError.value = null;
  const b = build();
  if (!b) return;
  saving.value = true;
  try {
    const r = await purchasesApi.createCreditNote(b);
    toast.success('Nota crédito registrada', `Ahora le debes ${formatCOP(r.payableReduction)} menos al proveedor.`);
    emit('saved');
    open.value = false;
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo registrar la nota crédito');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" title="Nota crédito o devolución al proveedor" description="Registra lo que le devuelves al proveedor o el descuento que te hizo después de la compra.">
    <form id="pur-cn-form" class="space-y-4" novalidate @submit.prevent="save">
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Número de la nota del proveedor" for="pur-cn-number" :error="errors.number" required><Input id="pur-cn-number" v-model="form.supplierNoteNumber" maxlength="40" :invalid="!!errors.number" /></FormField>
        <FormField label="Fecha" for="pur-cn-date" required><Input id="pur-cn-date" v-model="form.issueDate" type="date" /></FormField>
      </div>
      <FormField label="Motivo" for="pur-cn-reason" :error="errors.reason" required><Textarea id="pur-cn-reason" v-model="form.reason" :rows="2" maxlength="300" :invalid="!!errors.reason" /></FormField>
      <Switch id="pur-cn-stock" v-model="form.returnStock" label="Devuelvo mercancía" description="La mercancía sale de tu inventario. Apágalo si es solo un descuento en el precio." />
      <fieldset>
        <legend class="text-[13px] font-medium text-fg">¿Qué cambia?</legend>
        <ul class="mt-2 divide-y divide-border rounded-lg border border-border">
          <li v-for="l in lines" :key="l.id" class="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center">
            <label :for="`pur-cn-l-${l.id}`" class="text-sm">
              <span class="font-medium">{{ l.description ?? 'Producto' }}</span>
              <span class="block text-xs text-fg-muted">
                <template v-if="l.product && form.returnStock">Puedes devolver hasta {{ formatQuantity(l.maxQty) }} {{ l.unitLabel }}</template>
                <template v-else>Valor sin IVA disponible: {{ formatCOP(l.maxAmount) }}</template>
              </span>
            </label>
            <div>
              <Input :id="`pur-cn-l-${l.id}`" v-model="values[l.id]" type="number" :min="l.product && form.returnStock ? '0.001' : '1'" :step="l.product && form.returnStock ? '0.001' : '1'" :inputmode="l.product && form.returnStock ? 'decimal' : 'numeric'" :prefix="l.product && form.returnStock ? undefined : '$'" :suffix="l.product && form.returnStock ? (l.unitName ?? 'und.') : undefined" :invalid="!!errors[l.id]" />
              <p v-if="errors[l.id]" class="mt-1 text-xs text-danger" role="alert">{{ errors[l.id] }}</p>
            </div>
          </li>
        </ul>
        <p v-if="errors.lines" class="mt-1 text-xs text-danger" role="alert">{{ errors.lines }}</p>
      </fieldset>
      <FormField label="CUFE de la nota" for="pur-cn-cufe" :error="errors.cufe" optional><Input id="pur-cn-cufe" v-model="form.cufe" maxlength="128" :invalid="!!errors.cufe" /></FormField>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" form="pur-cn-form" :loading="saving">Registrar nota crédito</Button>
    </template>
  </Dialog>
</template>
