<script setup lang="ts">
import { EXPENSE_CATEGORIES, formatCOP, formatQuantity, PURCHASE_TAX_CODES, SUPPORT_DOCUMENT_INFO } from '@vendeya/shared';
import { Ban, FileCheck2, HandCoins, PackageCheck, Paperclip, Undo2 } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { dueText, friendlyError, paymentStatusVariant, purchasesApi, withholdingExplanation, type PurchaseInvoice } from '../api';
import CreditNoteDialog from '../components/CreditNoteDialog.vue';
import PayDialog from '../components/PayDialog.vue';
import { usePurchasesStore } from '../store';

/** Detalle de una compra o gasto: totales, retenciones, pagos, notas crédito, adjuntos y acciones. El bodeguero la ve sin costos. */
const route = useRoute();
const store = usePurchasesStore();
const locations = useLocationsStore();
void locations.ensure();
const inv = shallowRef<PurchaseInvoice | null>(null);
const error = ref<string | null>(null);
const payOpen = ref(false);
const cnOpen = ref(false);
const voidOpen = ref(false);
const voidReason = ref('');
const voidError = ref<string | null>(null);
const busy = ref(false);

async function load() {
  error.value = null;
  try {
    inv.value = await purchasesApi.invoice(String(route.params.id));
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar la compra');
  }
}
watch(() => route.params.id, () => route.params.id && void load(), { immediate: true });

const showCosts = computed(() => store.canView);
const isExpense = computed(() => inv.value?.type === 'EXPENSE');
const voided = computed(() => inv.value?.status === 'VOIDED');
const canPay = computed(() => store.canManage && !voided.value && (inv.value?.balance ?? 0) > 0 && !!inv.value?.supplier);
const canCredit = computed(() => store.canManage && !voided.value && inv.value?.status !== 'PENDING_RECEPTION' && !isExpense.value);
const title = computed(() => (inv.value ? (isExpense.value ? `Gasto · ${inv.value.expenseCategoryLabel ?? (inv.value.expenseCategory ? EXPENSE_CATEGORIES[inv.value.expenseCategory].label : '')}` : `Factura ${inv.value.supplierInvoiceNumber ?? ''}`) : 'Compra'));
const suggestDs = computed(() => !!inv.value?.suggestSupportDocument && !voided.value && !isExpense.value);

async function receive() {
  if (!inv.value) return;
  if (!(await confirm({ title: '¿Confirmas que llegó la mercancía?', description: 'Las unidades entran al inventario de la sede.', confirmLabel: 'Sí, llegó' }))) return;
  busy.value = true;
  try {
    await purchasesApi.receive(inv.value.id);
    toast.success('Mercancía recibida', 'Ya está en tu inventario.');
    await load();
  } catch (e) {
    toast.error(friendlyError(e));
  } finally {
    busy.value = false;
  }
}

async function doVoid() {
  if (!inv.value) return;
  voidError.value = null;
  if (voidReason.value.trim().length < 5) {
    voidError.value = 'Escribe el motivo (mínimo 5 caracteres)';
    return;
  }
  busy.value = true;
  try {
    await purchasesApi.void(inv.value.id, voidReason.value.trim());
    toast.success('Compra anulada');
    voidOpen.value = false;
    await load();
  } catch (e) {
    voidError.value = friendlyError(e, 'No se pudo anular');
  } finally {
    busy.value = false;
  }
}

async function onAttach(e: Event) {
  const el = e.target as HTMLInputElement;
  const f = el.files?.[0];
  el.value = '';
  if (!f || !inv.value) return;
  try {
    const r = await purchasesApi.attach(inv.value.id, f);
    inv.value = { ...inv.value, attachments: r.attachments };
    toast.success('Archivo adjuntado');
  } catch (err) {
    toast.error(friendlyError(err, 'No se pudo adjuntar'));
  }
}
</script>

