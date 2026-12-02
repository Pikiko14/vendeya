<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { CheckCircle2, Download, ShoppingCart } from 'lucide-vue-next';
import { ref, shallowRef, watch } from 'vue';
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
import { friendlyError, receivedStatusVariant, receptionApi, type ReceivedDocument } from '../api';
import RadianActions from '../components/RadianActions.vue';
import { usePurchasesStore } from '../store';

/** Factura electrónica recibida: lo que leímos del XML, productos sugeridos, eventos RADIAN y registro como compra. */
const route = useRoute();
const store = usePurchasesStore();
const doc = shallowRef<ReceivedDocument | null>(null);
const error = ref<string | null>(null);
const duplicate = route.query.duplicada === '1';

async function load() {
  error.value = null;
  try {
    doc.value = await receptionApi.get(String(route.params.id));
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar la factura');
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
</script>

<template>
  <div>
    <div v-if="!doc && !error" class="space-y-3"><Skeleton class="h-8 w-60" /><Skeleton class="h-48" /></div>
    <Alert v-else-if="error" variant="danger" title="No pudimos cargar la factura">{{ error }}</Alert>
    <template v-else-if="doc">
      <PageHeader :title="`Factura ${doc.number}`" :description="`${doc.supplier.name} · NIT ${doc.supplier.docNumber}${doc.supplier.dv !== null && doc.supplier.dv !== undefined ? `-${doc.supplier.dv}` : ''}`" :back="{ name: 'purchases-received' }" back-label="Facturas recibidas">
        <template #actions>
          <Button variant="outline" @click="original"><Download class="h-4 w-4" /> Archivo original</Button>
          <Button v-if="doc.linked && doc.purchaseInvoiceId" variant="outline" :to="{ name: 'purchase-invoice', params: { id: doc.purchaseInvoiceId } }"><CheckCircle2 class="h-4 w-4" /> Ver la compra</Button>
          <Button v-else-if="store.canManage" :to="{ name: 'purchase-new', query: { recibida: doc.id } }" data-testid="rcv-register"><ShoppingCart class="h-4 w-4" /> Registrar como compra</Button>
        </template>
      </PageHeader>

      <div class="mb-4 flex flex-wrap gap-2">
        <Badge :variant="receivedStatusVariant(doc.status)">{{ doc.statusLabel }}</Badge>
        <Badge :variant="doc.linked ? 'success' : 'outline'">{{ doc.linked ? 'Registrada como compra' : 'Sin registrar' }}</Badge>
        <Badge v-if="doc.dianValidated" variant="success">Validada por la DIAN</Badge>
      </div>
      <Alert v-if="duplicate" variant="info" class="mb-4" title="Esta factura ya estaba cargada">Te mostramos la que ya tenías; no se duplicó.</Alert>
      <Alert v-if="doc.warnings?.length" variant="warning" class="mb-4" title="Revisa estos detalles">
        <ul class="list-disc pl-5"><li v-for="w in doc.warnings" :key="w">{{ w }}</li></ul>
      </Alert>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="min-w-0 space-y-6">
          <Card title="Productos de la factura" :padded="false">
            <Table caption="Líneas de la factura recibida">
              <thead>
                <tr>
                  <th>Descripción</th>
                  <th>En tu catálogo</th>
                  <th class="text-right">Cantidad</th>
                  <th class="text-right">Costo unitario</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="l in doc.lines" :key="l.lineNumber">
                  <td>{{ l.description }}<span v-if="l.supplierCode" class="block text-xs text-fg-muted">Código {{ l.supplierCode }}</span></td>
                  <td>
                    <template v-if="l.variant">{{ l.variant.name }} <span class="block text-xs text-fg-muted">{{ l.matchedBy ? matchLabel[l.matchedBy] : '' }}</span></template>
                    <Badge v-else variant="warning">Por asignar</Badge>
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
              <div class="flex justify-between font-semibold"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(doc.totals.total) }}</dd></div>
              <div class="pt-2"><dt class="text-xs text-fg-muted">CUFE</dt><dd class="break-all font-mono text-xs">{{ doc.cufe }}</dd></div>
            </dl>
          </Card>
        </aside>
      </div>
    </template>
  </div>
</template>
