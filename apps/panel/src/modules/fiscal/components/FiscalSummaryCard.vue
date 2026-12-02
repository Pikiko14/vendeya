<script setup lang="ts">
import { ACCOUNTING_BUSINESS_TYPES, FISCAL_RESPONSIBILITIES, IVA_PERIODICITIES, PERSON_TYPES, type FiscalMissingItem, type FiscalModule } from '@vendeya/shared';
import { Landmark, Pencil, Sparkles } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { docText, editBusinessRoute, FRAMEWORK_TEXT, yesNo, type FiscalSummary } from '../api';
import { useFiscalStore } from '../store';
import FiscalMissingNotices from './FiscalMissingNotices.vue';
import FiscalWizard from './FiscalWizard.vue';

export type SummaryRow =
  | 'document'
  | 'legalName'
  | 'tradeName'
  | 'personType'
  | 'regime'
  | 'responsibilities'
  | 'responsableIva'
  | 'granContribuyente'
  | 'periodicity'
  | 'city'
  | 'billingEmail'
  | 'address'
  | 'phone'
  | 'framework'
  | 'businessType'
  | 'withholdingAgent'
  | 'reteIvaAgent'
  | 'inc'
  | 'bags'
  | 'locations';

/**
 * Resumen de solo lectura de los datos fiscales (una sola fuente) para los módulos, con «Editar en Configuración» y los
 * datos que faltan. Ofrece el asistente una sola vez (hasta completarlo) a quien puede editar.
 */
withDefaults(
  defineProps<{
    module: FiscalModule;
    rows: SummaryRow[];
    title?: string;
    description?: string;
    /** Filas propias del módulo (p. ej. correo y dirección del emisor en Facturación). */
    extra?: { label: string; value: string; field?: string }[];
    /** Pendientes que ya trae el módulo (`fiscalMissing`); si no se pasan se piden a `/fiscal/missing`. */
    missing?: FiscalMissingItem[] | null;
    /** Campo al que lleva «Editar» (deep link). */
    editField?: string;
  }>(),
  { title: 'Datos fiscales del negocio', description: 'Se configuran una sola vez en Configuración y los usan todos los módulos.', extra: () => [], missing: undefined, editField: undefined },
);

const fiscal = useFiscalStore();
void fiscal.ensureSummary();
const s = computed<FiscalSummary | null>(() => fiscal.summary);
const wizardOpen = ref(false);

const ROW_LABELS: Record<SummaryRow, string> = {
  document: 'Documento',
  legalName: 'Razón social o nombre',
  tradeName: 'Nombre comercial',
  personType: 'Tipo de persona',
  regime: 'Régimen',
  responsibilities: 'Responsabilidades del RUT',
  responsableIva: 'Responsable de IVA',
  granContribuyente: 'Gran contribuyente',
  periodicity: 'Periodicidad del IVA',
  city: 'Municipio principal',
  billingEmail: 'Correo de facturación',
  address: 'Dirección fiscal',
  phone: 'Teléfono',
  framework: 'Marco contable',
  businessType: 'Tipo de negocio',
  withholdingAgent: 'Agente de retención en la fuente',
  reteIvaAgent: 'Agente de retención de IVA',
  inc: 'Impuesto al consumo',
  bags: 'Impuesto a las bolsas',
  locations: 'Sedes',
};

