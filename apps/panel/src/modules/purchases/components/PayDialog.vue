<script setup lang="ts">
import { formatCOP, type PaymentMethodOut } from '@vendeya/shared';
import { computed, reactive, ref, watch } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { allocationCheck, dueText, friendlyError, paymentPayload, paymentStatusVariant, purchasesApi, todayISO, type AllocationRow, type OpenInvoice } from '../api';
import PaidFromField from './PaidFromField.vue';

/**
 * Pagar a un proveedor: una o varias facturas a la vez, cada una por el total o una parte (abono).
 * El valor de cada factura no puede superar su saldo; el total es la suma.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ thirdPartyId: string | null; supplierName?: string; invoiceIds?: string[] }>();
const emit = defineEmits<{ paid: [r: { id: string; amount: number }] }>();

const loading = ref(false);
const invoices = ref<OpenInvoice[]>([]);
const rows = ref<AllocationRow[]>([]);
const form = reactive({ date: todayISO(), method: 'CASH' as PaymentMethodOut, fromAccountId: null as string | null, reference: '' });
const tried = ref(false);
const saving = ref(false);
const serverError = ref<string | null>(null);

watch(open, async (o) => {
  if (!o || !props.thirdPartyId) return;
  Object.assign(form, { date: todayISO(), method: 'CASH', fromAccountId: null, reference: '' });
  tried.value = false;
  serverError.value = null;
  loading.value = true;
  try {
    const r = await purchasesApi.supplierPayables(props.thirdPartyId);
    invoices.value = r.invoices.filter((i) => i.balance > 0);
    const pre = props.invoiceIds?.length ? new Set(props.invoiceIds) : null;
    rows.value = invoices.value.map((i) => ({
      invoiceId: i.id,
      label: i.supplierInvoiceNumber ?? 'Sin número',
      balance: i.balance,
      selected: pre ? pre.has(i.id) : invoices.value.length === 1,
      amount: i.balance,
    }));
  } catch (e) {
    serverError.value = friendlyError(e, 'No pudimos cargar las facturas del proveedor');
  } finally {
    loading.value = false;
  }
}, { immediate: true });

const check = computed(() => allocationCheck(rows.value));
const byId = computed(() => new Map(invoices.value.map((i) => [i.id, i])));

async function submit() {
  tried.value = true;
  serverError.value = null;
  if (!check.value.ok || !props.thirdPartyId) return;
  saving.value = true;
  try {
    const r = await purchasesApi.pay(paymentPayload(props.thirdPartyId, rows.value, form));
    toast.success('Pago registrado', `${formatCOP(r.amount ?? check.value.total)} a ${props.supplierName ?? 'tu proveedor'}`);
    emit('paid', r);
    open.value = false;
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo registrar el pago');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" :title="`Pagar a ${supplierName ?? 'proveedor'}`" description="Marca las facturas que pagas. Puedes pagar varias a la vez o abonar una parte.">
    <div v-if="loading" class="space-y-2"><Skeleton v-for="i in 3" :key="i" class="h-14" /></div>
    <form v-else id="pur-pay-form" class="space-y-5" novalidate @submit.prevent="submit">
      <p v-if="!rows.length" class="rounded-lg bg-success/5 p-4 text-sm">No le debes nada a este proveedor.</p>
      <fieldset v-else>
        <legend class="text-[13px] font-medium text-fg">Facturas por pagar</legend>
        <ul class="mt-2 divide-y divide-border rounded-lg border border-border" data-testid="pur-pay-rows">
          <li v-for="r in rows" :key="r.invoiceId" class="grid gap-2 p-3 sm:grid-cols-[auto_minmax(0,1fr)_10rem] sm:items-center">
            <Checkbox :id="`pur-pay-sel-${r.invoiceId}`" v-model="r.selected" />
            <label :for="`pur-pay-sel-${r.invoiceId}`" class="min-w-0 cursor-pointer text-sm">
              <span class="font-medium">Factura {{ r.label }}</span>
              <span class="block text-xs text-fg-muted">
                Saldo {{ formatCOP(r.balance) }} · {{ accountingDay(byId.get(r.invoiceId)?.dueDate) }}
                <Badge :variant="paymentStatusVariant(byId.get(r.invoiceId)?.paymentStatus)" class="ml-1">{{ dueText(byId.get(r.invoiceId)?.dueDate, r.balance) }}</Badge>
              </span>
            </label>
            <div>
              <Input
                :id="`pur-pay-amt-${r.invoiceId}`"
                v-model="r.amount"
                type="number"
                min="1"
                step="1"
                inputmode="numeric"
                prefix="$"
                :disabled="!r.selected"
                :aria-label="`Valor a pagar de la factura ${r.label}`"
                :invalid="tried && !!check.errors[r.invoiceId]"
              />
              <p v-if="tried && check.errors[r.invoiceId]" class="mt-1 text-xs text-danger" role="alert">{{ check.errors[r.invoiceId] }}</p>
            </div>
          </li>
        </ul>
        <p v-if="tried && check.message" class="mt-1 text-xs text-danger" role="alert">{{ check.message }}</p>
      </fieldset>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Fecha del pago" for="pur-pay-date" required><Input id="pur-pay-date" v-model="form.date" type="date" :max="todayISO()" /></FormField>
        <FormField label="Referencia" for="pur-pay-ref" optional hint="Número de la transferencia o del comprobante."><Input id="pur-pay-ref" v-model="form.reference" maxlength="80" /></FormField>
      </div>
      <PaidFromField v-model:method="form.method" v-model:account-id="form.fromAccountId" id-prefix="pur-pay-from" />
      <p class="rounded-lg bg-muted/50 p-3 text-sm" aria-live="polite" data-testid="pur-pay-total">
        Total a pagar: <strong class="tabular-nums">{{ formatCOP(check.total) }}</strong>
        <span class="text-fg-muted"> · {{ check.count }} factura{{ check.count === 1 ? '' : 's' }}</span>
      </p>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" form="pur-pay-form" :loading="saving" :disabled="!rows.length" data-testid="pur-pay-submit">Registrar pago</Button>
    </template>
  </Dialog>
</template>
