<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Plus, Search, Users } from 'lucide-vue-next';
import { computed, onMounted, ref, shallowRef } from 'vue';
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
import { accountingApi, docLabel } from '@/modules/accounting/api';
import { purchasesApi, type PayablesSupplierRow } from '../api';
import QuickSupplierDialog from '../components/QuickSupplierDialog.vue';
import { usePurchasesStore } from '../store';

/** Proveedores (terceros con rol Proveedor) con lo que les debes. */
const store = usePurchasesStore();
const list = usePaged(accountingApi.thirdParties, { role: 'SUPPLIER' }, { errorTitle: 'No pudimos cargar los proveedores' });
const balances = shallowRef<Map<string, PayablesSupplierRow>>(new Map());
const dialog = ref(false);

onMounted(async () => {
  try {
    const p = await purchasesApi.payables();
    balances.value = new Map(p.suppliers.map((s) => [s.thirdPartyId, s]));
  } catch {
    /* sin saldos: la lista sigue sirviendo */
  }
});
const owed = computed(() => (id: string) => balances.value.get(id));
</script>

<template>
  <div>
    <PageHeader title="Proveedores" description="A quién le compras y cuánto le debes a cada uno.">
      <template v-if="store.canManage" #actions><Button @click="dialog = true"><Plus class="h-4 w-4" /> Nuevo proveedor</Button></template>
    </PageHeader>
    <Card :padded="false">
      <div class="border-b border-border p-4">
        <Input v-model="list.q.value" type="search" placeholder="NIT, cédula o nombre" aria-label="Buscar proveedores">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 5" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="Users" :title="list.q.value ? 'Sin resultados' : 'Aún no tienes proveedores'" description="Se crean cuando registras una compra o desde aquí.">
        <Button v-if="store.canManage" variant="outline" @click="dialog = true"><Plus class="h-4 w-4" /> Nuevo proveedor</Button>
      </EmptyState>
      <template v-else>
        <Table caption="Proveedores" :class="list.loading.value && 'opacity-60'">
          <thead>
            <tr>
              <th>Proveedor</th>
              <th class="hidden sm:table-cell">Documento</th>
              <th class="text-right">Le debes</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in list.items.value" :key="t.id">
              <td class="font-medium">
                <RouterLink :to="{ name: 'purchases-supplier', params: { thirdPartyId: t.id } }" class="hover:underline">{{ t.name }}</RouterLink>
                <span class="block text-xs font-normal text-fg-muted sm:hidden">{{ docLabel(t) }}</span>
              </td>
              <td class="hidden whitespace-nowrap tabular-nums sm:table-cell">{{ docLabel(t) }}</td>
              <td class="text-right">
                <span class="font-medium tabular-nums">{{ formatCOP(owed(t.id)?.balance ?? 0) }}</span>
                <Badge v-if="owed(t.id)?.overdue" variant="danger" class="ml-1">Vencido {{ formatCOP(owed(t.id)!.overdue) }}</Badge>
              </td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
    <QuickSupplierDialog v-model:open="dialog" @saved="list.load()" />
  </div>
</template>
