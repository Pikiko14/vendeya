<script setup lang="ts">
import { BarChart3, Calculator, Monitor, Settings2, Store } from 'lucide-vue-next';
import { computed, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import { useAuthStore } from '@/stores/auth';
import { usePosStore } from './store';

const auth = useAuthStore();
const store = usePosStore();

watch(
  () => [auth.currentMerchantId, store.enabled] as const,
  ([, on]) => on && void store.ensure(),
  { immediate: true },
);

const sections = computed<Section[]>(() => [
  { name: 'pos', label: 'Inicio', icon: Store },
  ...(store.canViewReports
    ? [
        { name: 'pos-registers', label: 'Cajas', icon: Monitor },
        { name: 'pos-sessions', label: 'Turnos y arqueos', icon: Calculator },
        { name: 'pos-reports', label: 'Reportes', icon: BarChart3 },
      ]
    : []),
  ...(store.canManage ? [{ name: 'pos-settings', label: 'Configuración', icon: Settings2 }] : []),
]);
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Punto de venta" description="Vende en mostrador con lector de código de barras, varias cajas y arqueo al cierre, incluso sin internet." />
    <PlanLock
      feature="pos"
      title="Punto de venta (POS)"
      description="Cajas por sede, ventas de mostrador sin conexión, arqueo con faltantes y sobrantes, informe Z y documento equivalente POS electrónico. Disponible en los planes Pro y Distribuidor."
    />
  </div>
  <div v-else-if="sections.length === 1" class="page-container max-w-4xl"><RouterView /></div>
  <SectionLayout v-else title="Punto de venta" :sections="sections" />
</template>
