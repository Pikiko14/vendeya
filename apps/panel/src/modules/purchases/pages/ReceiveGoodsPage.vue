<script setup lang="ts">
import { formatQuantity } from '@vendeya/shared';
import { PackageCheck } from 'lucide-vue-next';
import { ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { usePaged } from '@/composables/usePaged';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyError, purchasesApi, type PurchaseListItem, type WarehouseLine } from '../api';
import { usePurchasesStore } from '../store';

/** Mercancía por recibir: el bodeguero confirma lo que llegó (sin ver costos) y entra al inventario. */
const store = usePurchasesStore();
const locations = useLocationsStore();
void locations.ensure();
const list = usePaged(purchasesApi.invoices, { type: 'INVOICE', status: 'PENDING_RECEPTION' }, { errorTitle: 'No pudimos cargar la mercancía por recibir' });
const busy = ref<string | null>(null);
const live = ref('');
const linesOf = (i: PurchaseListItem): WarehouseLine[] => (Array.isArray(i.lines) ? i.lines : []);

async function receive(i: PurchaseListItem) {
  if (!(await confirm({ title: `¿Llegó la mercancía de ${i.supplier?.name ?? 'el proveedor'}?`, description: 'Las unidades entran al inventario de la sede.', confirmLabel: 'Sí, llegó' }))) return;
  busy.value = i.id;
  try {
    await purchasesApi.receive(i.id);
    toast.success('Mercancía recibida');
    live.value = `Recibida la factura ${i.supplierInvoiceNumber ?? ''}`;
    await list.load();
  } catch (e) {
    toast.error(friendlyError(e));
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Mercancía por recibir" description="Compras registradas cuya mercancía aún no ha llegado. Cuando llegue, revisa las cantidades y confirma." />
    <p class="sr-only" aria-live="polite">{{ live }}</p>
    <div v-if="!list.loaded.value" class="space-y-2"><Skeleton v-for="i in 3" :key="i" class="h-24" /></div>
    <Card v-else-if="!list.items.value.length"><EmptyState :icon="PackageCheck" title="Nada por recibir" description="Cuando registren una compra con mercancía pendiente, aparece aquí." /></Card>
    <ul v-else class="space-y-3" data-testid="receive-list">
      <li v-for="i in list.items.value" :key="i.id">
        <Card>
          <div class="flex flex-wrap items-start gap-3">
            <div class="min-w-0 flex-1">
              <p class="font-medium">{{ i.supplier?.name ?? 'Proveedor' }} · factura {{ i.supplierInvoiceNumber }}</p>
              <p class="text-xs text-fg-muted">{{ accountingDay(i.issueDate) }} · {{ locations.name(i.locationId) }}</p>
            </div>
            <Button v-if="store.canReceive" :loading="busy === i.id" :data-testid="`receive-${i.id}`" @click="receive(i)"><PackageCheck class="h-4 w-4" /> Recibí la mercancía</Button>
          </div>
          <ul v-if="linesOf(i).length" class="mt-3 divide-y divide-border rounded-lg border border-border text-sm">
            <li v-for="l in linesOf(i)" :key="l.id" class="flex justify-between gap-2 px-3 py-2">
              <span class="min-w-0">{{ l.description ?? 'Producto' }}<span v-if="l.supplierCode" class="text-xs text-fg-muted"> · {{ l.supplierCode }}</span></span>
              <span class="shrink-0 font-medium tabular-nums">{{ formatQuantity(l.quantity) }} {{ l.unitName ?? 'und.' }}</span>
            </li>
          </ul>
          <RouterLink v-else :to="{ name: 'purchase-invoice', params: { id: i.id } }" class="mt-2 inline-block text-sm text-primary hover:underline">Ver los productos</RouterLink>
        </Card>
      </li>
    </ul>
  </div>
</template>