<template>
  <div>
    <div v-if="!inv && !error" class="space-y-3"><Skeleton class="h-8 w-60" /><Skeleton class="h-48" /></div>
    <Alert v-else-if="error" variant="danger" title="No pudimos cargar la compra">{{ error }}</Alert>
    <template v-else-if="inv">
      <PageHeader :title="title" :description="`${inv.supplier?.name ?? 'Sin proveedor'}${inv.supplier?.displayDocument ? ` · ${inv.supplier.docType ?? ''} ${inv.supplier.displayDocument}` : ''}`" :back="{ name: isExpense ? 'purchases-expenses' : store.receiveOnly ? 'purchases-receive' : 'purchase-invoices' }" back-label="Volver">
        <template #actions>
          <Button v-if="inv.status === 'PENDING_RECEPTION' && store.canReceive" :loading="busy" data-testid="pur-receive" @click="receive"><PackageCheck class="h-4 w-4" /> Recibí la mercancía</Button>
          <Button v-if="canPay" data-testid="pur-pay" @click="payOpen = true"><HandCoins class="h-4 w-4" /> Pagar</Button>
          <Button v-if="canCredit" variant="outline" @click="cnOpen = true"><Undo2 class="h-4 w-4" /> Nota crédito</Button>
          <Button v-if="store.canManage && !voided" variant="ghost" @click="voidOpen = true"><Ban class="h-4 w-4" /> Anular</Button>
        </template>
      </PageHeader>

      <div class="mb-4 flex flex-wrap gap-2" aria-label="Estado">
        <Badge v-if="inv.status !== 'REGISTERED'" :variant="voided ? 'outline' : 'warning'">{{ inv.statusLabel ?? inv.status }}</Badge>
        <Badge v-if="showCosts && inv.paymentStatus && !voided" :variant="paymentStatusVariant(inv.paymentStatus)">{{ inv.paymentStatusLabel }} · {{ dueText(inv.dueDate, inv.balance ?? 0) }}</Badge>
        <Badge v-if="inv.cufe" variant="outline">Factura electrónica</Badge>
        <Badge v-if="inv.convertedFromEntry" variant="outline">Convertida desde una entrada</Badge>
      </div>

      <Alert v-if="voided" variant="warning" class="mb-4" title="Compra anulada">{{ inv.voidReason }}</Alert>
      <Alert v-if="suggestDs" variant="warning" class="mb-4" :icon="FileCheck2" title="Genera el documento soporte" data-testid="pur-detail-ds">
        {{ SUPPORT_DOCUMENT_INFO.explanation }}
        <RouterLink v-if="store.canManage" :to="{ name: 'support-doc-new', query: { compra: inv.id } }" class="ml-1 font-medium text-primary hover:underline">Crear documento soporte</RouterLink>
      </Alert>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="min-w-0 space-y-6">
          <Card :title="isExpense ? 'Detalle' : 'Productos y servicios'" :padded="false">
            <Table caption="Líneas de la compra">
              <thead>
                <tr>
                  <th>Descripción</th>
                  <th class="text-right">Cantidad</th>
                  <template v-if="showCosts">
                    <th class="text-right">Costo unitario</th>
                    <th>IVA</th>
                    <th class="text-right">Total</th>
                  </template>
                </tr>
              </thead>
              <tbody>
                <tr v-for="l in inv.lines" :key="l.id">
                  <td>
                    {{ l.description ?? 'Producto' }}
                    <span v-if="l.expenseCategoryLabel" class="block text-xs text-fg-muted">{{ l.expenseCategoryLabel }}</span>
                    <span v-if="l.supplierCode" class="block text-xs text-fg-muted">Código del proveedor: {{ l.supplierCode }}</span>
                    <span v-if="l.returnedQty" class="block text-xs text-warning">Devuelto: {{ formatQuantity(l.returnedQty) }} {{ l.unitName ?? 'und.' }}</span>
                  </td>
                  <td class="text-right tabular-nums">{{ formatQuantity(l.quantity) }}<span v-if="l.unitName" class="text-fg-muted"> {{ l.unitName }}</span><span v-if="l.unitFactor && l.unitFactor > 1" class="block text-xs text-fg-muted">{{ (l.baseQuantity ?? 0).toLocaleString('es-CO') }} en inventario</span></td>
                  <template v-if="showCosts">
                    <td class="text-right tabular-nums">{{ formatCOP(l.unitCost ?? 0) }}</td>
                    <td class="whitespace-nowrap">{{ l.taxCode ? PURCHASE_TAX_CODES[l.taxCode]?.label : '' }}</td>
                    <td class="text-right tabular-nums">{{ formatCOP(l.total ?? 0) }}</td>
                  </template>
                </tr>
              </tbody>
            </Table>
          </Card>

          <Card v-if="showCosts && (inv.payments?.length || inv.creditNotes?.length)" title="Pagos y notas crédito">
            <ul class="divide-y divide-border text-sm">
              <li v-for="p in inv.payments" :key="p.paymentId" class="flex justify-between gap-2 py-2">
                <span>Pago del {{ accountingDay(p.date) }}<template v-if="p.reference"> · {{ p.reference }}</template> <Badge v-if="p.status === 'VOIDED'" variant="outline">Anulado</Badge></span>
                <span class="tabular-nums">{{ formatCOP(p.amount) }}</span>
              </li>
              <li v-for="n in inv.creditNotes" :key="n.id" class="flex justify-between gap-2 py-2">
                <span>Nota crédito {{ n.supplierNoteNumber }} · {{ accountingDay(n.issueDate) }}</span>
                <span class="tabular-nums">−{{ formatCOP(n.payableReduction) }}</span>
              </li>
            </ul>
          </Card>

          <Card title="Adjuntos">
            <ul v-if="inv.attachments?.length" class="mb-3 space-y-1 text-sm">
              <li v-for="a in inv.attachments" :key="a.name"><a v-if="a.url" :href="a.url" target="_blank" rel="noopener" class="text-primary hover:underline">{{ a.name }}</a><span v-else>{{ a.name }}</span></li>
            </ul>
            <p v-else class="mb-3 text-sm text-fg-muted">Sin adjuntos.</p>
            <template v-if="store.canManage">
              <label for="pur-detail-file" class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-primary hover:underline"><Paperclip class="h-4 w-4" aria-hidden="true" /> Adjuntar PDF, XML o foto</label>
              <input id="pur-detail-file" type="file" class="sr-only" accept="application/pdf,.xml,text/xml,application/xml,image/*" @change="onAttach" />
            </template>
          </Card>
        </div>

        <aside v-if="showCosts" class="space-y-6">
          <Card title="Resumen">
            <dl class="space-y-1.5 text-sm">
              <div class="flex justify-between"><dt>Fecha</dt><dd>{{ accountingDay(inv.issueDate) }}</dd></div>
              <div v-if="inv.dueDate" class="flex justify-between"><dt>Vence</dt><dd>{{ accountingDay(inv.dueDate) }}</dd></div>
              <div v-if="inv.locationId" class="flex justify-between"><dt>Sede</dt><dd>{{ locations.name(inv.locationId) }}</dd></div>
              <div class="flex justify-between border-t border-border pt-1.5"><dt>{{ store.term('Valor sin IVA', 'Subtotal') }}</dt><dd class="tabular-nums">{{ formatCOP(inv.subtotal ?? 0) }}</dd></div>
              <div class="flex justify-between"><dt>IVA e impuestos</dt><dd class="tabular-nums">{{ formatCOP(inv.taxTotal ?? 0) }}</dd></div>
              <div class="flex justify-between font-medium"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(inv.total ?? 0) }}</dd></div>
              <template v-for="w in inv.withholdings ?? []" :key="`${w.kind}-${w.concept}`">
                <div class="flex justify-between text-fg-muted"><dt>{{ w.label }}</dt><dd class="tabular-nums">−{{ formatCOP(w.amount) }}</dd></div>
                <p class="text-xs text-fg-muted">{{ withholdingExplanation(w, formatCOP) }}</p>
              </template>
              <div class="flex justify-between"><dt>{{ store.term('A pagar', 'Cuenta por pagar') }}</dt><dd class="tabular-nums">{{ formatCOP(inv.payable ?? 0) }}</dd></div>
              <div v-if="inv.paidTotal" class="flex justify-between text-fg-muted"><dt>Pagado</dt><dd class="tabular-nums">−{{ formatCOP(inv.paidTotal) }}</dd></div>
              <div v-if="inv.creditedTotal" class="flex justify-between text-fg-muted"><dt>Notas crédito</dt><dd class="tabular-nums">−{{ formatCOP(inv.creditedTotal) }}</dd></div>
              <div class="flex justify-between border-t border-border pt-1.5 text-base font-semibold"><dt>Saldo</dt><dd class="tabular-nums" data-testid="pur-balance">{{ formatCOP(inv.balance ?? 0) }}</dd></div>
            </dl>
          </Card>
          <Card v-if="store.accountantMode && inv.accounting?.length" title="Contabilización">
            <ul class="space-y-1 text-sm">
              <li v-for="a in inv.accounting" :key="a.kind" class="flex justify-between gap-2">
                <span>{{ a.kind }}</span>
                <RouterLink v-if="a.voucherId" :to="{ name: 'accounting-voucher', params: { id: a.voucherId } }" class="text-primary hover:underline">{{ a.status }}</RouterLink>
                <span v-else :title="a.reason ?? undefined">{{ a.status }}</span>
              </li>
            </ul>
          </Card>
        </aside>
      </div>

      <PayDialog v-if="inv.supplier" v-model:open="payOpen" :third-party-id="inv.supplier.id" :supplier-name="inv.supplier.name" :invoice-ids="[inv.id]" @paid="load" />
      <CreditNoteDialog v-model:open="cnOpen" :invoice="inv" @saved="load" />
      <Dialog v-model:open="voidOpen" title="Anular la compra" description="La mercancía recibida sale del inventario y se reversa la contabilidad. Si tiene pagos, anúlalos primero.">
        <FormField label="Motivo" for="pur-void-reason" :error="voidError" required><Textarea id="pur-void-reason" v-model="voidReason" :rows="2" maxlength="300" /></FormField>
        <template #footer>
          <Button variant="ghost" @click="voidOpen = false">Cancelar</Button>
          <Button variant="danger" :loading="busy" @click="doVoid">Anular compra</Button>
        </template>
      </Dialog>
    </template>
  </div>
</template>
