<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { FilePlus2, ReceiptText, Search } from 'lucide-vue-next';
import { computed } from 'vue';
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
import { accountingApi, accountingDay, sourceLabel, voucherNumber, type Voucher } from '../api';
import { VOUCHER_STATUS, VOUCHER_TYPE_KEYS, voucherStatusLabel, voucherTypeLabel, type VoucherStatus } from '../labels';
import { useAccountingStore } from '../store';

const router = useRouter();
const route = useRoute();
const store = useAccountingStore();
const qs = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '');
const list = usePaged(accountingApi.vouchers, { type: qs('type'), status: qs('status'), source: qs('source'), from: qs('from'), to: qs('to') }, { errorTitle: 'No pudimos cargar los movimientos contables' });
const sourceOptions = [
  { value: '', label: 'Automáticos y manuales' },
  { value: 'auto', label: 'Solo automáticos' },
  { value: 'manual', label: 'Solo manuales' },
];

const typeOptions = computed(() => [{ value: '', label: 'Todos los tipos' }, ...VOUCHER_TYPE_KEYS.map((k) => ({ value: k as string, label: voucherTypeLabel(k, store.accountantMode) }))]);
const chips = [{ v: '', l: 'Todos' }, ...(Object.keys(VOUCHER_STATUS) as VoucherStatus[]).map((s) => ({ v: s as string, l: VOUCHER_STATUS[s].label }))];
const variant = (s: string) => VOUCHER_STATUS[s as VoucherStatus]?.variant ?? 'default';
const total = (v: Voucher) => v.totalDebit ?? (v.lines ?? []).reduce((s, l) => s + (l.debit ?? 0), 0);
const filtered = computed(() => !!(list.q.value || list.filters.type || list.filters.status || list.filters.source || list.filters.from || list.filters.to));
const open = (v: Voucher) => router.push({ name: 'accounting-voucher', params: { id: v.id } });
const origin = (v: Voucher) => (v.source ? v.source.label || sourceLabel(v.source.type) : 'Manual');
</script>

<template>
  <div>
    <PageHeader
      :title="store.accountantMode ? 'Comprobantes' : 'Movimientos contables'"
      :description="store.accountantMode ? 'Comprobantes contables (automáticos y manuales). Los contabilizados no se editan: se reversan.' : 'Cada venta, pago y movimiento de inventario queda registrado aquí (Comprobantes). Los ya contabilizados no se editan: se reversan.'"
    >
      <template v-if="store.canManage" #actions>
        <Button :to="{ name: 'accounting-voucher-new' }"><FilePlus2 class="h-4 w-4" /> Movimiento manual</Button>
      </template>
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
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-6">
        <Input v-model="list.q.value" type="search" placeholder="Número o detalle" aria-label="Buscar movimientos" class="sm:col-span-2">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.type" :options="typeOptions" aria-label="Tipo de movimiento" />
        <Select v-model="list.filters.source" :options="sourceOptions" aria-label="Origen" />
        <div class="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
          <Input v-model="list.filters.from" type="date" aria-label="Desde" title="Desde" class="min-w-0" />
          <Input v-model="list.filters.to" type="date" aria-label="Hasta" title="Hasta" class="min-w-0" />
        </div>
      </div>

      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 6" :key="i" class="h-12" /></div>
      <EmptyState
        v-else-if="!list.items.value.length"
        :icon="ReceiptText"
        :title="filtered ? 'Sin resultados' : 'Aún no hay movimientos contables'"
        :description="filtered ? 'Prueba con otras fechas o quita los filtros.' : 'Aparecen solos cuando vendes, recibes pagos o mueves inventario. Si tienes ventas anteriores, contabilízalas desde Pendientes.'"
      >
        <Button v-if="!filtered" variant="outline" :to="{ name: 'accounting-pending' }">Ir a Pendientes</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Movimientos contables" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Número</th>
              <th>Fecha</th>
              <th>Detalle</th>
              <th class="hidden lg:table-cell">Origen</th>
              <th>Estado</th>
              <th class="text-right">Valor</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in list.items.value" :key="v.id" class="cursor-pointer" @click="open(v)">
              <td>
                <RouterLink :to="{ name: 'accounting-voucher', params: { id: v.id } }" class="font-semibold text-fg hover:underline" @click.stop>{{ voucherNumber(v) }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ voucherTypeLabel(v.type, store.accountantMode) }}</p>
              </td>
              <td class="whitespace-nowrap text-fg-muted">{{ accountingDay(v.date) }}</td>
              <td class="max-w-xs truncate">{{ v.description || '—' }}</td>
              <td class="hidden text-fg-muted lg:table-cell">{{ origin(v) }}</td>
              <td><Badge :variant="variant(v.status)" dot>{{ voucherStatusLabel(v.status) }}</Badge></td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(total(v)) }}</td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="v in list.items.value" :key="v.id">
            <RouterLink :to="{ name: 'accounting-voucher', params: { id: v.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-fg">{{ voucherNumber(v) }} <span class="font-normal text-fg-muted">· {{ voucherTypeLabel(v.type, store.accountantMode) }}</span></p>
                <p class="truncate text-sm">{{ v.description || '—' }}</p>
                <p class="text-xs text-fg-muted">{{ accountingDay(v.date) }} · {{ origin(v) }}</p>
              </div>
              <div class="text-right">
                <p class="font-medium tabular-nums">{{ formatCOP(total(v)) }}</p>
                <Badge :variant="variant(v.status)" class="mt-1">{{ voucherStatusLabel(v.status) }}</Badge>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
