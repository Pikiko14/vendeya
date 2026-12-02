<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { CheckCircle2, Download, FileMinus, FilePlus, ShoppingCart } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyError, receivedKind, receivedKindLabel, receivedKindVariant, receivedStatusVariant, receivedTitle, receptionApi, type ReceivedDocument } from '../api';
import RadianActions from '../components/RadianActions.vue';
import ReceivedCreditNoteDialog from '../components/ReceivedCreditNoteDialog.vue';
import { usePurchasesStore } from '../store';

/**
 * Documento electrónico recibido del proveedor: factura (productos sugeridos, eventos RADIAN y registro como
 * compra) o nota crédito / débito (factura que corrige y registro en Compras con el borrador del API).
 */
const route = useRoute();
const store = usePurchasesStore();
const doc = shallowRef<ReceivedDocument | null>(null);
const error = ref<string | null>(null);
const duplicate = route.query.duplicada === '1';
const creditOpen = ref(false);

const kind = computed(() => (doc.value ? receivedKind(doc.value) : 'INVOICE'));
const isNote = computed(() => kind.value !== 'INVOICE');
const noun = computed(() => (kind.value === 'CREDIT_NOTE' ? 'nota crédito' : kind.value === 'DEBIT_NOTE' ? 'nota débito' : 'factura'));
/** Compra donde quedó registrada: la propia (factura / nota débito) o la de la factura original (nota crédito). */
const purchaseLink = computed(() => {
  const d = doc.value;
  if (!d) return null;
  if (kind.value === 'CREDIT_NOTE') return d.linked && d.reference?.purchaseInvoiceId ? d.reference.purchaseInvoiceId : null;
  return d.linked && d.purchaseInvoiceId ? d.purchaseInvoiceId : null;
});
const blockers = computed(() => (kind.value === 'CREDIT_NOTE' ? (doc.value?.creditNoteDraft?.blockers ?? []) : kind.value === 'DEBIT_NOTE' ? (doc.value?.debitNoteDraft?.blockers ?? []) : []));
/** La nota crédito se puede registrar si el API encontró la compra de la factura original (aunque falte relacionar líneas). */
const canRegisterCredit = computed(() => !!doc.value?.creditNoteDraft?.invoiceId && !doc.value?.linked && !(doc.value?.creditNoteDraft?.blockers ?? []).some((b) => !/relacionar ninguna línea/.test(b)));

async function load() {
  error.value = null;
  try {
    doc.value = await receptionApi.get(String(route.params.id));
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar el documento');
  }
}
watch(() => route.params.id, () => route.params.id && void load(), { immediate: true });

async function original() {
  if (!doc.value) return;
  try {
    const r = await receptionApi.original(doc.value.id);
    window.open(r.url, '_blank', 'noopener');
  } catch (e) {
    toast.error(friendlyError(e, 'No pudimos abrir el archivo'));
  }
}
const matchLabel = { EQUIVALENCE: 'Lo recordamos de antes', BARCODE: 'Por código de barras', SKU: 'Por el SKU' } as const;

defineExpose({ load, creditOpen });
</script>

