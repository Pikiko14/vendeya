<script setup lang="ts">
import { BarChart3, FileCog, FilePlus2, Hash, ListChecks, ReceiptText } from 'lucide-vue-next';
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import { useAuthStore } from '@/stores/auth';
import { useEInvoicingStore } from './store';

const auth = useAuthStore();
const route = useRoute();
/** La factura manual usa todo el ancho y muestra su propio aviso compacto de habilitación. */
const emitting = computed(() => route.name === 'einvoice-new');
const store = useEInvoicingStore();

watch(
  () => [auth.currentMerchantId, store.enabled] as const,
  ([, on]) => on && void store.ensure(),
  { immediate: true },
);

const sections = computed<Section[]>(() => [
  { name: 'einvoicing', label: 'Facturas', icon: ReceiptText },
  ...(store.canEmit ? [{ name: 'einvoice-new', label: 'Emitir factura', icon: FilePlus2 }] : []),
  { name: 'einvoicing-reports', label: 'Reportes', icon: BarChart3 },
  { name: 'einvoicing-resolutions', label: 'Resoluciones', icon: Hash, badge: store.alerts.length || undefined },
  { name: 'einvoicing-enablement', label: 'Habilitación DIAN', icon: ListChecks },
  { name: 'einvoicing-settings', label: 'Configuración fiscal', icon: FileCog },
]);
const notReady = computed(() => store.settings && !store.settings.ready && !emitting.value);
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Facturación electrónica" description="Factura cada pedido ante la DIAN en un clic, con CUFE, PDF y XML listos para enviar a tu cliente." />
    <PlanLock
      feature="eInvoicing"
      title="Facturación electrónica DIAN"
      description="Emite facturas, notas crédito y notas débito validadas por la DIAN desde tus pedidos. Disponible en los planes Pro y Distribuidor."
    />
  </div>
  <SectionLayout v-else title="Facturación" :sections="sections" :wide="emitting">
    <template #top>
      <div v-if="store.alerts.length || notReady || store.settingsError" class="mb-6 space-y-2" aria-live="polite">
        <Alert v-if="store.settingsError" variant="warning" title="No pudimos consultar la configuración de facturación">
          Puedes seguir navegando; vuelve a intentarlo en un momento.
          <Button variant="link" size="sm" class="ml-1" @click="store.ensure(true)">Reintentar</Button>
        </Alert>
        <Alert v-else-if="notReady" variant="info" title="Aún no puedes emitir facturas electrónicas">
          {{ store.settings!.readinessIssues[0] ?? 'Completa la habilitación ante la DIAN.' }}
          <RouterLink :to="{ name: 'einvoicing-enablement' }" class="ml-1 font-medium text-primary hover:underline">Ver qué falta</RouterLink>
        </Alert>
        <Alert v-for="a in store.alerts" :key="a.id" :variant="a.kind === 'expired' ? 'danger' : 'warning'">
          {{ a.message }}
          <RouterLink :to="{ name: 'einvoicing-resolutions' }" class="ml-1 font-medium text-primary hover:underline">Gestionar resoluciones</RouterLink>
        </Alert>
      </div>
    </template>
  </SectionLayout>
</template>
