<script setup lang="ts">
import { Building2, CalendarDays, FileCheck2, HandCoins, Home, Landmark, Receipt, Settings2, ShoppingBag, Undo2, UtensilsCrossed, Wallet } from 'lucide-vue-next';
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
  ([, on]) => {
    if (!on) return;
    void store.ensureProfile();
    void store.ensureProfileB();
  },
  { immediate: true },
);

/**
 * Secciones según el perfil: con Régimen SIMPLE se ocultan la retención en la fuente y el ICA municipal (van dentro
 * del SIMPLE); el impuesto al consumo aparece si eres responsable o entregas bolsas plásticas.
 */
const sections = computed<Section[]>(() => {
  const b = store.profileB;
  const simple = store.isSimple;
  const out: Section[] = [
    { name: 'taxes', label: 'Inicio', icon: Home },
    { name: 'taxes-iva', label: store.term('IVA', 'IVA · formulario 300'), icon: Receipt },
  ];
  if (!simple) out.push({ name: 'taxes-withholding', label: store.term('Retenciones del mes', 'Retención · formulario 350'), icon: HandCoins });
  if (simple) out.push({ name: 'taxes-simple', label: store.term('Régimen SIMPLE', 'SIMPLE · 2593 / 260'), icon: Wallet });
  if (!simple) out.push({ name: 'taxes-ica', label: store.term('ICA por ciudad', 'ICA municipal'), icon: Building2 });
  out.push({ name: 'taxes-reteica', label: store.term('ReteICA que practicas', 'ReteICA practicada'), icon: Landmark });
  if (!b || b.incResponsible || b.plasticBagsEnabled) out.push({ name: 'taxes-inc', label: store.term('Impuesto al consumo', 'INC · formulario 310'), icon: UtensilsCrossed });
  if (b?.plasticBagsEnabled) out.push({ name: 'taxes-bags', label: 'Bolsas plásticas', icon: ShoppingBag });
  out.push(
    { name: 'taxes-certificates', label: 'Certificados', icon: FileCheck2 },
    { name: 'taxes-suffered', label: store.term('Te retuvieron', 'Retenciones sufridas'), icon: Undo2 },
    { name: 'taxes-calendar', label: 'Calendario', icon: CalendarDays },
    { name: 'taxes-profile', label: store.term('Avisos y datos fiscales', 'Configuración de impuestos'), icon: Settings2 },
  );
  return out;
});
const mode = computed({ get: () => store.accountantMode, set: (v: boolean) => store.setAccountantMode(v) });
</script>

<template>
  <div v-if="store.access === 'locked'" class="page-container max-w-3xl">
    <PageHeader title="Impuestos" description="Tus declaraciones de IVA, retención, ICA, impuesto al consumo y Régimen SIMPLE listas para revisar con tu contador." />
    <PlanLock
      feature="accounting"
      title="Impuestos sin enredos"
      description="Borrador del IVA (formulario 300), de la retención en la fuente (formulario 350), del ICA de cada ciudad, del impuesto al consumo y de las bolsas plásticas (formulario 310) y del Régimen SIMPLE, desde tu contabilidad, con calendario y avisos de vencimiento, certificados de retención y registro de la presentación y el pago. Disponible en los planes Pro y Distribuidor."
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
