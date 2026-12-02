<script setup lang="ts">
import { EXPENSE_CATEGORIES, formatCOP, PAYMENT_STATUSES, PURCHASE_INVOICE_STATUSES } from '@vendeya/shared';
import { Plus, Search, ShoppingCart, Wallet } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { accountingDay } from '@/modules/accounting/api';
import { paymentStatusVariant, purchasesApi, type PurchaseListItem } from '../api';
import { usePurchasesStore } from '../store';

/** Lista de facturas de compra o de gastos, con filtros por estado y por pago. */
const props = withDefaults(defineProps<{ type?: 'INVOICE' | 'EXPENSE' }>(), { type: 'INVOICE' });
const store = usePurchasesStore();
const router = useRouter();
const isExpense = computed(() => props.type === 'EXPENSE');
const list = usePaged(purchasesApi.invoices, { type: props.type, status: '', open: '' }, { errorTitle: 'No pudimos cargar las compras' });

const statusOptions = [{ value: '', label: 'Todos los estados' }, ...Object.entries(PURCHASE_INVOICE_STATUSES).map(([value, label]) => ({ value, label }))];
const openOptions = [
  { value: '', label: 'Pagadas y por pagar' },
  { value: 'true', label: 'Solo con saldo' },
];
const what = (i: PurchaseListItem) => (i.type === 'EXPENSE' ? (i.expenseCategory ? EXPENSE_CATEGORIES[i.expenseCategory]?.label : 'Gasto') : `Factura ${i.supplierInvoiceNumber ?? ''}`);
const open = (i: PurchaseListItem) => router.push({ name: 'purchase-invoice', params: { id: i.id } });
</script>

<template>
  <div>
    <PageHeader :title="isExpense ? 'Gastos' : 'Compras'" :description="isExpense ? 'Arriendo, servicios, transporte y demás gastos del negocio.' : 'Las facturas de tus proveedores: mercancía y servicios.'">
      <template v-if="store.canManage" #actions>
        <Button :to="{ name: isExpense ? 'expense-new' : 'purchase-new' }"><Plus class="h-4 w-4" /> {{ isExpense ? 'Registrar gasto' : 'Registrar compra' }}</Button>
      </template>
    </PageHeader>
    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <Input v-model="list.q.value" type="search" placeholder="Número de factura" aria-label="Buscar por número">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-if="!isExpense" v-model="list.filters.status" :options="statusOptions" aria-label="Estado" />
        <Select v-model="list.filters.open" :options="openOptions" aria-label="Pago" />
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="isExpense ? Wallet : ShoppingCart" :title="list.q.value ? 'Sin resultados' : isExpense ? 'Aún no hay gastos' : 'Aún no hay compras'" :description="isExpense ? 'Registra tus gastos desde el celular en segundos.' : 'Registra una compra o carga la factura electrónica del proveedor.'">
        <Button v-if="store.canManage" variant="outline" :to="{ name: isExpense ? 'expense-new' : 'purchase-new' }"><Plus class="h-4 w-4" /> {{ isExpense ? 'Registrar gasto' : 'Registrar compra' }}</Button>
      </EmptyState>
      <template v-else>
        <Table :caption="isExpense ? 'Gastos' : 'Compras'" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Proveedor</th>
              <th>Detalle</th>
              <th>Estado</th>
              <th class="text-right">Total</th>
              <th class="text-right">Saldo</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in list.items.value" :key="i.id" class="cursor-pointer" @click="open(i)">
              <td class="whitespace-nowrap">{{ accountingDay(i.issueDate) }}</td>
              <td class="font-medium">
                <RouterLink :to="{ name: 'purchase-invoice', params: { id: i.id } }" class="hover:underline" @click.stop>{{ i.supplier?.name ?? 'Sin proveedor' }}</RouterLink>
              </td>
              <td class="text-fg-muted">{{ what(i) }}</td>
              <td>
                <span class="flex flex-wrap gap-1">
                  <Badge v-if="i.status !== 'REGISTERED'" :variant="i.status === 'VOIDED' ? 'outline' : 'warning'">{{ i.statusLabel ?? PURCHASE_INVOICE_STATUSES[i.status as keyof typeof PURCHASE_INVOICE_STATUSES] ?? i.status }}</Badge>
                  <Badge v-if="i.paymentStatus && i.status !== 'VOIDED'" :variant="paymentStatusVariant(i.paymentStatus)">{{ i.paymentStatusLabel ?? PAYMENT_STATUSES[i.paymentStatus] }}</Badge>
                </span>
              </td>
              <td class="text-right tabular-nums">{{ formatCOP(i.total ?? 0) }}</td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(i.balance ?? 0) }}</td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="i in list.items.value" :key="i.id">
            <RouterLink :to="{ name: 'purchase-invoice', params: { id: i.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium text-fg">{{ i.supplier?.name ?? 'Sin proveedor' }}</p>
                <p class="text-xs text-fg-muted">{{ accountingDay(i.issueDate) }} · {{ what(i) }}</p>
                <Badge v-if="i.paymentStatus && i.status !== 'VOIDED'" :variant="paymentStatusVariant(i.paymentStatus)" class="mt-1">{{ i.paymentStatusLabel ?? PAYMENT_STATUSES[i.paymentStatus] }}</Badge>
              </div>
              <p class="text-right font-medium tabular-nums">{{ formatCOP(i.total ?? 0) }}</p>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