<template>
  <div>
    <div v-if="!doc && !error" class="space-y-3"><Skeleton class="h-8 w-60" /><Skeleton class="h-48" /></div>
    <Alert v-else-if="error" variant="danger" title="No pudimos cargar el documento">{{ error }}</Alert>
    <template v-else-if="doc">
      <PageHeader :title="receivedTitle(doc)" :description="`${doc.supplier.name} · NIT ${doc.supplier.docNumber}${doc.supplier.dv !== null && doc.supplier.dv !== undefined ? `-${doc.supplier.dv}` : ''}`" :back="{ name: 'purchases-received' }" back-label="Facturas recibidas">
        <template #actions>
          <Button variant="outline" @click="original"><Download class="h-4 w-4" /> Archivo original</Button>
          <Button v-if="purchaseLink" variant="outline" :to="{ name: 'purchase-invoice', params: { id: purchaseLink } }" data-testid="rcv-see-purchase"><CheckCircle2 class="h-4 w-4" /> Ver la compra</Button>
          <template v-else-if="store.canManage && !doc.linked">
            <Button v-if="kind === 'INVOICE'" :to="{ name: 'purchase-new', query: { recibida: doc.id } }" data-testid="rcv-register"><ShoppingCart class="h-4 w-4" /> Registrar como compra</Button>
            <Button v-else-if="kind === 'DEBIT_NOTE'" :to="{ name: 'purchase-new', query: { recibida: doc.id } }" data-testid="rcv-register-debit"><FilePlus class="h-4 w-4" /> Registrar nota débito</Button>
            <Button v-else :disabled="!canRegisterCredit" data-testid="rcv-register-credit" @click="creditOpen = true"><FileMinus class="h-4 w-4" /> Registrar nota crédito</Button>
          </template>
        </template>
      </PageHeader>

      <div class="mb-4 flex flex-wrap gap-2">
        <Badge :variant="receivedKindVariant(kind)" data-testid="rcv-kind">{{ receivedKindLabel(doc) }}</Badge>
        <Badge v-if="!isNote" :variant="receivedStatusVariant(doc.status)">{{ doc.statusLabel }}</Badge>
        <Badge :variant="doc.linked ? 'success' : 'outline'">{{ doc.linked ? 'Registrada en Compras' : 'Sin registrar' }}</Badge>
        <Badge v-if="doc.dianValidated" variant="success">Validada por la DIAN</Badge>
      </div>
      <Alert v-if="duplicate" variant="info" class="mb-4" :title="`Esta ${noun} ya estaba cargada`">Te mostramos la que ya tenías; no se duplicó.</Alert>
      <Alert v-if="doc.warnings?.length" variant="warning" class="mb-4" title="Revisa estos detalles">
        <ul class="list-disc pl-5"><li v-for="w in doc.warnings" :key="w">{{ w }}</li></ul>
      </Alert>
      <Alert v-if="isNote && !doc.linked && blockers.length" variant="info" class="mb-4" title="Antes de registrarla" data-testid="rcv-blockers">
        <ul class="list-disc pl-5"><li v-for="b in blockers" :key="b">{{ b }}</li></ul>
      </Alert>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="min-w-0 space-y-6">
          <Card v-if="isNote" :title="kind === 'CREDIT_NOTE' ? 'Qué corrige esta nota crédito' : 'Qué corrige esta nota débito'" data-testid="rcv-reference">
            <p class="text-sm text-fg-muted">
              {{ kind === 'CREDIT_NOTE' ? 'El proveedor te descuenta o te recibe una devolución sobre una factura que ya te había enviado.' : 'El proveedor te cobra un valor adicional sobre una factura que ya te había enviado.' }}
            </p>
            <dl class="mt-3 space-y-1.5 text-sm">
              <div class="flex flex-wrap justify-between gap-2">
                <dt>Factura</dt>
                <dd>
                  <RouterLink v-if="doc.reference?.receivedDocumentId" :to="{ name: 'purchases-received-detail', params: { id: doc.reference.receivedDocumentId } }" class="text-primary hover:underline" data-testid="rcv-ref-link">{{ doc.reference.number ?? 'Ver factura' }}</RouterLink>
                  <span v-else>{{ doc.reference?.number ?? 'No indicada' }} <span class="text-xs text-fg-muted">(aún no la has cargado)</span></span>
                </dd>
              </div>
              <div v-if="doc.reference?.issueDate" class="flex justify-between"><dt>Fecha de la factura</dt><dd>{{ accountingDay(doc.reference.issueDate) }}</dd></div>
              <div v-if="doc.reference?.total !== null && doc.reference?.total !== undefined" class="flex justify-between"><dt>Total de la factura</dt><dd class="tabular-nums">{{ formatCOP(doc.reference.total) }}</dd></div>
              <div class="flex flex-wrap justify-between gap-2">
                <dt>Compra de la factura</dt>
                <dd>
                  <RouterLink v-if="doc.reference?.purchaseInvoiceId" :to="{ name: 'purchase-invoice', params: { id: doc.reference.purchaseInvoiceId } }" class="text-primary hover:underline">Ver la compra</RouterLink>
                  <span v-else class="text-fg-muted">Sin registrar</span>
                </dd>
              </div>
              <div v-if="doc.discrepancy?.label || doc.discrepancy?.description" class="pt-2">
                <dt class="text-xs text-fg-muted">Motivo{{ doc.discrepancy?.code ? ` (concepto ${doc.discrepancy.code})` : '' }}</dt>
                <dd>{{ doc.discrepancy?.label }}<template v-if="doc.discrepancy?.description"><span v-if="doc.discrepancy?.label"> · </span>{{ doc.discrepancy.description }}</template></dd>
              </div>
            </dl>
            <p v-if="kind === 'DEBIT_NOTE' && !doc.linked" class="mt-3 text-xs text-fg-muted">Se registra como una compra nueva del proveedor, con una nota que la relaciona con la factura original.</p>
          </Card>

          <Card :title="isNote ? 'Productos de la nota' : 'Productos de la factura'" :padded="false">
            <Table :caption="isNote ? 'Líneas de la nota recibida' : 'Líneas de la factura recibida'">
              <thead>
                <tr>
                  <th>Descripción</th>
                  <th>En tu catálogo</th>
                  <th class="text-right">Cantidad</th>
                  <th class="text-right">{{ isNote ? 'Valor unitario' : 'Costo unitario' }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="l in doc.lines" :key="l.lineNumber">
                  <td>{{ l.description }}<span v-if="l.supplierCode" class="block text-xs text-fg-muted">Código {{ l.supplierCode }}</span></td>
                  <td>
                    <template v-if="l.variant">{{ l.variant.name }} <span class="block text-xs text-fg-muted">{{ l.matchedBy ? matchLabel[l.matchedBy] : '' }}</span></template>
                    <Badge v-else :variant="isNote ? 'outline' : 'warning'">{{ isNote ? 'No aplica' : 'Por asignar' }}</Badge>
                  </td>
                  <td class="text-right tabular-nums">{{ l.quantity.toLocaleString('es-CO') }}</td>
                  <td class="text-right tabular-nums">{{ formatCOP(l.unitPrice) }}</td>
                </tr>
              </tbody>
            </Table>
          </Card>
          <Card>
            <RadianActions :doc="doc" :can-send="store.canManage" :has-e-invoicing="store.hasEInvoicing" @updated="doc = $event" />
          </Card>
        </div>
        <aside>
          <Card title="Datos">
            <dl class="space-y-1.5 text-sm">
              <div class="flex justify-between"><dt>Fecha</dt><dd>{{ accountingDay(doc.issueDate) }}</dd></div>
              <div v-if="doc.dueDate" class="flex justify-between"><dt>Vence</dt><dd>{{ accountingDay(doc.dueDate) }}</dd></div>
              <div class="flex justify-between"><dt>Sin IVA</dt><dd class="tabular-nums">{{ formatCOP(doc.totals.subtotal) }}</dd></div>
              <div class="flex justify-between"><dt>IVA</dt><dd class="tabular-nums">{{ formatCOP(doc.totals.iva) }}</dd></div>
              <div class="flex justify-between font-semibold"><dt>{{ kind === 'CREDIT_NOTE' ? 'Total a tu favor' : 'Total' }}</dt><dd class="tabular-nums">{{ formatCOP(doc.totals.total) }}</dd></div>
              <div class="pt-2"><dt class="text-xs text-fg-muted">{{ doc.keyName ?? (isNote ? 'CUDE' : 'CUFE') }}</dt><dd class="break-all font-mono text-xs">{{ doc.cufe }}</dd></div>
            </dl>
          </Card>
        </aside>
      </div>
      <ReceivedCreditNoteDialog v-if="kind === 'CREDIT_NOTE' && doc.creditNoteDraft" v-model:open="creditOpen" :doc="doc" @registered="load" />
    </template>
  </div>
</template>
