<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { HandCoins } from 'lucide-vue-next';
import { ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { accountingDay } from '@/modules/accounting/api';
import { dueText, friendlyError, METHOD_OUT_LABELS, paymentStatusVariant, purchasesApi, type PurchaseListItem, type SupplierPayables } from '../api';
import PayDialog from '../components/PayDialog.vue';
import { usePurchasesStore } from '../store';

/** Un proveedor: lo que le debes, sus facturas, pagos y notas crédito. */
const route = useRoute();
const store = usePurchasesStore();
const data = shallowRef<SupplierPayables | null>(null);
const history = shallowRef<PurchaseListItem[]>([]);
const error = ref<string | null>(null);
const payOpen = ref(false);

async function load() {
  const id = String(route.params.thirdPartyId);
  error.value = null;
  try {
    const [d, h] = await Promise.all([purchasesApi.supplierPayables(id), purchasesApi.invoices({ thirdPartyId: id, pageSize: 50 }).catch(() => null)]);
    data.value = d;
    history.value = h?.items ?? [];
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar el proveedor');
  }
}
watch(() => route.params.thirdPartyId, () => route.params.thirdPartyId && void load(), { immediate: true });
</script>

<template>
  <div>
    <div v-if="!data && !error" class="space-y-3"><Skeleton class="h-8 w-60" /><Skeleton class="h-48" /></div>
    <Alert v-else-if="error" variant="danger" title="No pudimos cargar el proveedor">{{ error }}</Alert>
    <template v-else-if="data">
      <PageHeader :title="data.supplier.name" :description="`${data.supplier.docType ?? ''} ${data.supplier.displayDocument ?? ''}${data.supplier.phone ? ` · ${data.supplier.phone}` : ''}`" :back="{ name: 'purchases-payables' }" back-label="Por pagar">
        <template v-if="store.canManage && data.balance > 0" #actions><Button data-testid="sup-pay" @click="payOpen = true"><HandCoins class="h-4 w-4" /> Pagar</Button></template>
      </PageHeader>
      <Card class="mb-6">
        <p class="text-sm text-fg-muted">Le debes</p>
        <p class="text-3xl font-semibold tabular-nums">{{ formatCOP(data.balance) }}</p>
      </Card>

      <Card title="Facturas por pagar" :padded="false" class="mb-6">
        <p v-if="!data.invoices.length" class="p-5 text-sm text-fg-muted">No tienes facturas pendientes con este proveedor.</p>
        <Table v-else caption="Facturas por pagar">
          <thead><tr><th>Factura</th><th>Vence</th><th class="text-right">Total</th><th class="text-right">Saldo</th></tr></thead>
          <tbody>
            <tr v-for="i in data.invoices" :key="i.id">
              <td><RouterLink :to="{ name: 'purchase-invoice', params: { id: i.id } }" class="font-medium hover:underline">{{ i.supplierInvoiceNumber ?? (i.type === 'EXPENSE' ? 'Gasto' : 'Sin número') }}</RouterLink></td>
              <td class="whitespace-nowrap">{{ accountingDay(i.dueDate) }} <Badge :variant="paymentStatusVariant(i.paymentStatus)" class="ml-1">{{ dueText(i.dueDate, i.balance) }}</Badge></td>
              <td class="text-right tabular-nums">{{ formatCOP(i.payable) }}</td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(i.balance) }}</td>
            </tr>
          </tbody>
        </Table>
      </Card>

      <div class="grid gap-6 lg:grid-cols-2">
        <Card title="Pagos">
          <p v-if="!data.payments.length" class="text-sm text-fg-muted">Sin pagos.</p>
          <ul v-else class="divide-y divide-border text-sm">
            <li v-for="p in data.payments" :key="p.id" class="flex justify-between gap-2 py-2">
              <span>{{ accountingDay(p.date) }} · {{ p.method ? (METHOD_OUT_LABELS[p.method as keyof typeof METHOD_OUT_LABELS] ?? p.method) : 'Cuenta' }}<template v-if="p.reference"> · {{ p.reference }}</template> <Badge v-if="p.status === 'VOIDED'" variant="outline">Anulado</Badge></span>
              <span class="tabular-nums">{{ formatCOP(p.amount) }}</span>
            </li>
          </ul>
        </Card>
        <Card title="Notas crédito">
          <p v-if="!data.creditNotes.length" class="text-sm text-fg-muted">Sin notas crédito.</p>
          <ul v-else class="divide-y divide-border text-sm">
            <li v-for="n in data.creditNotes" :key="n.id" class="flex justify-between gap-2 py-2">
              <span>{{ n.number ?? n.supplierNoteNumber }} · {{ accountingDay(n.issueDate) }}</span>
              <span class="tabular-nums">−{{ formatCOP(n.payableReduction) }}</span>
            </li>
          </ul>
        </Card>
      </div>

      <Card v-if="history.length" title="Historial de compras y gastos" :padded="false" class="mt-6">
        <ul class="divide-y divide-border text-sm">
          <li v-for="h in history" :key="h.id">
            <RouterLink :to="{ name: 'purchase-invoice', params: { id: h.id } }" class="flex justify-between gap-2 px-5 py-2.5 hover:bg-muted/40">
              <span>{{ accountingDay(h.issueDate) }} · {{ h.type === 'EXPENSE' ? 'Gasto' : `Factura ${h.supplierInvoiceNumber ?? ''}` }} <Badge v-if="h.paymentStatus" :variant="paymentStatusVariant(h.paymentStatus)" class="ml-1">{{ h.paymentStatusLabel }}</Badge></span>
              <span class="tabular-nums">{{ formatCOP(h.total ?? 0) }}</span>
            </RouterLink>
          </li>
        </ul>
      </Card>

      <PayDialog v-model:open="payOpen" :third-party-id="data.supplier.id" :supplier-name="data.supplier.name" @paid="load" />
    </template>
  </div>
</template>
