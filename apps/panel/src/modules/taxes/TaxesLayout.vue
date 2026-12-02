<script setup lang="ts">
import { CalendarDays, FileCheck2, HandCoins, Home, Receipt, Settings2, Undo2 } from 'lucide-vue-next';
import { computed, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import SectionLayout, { type Section } from '@/components/SectionLayout.vue';
import Switch from '@/components/ui/Switch.vue';
import { useAuthStore } from '@/stores/auth';
import { useTaxesStore } from './store';

const auth = useAuthStore();
const store = useTaxesStore();

watch(
  () => [auth.currentMerchantId, store.canView] as const,
  ([, on]) => on && void store.ensureProfile(),
  { immediate: true },
);

const sections = computed<Section[]>(() => [
  { name: 'taxes', label: 'Inicio', icon: Home },
  { name: 'taxes-iva', label: store.term('IVA', 'IVA · formulario 300'), icon: Receipt },
  { name: 'taxes-withholding', label: store.term('Retenciones del mes', 'Retención · formulario 350'), icon: HandCoins },
  { name: 'taxes-certificates', label: 'Certificados', icon: FileCheck2 },
  { name: 'taxes-suffered', label: store.term('Te retuvieron', 'Retenciones sufridas'), icon: Undo2 },
  { name: 'taxes-calendar', label: 'Calendario', icon: CalendarDays },
  { name: 'taxes-profile', label: store.term('Tus datos tributarios', 'Perfil tributario'), icon: Settings2 },
]);
const mode = computed({ get: () => store.accountantMode, set: (v: boolean) => store.setAccountantMode(v) });
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Impuestos" description="Tus declaraciones de IVA y retención en la fuente listas para revisar con tu contador." />
    <PlanLock
      feature="accounting"
      title="Impuestos sin enredos"
      description="Borrador del IVA (formulario 300) y de la retención en la fuente (formulario 350) desde tu contabilidad, calendario con avisos de vencimiento, certificados de retención para tus proveedores y registro de la presentación y el pago. Disponible en los planes Pro y Distribuidor."
    />
  </div>
  <SectionLayout v-else title="Impuestos" :sections="sections">
    <template v-if="store.canView" #top>
      <div class="mb-4 flex flex-wrap items-center justify-end gap-3">
        <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 shadow-sm">
          <Switch id="tax-accountant-mode" v-model="mode" label="Modo contador" />
          <span class="hidden text-xs text-fg-muted sm:inline">{{ mode ? 'Ves casillas y nombres técnicos' : 'Ves nombres sencillos' }}</span>
        </div>
      </div>
    </template>
  </SectionLayout>
</template>
