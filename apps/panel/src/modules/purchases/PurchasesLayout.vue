<script setup lang="ts">
import { FileCheck2, FileUp, HandCoins, Home, PackageCheck, PackageOpen, Settings2, ShoppingCart, Users, Wallet, WalletCards } from 'lucide-vue-next';
import { computed, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import Switch from '@/components/ui/Switch.vue';
import { useAuthStore } from '@/stores/auth';
import { usePurchasesStore } from './store';
import { useAccountingStore } from '@/modules/accounting/store';

const auth = useAuthStore();
const store = usePurchasesStore();
const accounting = useAccountingStore();

watch(
  () => [auth.currentMerchantId, store.canView] as const,
  ([, on]) => on && void store.ensure(),
  { immediate: true },
);

const ADV = 'Avanzado';
const sections = computed<Section[]>(() => {
  if (store.access === 'receive') return [{ name: 'purchases-receive', label: 'Mercancía por recibir', icon: PackageCheck }, { name: 'purchases-petty-cash', label: 'Caja menor', icon: WalletCards }];
  if (store.access === 'pettyCash') return [{ name: 'purchases-petty-cash', label: 'Caja menor', icon: WalletCards }];
  return [
    { name: 'purchases', label: 'Inicio', icon: Home },
    { name: 'purchase-invoices', label: 'Compras', icon: ShoppingCart },
    { name: 'purchases-received', label: 'Facturas electrónicas', icon: FileUp },
    { name: 'purchases-expenses', label: 'Gastos', icon: Wallet },
    { name: 'purchases-payables', label: 'Por pagar', icon: HandCoins },
    { name: 'purchases-suppliers', label: 'Proveedores', icon: Users },
    { name: 'purchases-petty-cash', label: 'Caja menor', icon: WalletCards },
    { name: 'purchases-receive', label: 'Por recibir', icon: PackageCheck },
    { name: 'purchases-support-docs', label: 'Documento soporte', icon: FileCheck2, group: ADV, locked: !store.hasEInvoicing },
    { name: 'purchases-unlinked', label: 'Entradas sin factura', icon: PackageOpen, group: ADV },
    { name: 'purchases-settings', label: store.term('Retenciones y categorías', 'Configuración tributaria'), icon: Settings2, group: ADV },
  ];
});
const mode = computed({ get: () => accounting.accountantMode, set: (v: boolean) => accounting.setAccountantMode(v) });
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Compras y gastos" description="Registra lo que compras y gastas, lo que les debes a tus proveedores y tu caja menor. Todo queda en tu contabilidad." />
    <PlanLock
      feature="accounting"
      title="Compras, gastos y proveedores"
      description="Facturas de compra, carga de facturas electrónicas de proveedores, gastos desde el celular, cuentas por pagar, caja menor y documento soporte. Disponible en los planes Pro y Distribuidor."
    />
  </div>
  <SectionLayout v-else title="Compras y gastos" :sections="sections">
    <template v-if="store.canView" #top>
      <div class="mb-4 flex flex-wrap items-center justify-end gap-3">
        <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 shadow-sm">
          <Switch id="pur-accountant-mode" v-model="mode" label="Modo contador" />
          <span class="hidden text-xs text-fg-muted sm:inline">{{ mode ? 'Ves códigos PUC y nombres técnicos' : 'Ves nombres sencillos' }}</span>
        </div>
      </div>
    </template>
  </SectionLayout>
</template>