function value(r: SummaryRow): string {
  const b = s.value!.business;
  switch (r) {
    case 'document':
      return docText(b);
    case 'legalName':
      return b.legalName ?? 'Sin definir';
    case 'tradeName':
      return b.tradeName ?? '—';
    case 'personType':
      return b.personType ? PERSON_TYPES[b.personType] : 'Sin definir';
    case 'regime':
      return b.taxRegime === 'SIMPLE' ? `Régimen SIMPLE${b.simpleGroup ? ` · grupo ${b.simpleGroup}` : ''}` : b.taxRegime === 'ORDINARIO' ? 'Régimen ordinario' : 'Sin definir';
    case 'responsibilities':
      return b.responsibilities?.length ? b.responsibilities.map((k) => `${k} ${FISCAL_RESPONSIBILITIES[k] ?? ''}`.trim()).join(' · ') : 'Sin definir';
    case 'responsableIva':
      return yesNo(b.responsableIva, 'Sí (por confirmar)');
    case 'granContribuyente':
      return yesNo(b.granContribuyente);
    case 'periodicity':
      return b.ivaPeriodicity ? `${IVA_PERIODICITIES[b.ivaPeriodicity].friendly}${b.periodicityConfirmed ? '' : ' (sin confirmar)'}` : 'Sin confirmar';
    case 'city':
      return b.cityName ? `${b.cityName}${b.cityCode ? ` (${b.cityCode})` : ''}` : (b.cityCode ?? 'Sin definir');
    case 'billingEmail':
      return b.billingEmail || 'Sin definir';
    case 'address':
      return b.address || 'Sin definir';
    case 'phone':
      return b.phone || '—';
    case 'framework':
      return b.accountingFramework ? FRAMEWORK_TEXT[b.accountingFramework].label : 'Sin definir';
    case 'businessType':
      return b.businessType ? ACCOUNTING_BUSINESS_TYPES[b.businessType] : 'Sin definir';
    case 'withholdingAgent':
      return yesNo(b.withholdingAgent);
    case 'reteIvaAgent':
      return yesNo(b.reteIvaAgent);
    case 'inc':
      return b.incFranchise ? 'Vendes bajo franquicia (sin impuesto al consumo)' : b.incResponsible === null ? 'Según la sugerencia' : b.incResponsible ? 'Responsable' : 'No responsable';
    case 'bags':
      return b.plasticBagsEnabled ? 'Sí, entregas bolsas' : 'No';
    case 'locations': {
      const l = s.value!.locations ?? [];
      if (!l.length) return 'Sin sedes';
      return l.map((x) => `${x.name}: ${x.cityName ?? 'sin municipio'}${x.ciiu ? ` · CIIU ${x.ciiu}` : ''}${x.icaRate !== null && x.icaRate !== undefined ? ` · ${x.icaRate.toLocaleString('es-CO')} por mil` : ''}`).join(' · ');
    }
  }
}
const missingTone = (r: SummaryRow) => value(r) === 'Sin definir' || value(r) === 'Sin confirmar';
</script>

<template>
  <Card data-testid="fiscal-summary">
    <template #header>
      <div class="flex w-full flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="flex items-center gap-1.5 text-[15px] font-semibold"><Landmark class="h-4 w-4 text-primary" aria-hidden="true" /> {{ title }}</h2>
          <p class="mt-0.5 text-sm text-fg-muted">{{ description }}</p>
        </div>
        <Button v-if="fiscal.canView" variant="outline" size="sm" :to="editBusinessRoute(editField)" data-testid="fiscal-edit-link">
          <Pencil class="h-3.5 w-3.5" aria-hidden="true" /> {{ fiscal.canEdit ? 'Editar en Configuración' : 'Ver en Configuración' }}
        </Button>
      </div>
    </template>

    <div v-if="fiscal.showWizardOffer" class="mb-4 flex flex-col gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm sm:flex-row sm:items-center" data-testid="fiscal-wizard-offer">
      <Sparkles class="hidden h-5 w-5 shrink-0 text-primary sm:block" aria-hidden="true" />
      <p class="min-w-0 flex-1"><strong>Completa tus datos fiscales una sola vez.</strong> Son 4 pasos cortos y los usan Facturación, Contabilidad, Impuestos y Compras: no te los volveremos a pedir.</p>
      <div class="flex gap-2">
        <Button size="sm" data-testid="fiscal-wizard-start" @click="wizardOpen = true">Empezar</Button>
        <Button size="sm" variant="ghost" @click="fiscal.dismissOffer()">Ahora no</Button>
      </div>
    </div>

    <div v-if="!s && !fiscal.summaryError" class="space-y-2"><Skeleton class="h-5 w-1/2" /><Skeleton class="h-16" /></div>
    <Alert v-else-if="!s" variant="warning">No pudimos cargar los datos fiscales. <Button variant="link" size="sm" @click="fiscal.ensureSummary(true)">Reintentar</Button></Alert>
    <dl v-else class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2" data-testid="fiscal-summary-rows">
      <div v-for="r in rows" :key="r" :class="r === 'responsibilities' || r === 'locations' ? 'sm:col-span-2' : ''">
        <dt class="text-xs text-fg-muted">{{ ROW_LABELS[r] }}</dt>
        <dd :class="missingTone(r) ? 'text-warning' : 'font-medium'">{{ value(r) }}</dd>
      </div>
      <div v-for="x in extra" :key="x.label">
        <dt class="text-xs text-fg-muted">{{ x.label }}</dt>
        <dd :class="x.value ? 'font-medium' : 'text-warning'">{{ x.value || 'Sin definir' }}</dd>
      </div>
    </dl>
    <p v-if="s && !s.complete" class="mt-3"><Badge variant="warning" dot>Faltan {{ s.missingCount }} dato{{ s.missingCount === 1 ? '' : 's' }}</Badge></p>

    <FiscalMissingNotices class="mt-4" :items="missing" :module="module" />
    <FiscalWizard v-if="fiscal.canEdit" v-model:open="wizardOpen" />
  </Card>
</template>
