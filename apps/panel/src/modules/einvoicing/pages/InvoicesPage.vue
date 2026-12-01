<script setup lang="ts">
import { DOCUMENT_TYPES, EDOC_STATUS_LABELS, EDOC_STATUSES, formatDateTime, type EDocumentType } from '@vendeya/shared';
import { FilePlus2, ReceiptText, Search, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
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
import { cn } from '@/lib/utils';
import { docNumber, edocVariant, einvoicingApi, formatCents } from '../api';
import { useEInvoicingStore } from '../store';

const route = useRoute();
const router = useRouter();
const store = useEInvoicingStore();
const fromDate = ref('');
const toDate = ref('');
const customerId = typeof route.query.customerId === 'string' ? route.query.customerId : '';
const customerLabel = typeof route.query.customer === 'string' ? route.query.customer : 'cliente seleccionado';

const list = usePaged(einvoicingApi.list, { type: '', status: '', from: '', to: '', customerId }, { errorTitle: 'No pudimos cargar las facturas' });

const typeOptions = [{ value: '', label: 'Todos los documentos' }, ...(Object.keys(DOCUMENT_TYPES) as EDocumentType[]).map((k) => ({ value: k as string, label: DOCUMENT_TYPES[k].label }))];
const chips = [{ v: '', l: 'Todas' }, ...EDOC_STATUSES.filter((s) => s !== 'DRAFT').map((s) => ({ v: s as string, l: EDOC_STATUS_LABELS[s] }))];
const setDate = (key: 'from' | 'to', v: string) => {
  if (key === 'from') fromDate.value = v;
  else toDate.value = v;
  list.filters[key] = v;
};
function clearCustomer() {
  list.filters.customerId = '';
  void router.replace({ query: {} });
}
const pageTotal = computed(() => list.items.value.reduce((s, d) => s + (d.type === 'CREDIT_NOTE' ? -d.payable : d.payable), 0));
const customerName = (d: (typeof list.items.value)[number]) => d.customerName ?? d.customer?.name ?? 'Consumidor final';
</script>

<template>
  <div>
    <PageHeader title="Facturas electrónicas" description="Facturas, notas crédito y notas débito enviadas a la DIAN. Los documentos emitidos no se editan: se corrigen con notas.">
      <template v-if="store.canEmit" #actions><Button :to="{ name: 'einvoice-new' }"><FilePlus2 class="h-4 w-4" /> Factura manual</Button></template>
    </PageHeader>

    <div class="scrollbar-none -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Filtrar por estado">
      <button
        v-for="c in chips"
        :key="c.v"
        type="button"
        :aria-pressed="list.filters.status === c.v"
        :class="cn('whitespace-nowrap rounded-full border px-3 py-1 text-sm', list.filters.status === c.v ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg-muted hover:text-fg')"
        @click="list.filters.status = c.v"
      >
        {{ c.l }}
      </button>
    </div>

    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Input v-model="list.q.value" type="search" placeholder="Número, CUFE o cliente" aria-label="Buscar documentos" class="sm:col-span-2">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.type" :options="typeOptions" aria-label="Tipo de documento" />
        <div class="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
          <Input :model-value="fromDate" type="date" aria-label="Desde" title="Desde" class="min-w-0" @update:model-value="setDate('from', String($event ?? ''))" />
          <Input :model-value="toDate" type="date" aria-label="Hasta" title="Hasta" class="min-w-0" @update:model-value="setDate('to', String($event ?? ''))" />
        </div>
        <div v-if="list.filters.customerId" class="sm:col-span-2 lg:col-span-5">
          <Badge variant="primary" class="gap-1.5">
            Cliente: {{ customerLabel }}
            <button type="button" class="rounded hover:text-fg" aria-label="Quitar filtro de cliente" @click="clearCustomer"><X class="h-3 w-3" /></button>
          </Badge>
        </div>
      </div>

      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-12" /></div>
      <EmptyState
        v-else-if="!list.items.value.length"
        :icon="ReceiptText"
        :title="list.q.value || list.filters.status || list.filters.type ? 'Sin resultados' : 'Aún no has emitido facturas'"
        description="Factura un pedido desde su detalle con el botón «Facturar», o crea una factura manual."
      >
        <Button v-if="store.canEmit" :to="{ name: 'orders' }" variant="outline">Ir a pedidos</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Documentos electrónicos" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Número</th>
              <th>Cliente</th>
              <th class="hidden lg:table-cell">Tipo</th>
              <th>Estado</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in list.items.value" :key="d.id" class="cursor-pointer" @click="router.push({ name: 'einvoice', params: { id: d.id } })">
              <td>
                <RouterLink :to="{ name: 'einvoice', params: { id: d.id } }" class="font-semibold text-fg hover:underline" @click.stop>{{ docNumber(d) }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ formatDateTime(d.issuedAt ?? d.createdAt) }}</p>
              </td>
              <td class="font-medium">{{ customerName(d) }}</td>
              <td class="hidden text-fg-muted lg:table-cell">{{ DOCUMENT_TYPES[d.type]?.label ?? d.type }}</td>
              <td><Badge :variant="edocVariant(d.status)" dot>{{ EDOC_STATUS_LABELS[d.status] ?? d.status }}</Badge></td>
              <td class="text-right font-medium tabular-nums">{{ d.type === 'CREDIT_NOTE' ? '−' : '' }}{{ formatCents(d.payable) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4" class="px-4 py-3 text-right text-xs text-fg-muted">Total de esta página (notas crédito restan)</td>
              <td class="px-4 py-3 text-right font-semibold tabular-nums">{{ formatCents(pageTotal) }}</td>
            </tr>
          </tfoot>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="d in list.items.value" :key="d.id">
            <RouterLink :to="{ name: 'einvoice', params: { id: d.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-fg">{{ docNumber(d) }} <span class="font-normal text-fg-muted">· {{ customerName(d) }}</span></p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(d.issuedAt ?? d.createdAt) }} · {{ DOCUMENT_TYPES[d.type]?.label ?? d.type }}</p>
              </div>
              <div class="text-right">
                <p class="font-medium tabular-nums">{{ d.type === 'CREDIT_NOTE' ? '−' : '' }}{{ formatCents(d.payable) }}</p>
                <Badge :variant="edocVariant(d.status)" class="mt-1">{{ EDOC_STATUS_LABELS[d.status] ?? d.status }}</Badge>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
