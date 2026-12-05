<script setup lang="ts">
import { formatCOP, formatDate } from '@vendeya/shared';
import { FileText, Plus, Search } from 'lucide-vue-next';
import { computed } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import SalesTabs from './SalesTabs.vue';
import { QUOTE_STATUS_LABELS, quoteStatusVariant, quotesApi, type QuoteStatus } from './quotes';

const auth = useAuthStore();
const canSell = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const list = usePaged(quotesApi.list, { status: '' }, { errorTitle: 'No pudimos cargar las cotizaciones' });

const quick: { v: '' | QuoteStatus; l: string }[] = [
  { v: '', l: 'Todas' },
  { v: 'DRAFT', l: 'Borradores' },
  { v: 'SENT', l: 'Enviadas' },
  { v: 'ACCEPTED', l: 'Aceptadas' },
  { v: 'REJECTED', l: 'Rechazadas' },
  { v: 'EXPIRED', l: 'Vencidas' },
  { v: 'CONVERTED', l: 'Convertidas' },
  { v: 'VOIDED', l: 'Anuladas' },
];
const VIA: Record<string, string> = { EMAIL: 'por correo', WHATSAPP: 'por WhatsApp' };
</script>

<template>
  <div class="page-container">
    <PageHeader title="Cotizaciones" description="Envía precios a tus clientes en PDF y, cuando acepten, conviértelos en pedido con un clic.">
      <template v-if="canSell" #actions><Button :to="{ name: 'quote-new' }"><Plus class="h-4 w-4" /> Nueva cotización</Button></template>
    </PageHeader>
    <SalesTabs active="quotes" />
    <div class="scrollbar-none -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Filtrar por estado">
      <button
        v-for="q in quick"
        :key="q.v"
        type="button"
        :aria-pressed="list.filters.status === q.v"
        :class="cn('whitespace-nowrap rounded-full border px-3 py-1 text-sm', list.filters.status === q.v ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg-muted hover:text-fg')"
        @click="list.filters.status = q.v"
      >
        {{ q.l }}
      </button>
    </div>
    <Card :padded="false">
      <div class="border-b border-border p-4">
        <Input v-model="list.q.value" type="search" placeholder="N.º de cotización, cliente o celular" aria-label="Buscar cotizaciones" class="max-w-md">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-12" /></div>
      <EmptyState
        v-else-if="!list.items.value.length"
        :icon="FileText"
        :title="list.q.value || list.filters.status ? 'Sin resultados' : 'Aún no tienes cotizaciones'"
        description="Crea una cotización con tus productos, descárgala en PDF o envíala por WhatsApp o correo."
      >
        <Button v-if="canSell" :to="{ name: 'quote-new' }"><Plus class="h-4 w-4" /> Crear cotización</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Cotizaciones" :class="['hidden md:block', list.loading.value && 'opacity-60']">
          <thead>
            <tr>
              <th>Cotización</th>
              <th>Cliente</th>
              <th>Estado</th>
              <th class="hidden lg:table-cell">Válida hasta</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="q in list.items.value" :key="q.id" class="cursor-pointer" @click="$router.push({ name: 'quote', params: { id: q.id } })">
              <td>
                <RouterLink :to="{ name: 'quote', params: { id: q.id } }" class="font-semibold text-fg hover:underline" @click.stop>No. {{ q.number }}</RouterLink>
                <p class="text-xs text-fg-muted">{{ formatDate(q.createdAt) }} · {{ q._count.items }} producto(s)</p>
              </td>
              <td>
                <p class="font-medium">{{ q.customer?.name ?? 'Sin cliente' }}</p>
                <p class="text-xs text-fg-muted">{{ q.sentVia ? `Enviada ${VIA[q.sentVia] ?? ''}` : 'Sin enviar' }}</p>
              </td>
              <td><Badge :variant="quoteStatusVariant(q.status)" dot>{{ QUOTE_STATUS_LABELS[q.status] }}</Badge></td>
              <td class="hidden text-fg-muted lg:table-cell">{{ formatDate(q.validUntil) }}</td>
              <td class="text-right font-medium tabular-nums">{{ formatCOP(q.total) }}</td>
            </tr>
          </tbody>
        </Table>
        <ul class="divide-y divide-border md:hidden">
          <li v-for="q in list.items.value" :key="q.id">
            <RouterLink :to="{ name: 'quote', params: { id: q.id } }" class="flex items-start gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-fg">No. {{ q.number }} <span class="font-normal text-fg-muted">· {{ q.customer?.name ?? 'Sin cliente' }}</span></p>
                <p class="text-xs text-fg-muted">Válida hasta {{ formatDate(q.validUntil) }}</p>
              </div>
              <div class="text-right">
                <p class="font-medium tabular-nums">{{ formatCOP(q.total) }}</p>
                <Badge :variant="quoteStatusVariant(q.status)" class="mt-1">{{ QUOTE_STATUS_LABELS[q.status] }}</Badge>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
