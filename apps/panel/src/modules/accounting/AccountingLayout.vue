<script setup lang="ts">
import { BarChart3, BookOpenCheck, CalendarCheck, FilePlus2, Home, ListTree, Network, ReceiptText, Users, Workflow } from 'lucide-vue-next';
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Switch from '@/components/ui/Switch.vue';
import { useAuthStore } from '@/stores/auth';
import { SECTION_LABELS } from './labels';
import { useAccountingStore } from './store';

const auth = useAuthStore();
const route = useRoute();
const store = useAccountingStore();

watch(
  () => [auth.currentMerchantId, store.enabled] as const,
  ([, on]) => on && void store.ensure(),
  { immediate: true },
);

const t = (k: keyof typeof SECTION_LABELS) => (store.accountantMode ? SECTION_LABELS[k].technical : SECTION_LABELS[k].friendly);
const ADV = 'Avanzado';
const sections = computed<Section[]>(() => [
  { name: 'accounting', label: 'Inicio', icon: Home },
  { name: 'accounting-vouchers', label: t('vouchers'), icon: ReceiptText },
  { name: 'accounting-pending', label: 'Pendientes', icon: BookOpenCheck },
  { name: 'accounting-reports', label: 'Reportes', icon: BarChart3 },
  { name: 'accounting-third-parties', label: 'Terceros', icon: Users },
  { name: 'accounting-cost-centers', label: 'Centros de costo', icon: Network },
  ...(store.canManage ? [{ name: 'accounting-voucher-new', label: store.accountantMode ? 'Comprobante manual' : 'Movimiento manual', icon: FilePlus2, group: ADV }] : []),
  { name: 'accounting-accounts', label: 'Plan de cuentas', icon: ListTree, group: ADV },
  { name: 'accounting-periods', label: t('periods'), icon: CalendarCheck, group: ADV },
  { name: 'accounting-rules', label: t('rules'), icon: Workflow, group: ADV },
]);

const needsSetup = computed(() => store.settings && !store.settings.configured && route.name !== 'accounting');
const mode = computed({ get: () => store.accountantMode, set: (v: boolean) => store.setAccountantMode(v) });
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Contabilidad" description="Tu contabilidad se hace sola con cada venta, pago y movimiento de inventario. Tú solo revisas." />
    <PlanLock
      feature="accounting"
      title="Contabilidad automática"
      description="Movimientos contables automáticos desde ventas, POS e inventario, plan de cuentas PUC, terceros, cierres de mes, balance de prueba y libros en Excel para tu contador. Disponible en los planes Pro y Distribuidor."
    />
  </div>
  <SectionLayout v-else title="Contabilidad" :sections="sections">
    <template #top>
      <div class="mb-4 flex flex-wrap items-center justify-end gap-3">
        <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 shadow-sm">
          <Switch id="acc-accountant-mode" v-model="mode" label="Modo contador" />
          <span class="hidden text-xs text-fg-muted sm:inline">{{ mode ? 'Ves códigos PUC y nombres técnicos' : 'Ves nombres sencillos' }}</span>
        </div>
      </div>
      <div v-if="store.settingsError || needsSetup" class="mb-6 space-y-2" aria-live="polite">
        <Alert v-if="store.settingsError" variant="warning" title="No pudimos consultar tu configuración contable">
          Puedes seguir navegando; vuelve a intentarlo en un momento.
          <Button variant="link" size="sm" class="ml-1" @click="store.ensure(true)">Reintentar</Button>
        </Alert>
        <Alert v-else-if="needsSetup" variant="info" title="Aún no has configurado tu contabilidad">
          Son 4 pasos y menos de 2 minutos; después todo se registra solo.
          <RouterLink :to="{ name: 'accounting' }" class="ml-1 font-medium text-primary hover:underline">Configurar ahora</RouterLink>
        </Alert>
      </div>
    </template>
  </SectionLayout>
</template>
