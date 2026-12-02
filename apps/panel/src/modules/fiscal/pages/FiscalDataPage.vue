<script setup lang="ts">
import { ID_TYPES, RETEIVA_AGENT_TYPES, SIMPLE_GROUPS, type IdType, type ReteIvaAgentType } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, Save, Sparkles } from 'lucide-vue-next';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { toApiError } from '@/lib/errors';
import { cn } from '@/lib/utils';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { useAccountingStore } from '@/modules/accounting/store';
import { toast } from '@/stores/toast';
import {
  BUSINESS_TYPE_OPTIONS,
  businessErrors,
  businessForm,
  businessPayload,
  FRAMEWORK_KEYS,
  FRAMEWORK_TEXT,
  fiscalApi,
  focusField,
  liveNitDv,
  regimeResponsibilities,
  RESPONSIBILITY_HELP,
  RESPONSIBILITY_KEYS,
  sourceText,
  TERMS,
  toggleResponsibility,
  type BusinessForm,
  type FiscalBusinessView,
} from '../api';
import CitySearch from '../components/CitySearch.vue';
import ConflictsCard from '../components/ConflictsCard.vue';
import FiscalMissingNotices from '../components/FiscalMissingNotices.vue';
import FiscalWizard from '../components/FiscalWizard.vue';
import IvaPeriodicityCard from '../components/IvaPeriodicityCard.vue';
import { useFiscalStore } from '../store';

/**
 * Configuración › Datos fiscales: el único lugar donde se editan los datos fiscales del negocio. Los usan Facturación
 * electrónica, Contabilidad, Impuestos, Compras y el POS. `?campo=<campo>` lleva y enfoca el dato; `?seccion=revision`
 * abre la revisión de diferencias entre módulos.
 */
const route = useRoute();
const fiscal = useFiscalStore();
const accounting = useAccountingStore();
const canEdit = computed(() => fiscal.canEdit);
const term = (friendly: string, technical: string) => (accounting.accountantMode ? technical : friendly);

const view = shallowRef<FiscalBusinessView | null>(null);
const form = ref<BusinessForm>(businessForm(null));
const loading = ref(true);
const loadError = ref<string | null>(null);
const saving = ref(false);
const tried = ref(false);
const saveError = ref<string | null>(null);
const root = ref<HTMLElement | null>(null);
const wizardOpen = ref(false);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    view.value = await fiscalApi.business();
    form.value = businessForm(view.value);
  } catch (e) {
    loadError.value = toApiError(e).message || 'No pudimos cargar tus datos fiscales';
  } finally {
    loading.value = false;
  }
}

/** Enfoca el campo del enlace («Completar») cuando la página ya está pintada. */
async function focusFromQuery() {
  const campo = typeof route.query.campo === 'string' ? route.query.campo : null;
  const seccion = typeof route.query.seccion === 'string' ? route.query.seccion : null;
  if (!campo && !seccion) return;
  await nextTick();
  await nextTick();
  focusField(root.value, seccion === 'revision' ? 'revision' : campo === 'granContribuyente' || campo === 'autorretenedor' ? 'responsibilities' : campo);
}
void load().then(focusFromQuery);
watch(() => [route.query.campo, route.query.seccion], () => !loading.value && void focusFromQuery());

const errors = computed(() => (tried.value ? businessErrors(form.value) : {}));
const dirty = computed(() => !!view.value && Object.keys(businessPayload(form.value, view.value)).length > 0);
const dv = computed(() => liveNitDv(form.value));
const isNit = computed(() => form.value.idType === 'NIT');
const idOptions = (Object.keys(ID_TYPES) as IdType[]).map((k) => ({ value: k, label: ID_TYPES[k].label }));
const simpleOptions = (Object.keys(SIMPLE_GROUPS) as (keyof typeof SIMPLE_GROUPS)[]).map((k) => ({ value: k, label: `Grupo ${k} · ${SIMPLE_GROUPS[k].label}` }));
const agentTypeOptions = [{ value: null, label: 'Según mi RUT (O-13 = gran contribuyente; O-23 = designado)' }, ...(Object.keys(RETEIVA_AGENT_TYPES) as ReteIvaAgentType[]).map((k) => ({ value: k, label: RETEIVA_AGENT_TYPES[k].label }))];
const personOptions = [
  { value: 'NATURAL' as const, label: 'Persona natural' },
  { value: 'JURIDICA' as const, label: 'Persona jurídica (empresa)' },
];
const ivaChoice = computed({
  get: () => (form.value.responsableIva === null ? 'UNKNOWN' : form.value.responsableIva ? 'YES' : 'NO'),
  set: (v: string) => (form.value.responsableIva = v === 'UNKNOWN' ? null : v === 'YES'),
});
const incChoice = computed({
  get: () => (form.value.incResponsible === null ? 'AUTO' : form.value.incResponsible ? 'YES' : 'NO'),
  set: (v: string) => (form.value.incResponsible = v === 'AUTO' ? null : v === 'YES'),
});
function setRegime(r: 'ORDINARIO' | 'SIMPLE') {
  form.value.taxRegime = r;
  form.value.responsibilities = regimeResponsibilities(form.value.responsibilities, r);
  if (r === 'ORDINARIO') form.value.simpleGroup = null;
}

/** De dónde salió el dato (si no lo escribió alguien aquí). */
const from = (field: string) => {
  const s = view.value?.sources?.[field];
  return s && s !== 'USER' ? `Tomado de ${sourceText(s)}.` : null;
};
const hint = (base: string | undefined, field: string) => [base, from(field)].filter(Boolean).join(' ') || undefined;

async function save() {
  tried.value = true;
  saveError.value = null;
  if (Object.keys(businessErrors(form.value)).length) {
    toast.error('Revisa los datos marcados');
    await nextTick();
    const first = Object.keys(businessErrors(form.value))[0];
    focusField(root.value, first === 'dv' ? 'nit' : first);
    return;
  }
  const body = businessPayload(form.value, view.value);
  if (!Object.keys(body).length) {
    toast.info('No hay cambios por guardar');
    return;
  }
  saving.value = true;
  try {
    view.value = await fiscalApi.saveBusiness(body);
    form.value = businessForm(view.value);
    tried.value = false;
    void fiscal.ensureSummary(true);
    toast.success('Datos fiscales guardados', 'Ya los usan Facturación, Contabilidad, Impuestos y Compras.');
  } catch (e) {
    const err = toApiError(e);
    saveError.value = err.code === 'INVALID_NIT' ? 'El NIT debe tener solo dígitos, sin el dígito de verificación.' : err.code === 'INVALID_DV' ? 'El dígito de verificación no coincide con el NIT.' : err.message || 'No se pudieron guardar los datos fiscales';
  } finally {
    saving.value = false;
  }
}
function discard() {
  form.value = businessForm(view.value);
  tried.value = false;
  saveError.value = null;
}

function onWizardDone(v: FiscalBusinessView) {
  view.value = v;
  form.value = businessForm(v);
}
function onPeriodicity(v: FiscalBusinessView) {
  if (v && typeof v === 'object' && 'nit' in v) view.value = v;
  else void load();
}
function onReviewed(pending: number) {
  if (view.value) view.value = { ...view.value, pendingConflicts: pending };
  void fiscal.ensureSummary(true);
}
</script>

<template>
  <div ref="root">
    <PageHeader title="Datos fiscales" description="Tus datos ante la DIAN, en un solo lugar. Los usan Facturación electrónica, Contabilidad, Impuestos, Compras y el punto de venta.">
      <template #actions>
        <Switch id="fiscal-accountant-mode" :model-value="accounting.accountantMode" label="Modo contador" @update:model-value="accounting.setAccountantMode($event)" />
        <Button v-if="canEdit && view" variant="outline" size="sm" data-testid="fiscal-open-wizard" @click="wizardOpen = true"><Sparkles class="h-4 w-4" aria-hidden="true" /> Usar el asistente</Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="space-y-3"><Skeleton class="h-40" /><Skeleton class="h-64" /></div>
    <EmptyState v-else-if="loadError" :icon="AlertTriangle" title="No pudimos cargar tus datos fiscales" :description="loadError"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="view" class="space-y-5">
      <Alert v-if="!canEdit" variant="info">Tu rol puede ver los datos fiscales, pero no cambiarlos.</Alert>
      <Alert v-if="canEdit && view.wizard?.offer && !view.wizardCompletedAt" variant="info" title="¿Primera vez aquí?">
        El asistente te guía en 4 pasos cortos. <Button variant="link" size="sm" @click="wizardOpen = true">Empezar el asistente</Button>
      </Alert>
      <Alert v-if="view.pendingConflicts > 0" variant="warning" :title="`Hay ${view.pendingConflicts} diferencia${view.pendingConflicts === 1 ? '' : 's'} por revisar`" data-testid="fiscal-conflicts-alert">
        Algunos módulos tenían valores distintos para el mismo dato.
        <RouterLink :to="{ name: 'settings-fiscal', query: { seccion: 'revision' } }" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">Revisar <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" /></RouterLink>
      </Alert>
      <FiscalMissingNotices :items="view.missing ?? []" title="Lo que falta" />

      <form id="fiscal-business-form" class="space-y-5" novalidate @submit.prevent="save">
        <fieldset :disabled="!canEdit" class="space-y-5">
          <Card title="Identificación" description="Cópialos exactamente como aparecen en tu RUT: la DIAN rechaza diferencias.">
            <div class="grid gap-4 sm:grid-cols-2">
              <div data-field="personType">
                <FormField label="Tipo de persona" for="fd-person" :hint="hint('Natural: el negocio está a tu nombre. Jurídica: una sociedad con su propio NIT.', 'personType')">
                  <Select id="fd-person" v-model="form.personType" :options="personOptions" placeholder="Elige…" />
                </FormField>
              </div>
              <div data-field="idType">
                <FormField label="Tipo de documento" for="fd-idtype" :hint="hint(undefined, 'idType')">
                  <Select id="fd-idtype" v-model="form.idType" :options="idOptions" placeholder="Elige…" />
                </FormField>
              </div>
              <div data-field="nit">
                <FormField :label="isNit ? 'NIT (sin dígito de verificación)' : 'Número de documento'" for="fd-nit" :error="errors.nit ?? errors.dv" :hint="hint(dv !== null ? `Dígito de verificación (DV): ${dv}. Lo calculamos solos.` : 'Solo dígitos, sin puntos ni guion.', 'nit')">
                  <Input id="fd-nit" v-model="form.nit" :inputmode="isNit ? 'numeric' : 'text'" maxlength="20" autocomplete="off" :suffix="dv !== null ? `-${dv}` : undefined" :invalid="!!(errors.nit ?? errors.dv)" data-testid="fd-nit" />
                </FormField>
              </div>
              <div data-field="legalName">
                <FormField :label="form.personType === 'NATURAL' ? 'Nombre completo' : 'Razón social'" for="fd-name" :error="errors.legalName" :hint="hint(undefined, 'legalName')">
                  <Input id="fd-name" v-model="form.legalName" maxlength="200" autocomplete="organization" :invalid="!!errors.legalName" data-testid="fd-name" />
                </FormField>
              </div>
              <div data-field="tradeName" class="sm:col-span-2">
                <FormField label="Nombre comercial" for="fd-trade" optional :error="errors.tradeName" :hint="hint('El nombre con el que te conocen; sale en la factura.', 'tradeName')">
                  <Input id="fd-trade" v-model="form.tradeName" maxlength="200" :invalid="!!errors.tradeName" />
                </FormField>
              </div>
            </div>
          </Card>

          <Card>
            <template #header>
              <div>
                <h2 class="flex items-center gap-1 text-[15px] font-semibold">{{ term('Cómo tributas', 'Régimen y responsabilidades') }} <HelpTip :title="TERMS.regimen.title" :text="TERMS.regimen.text" /></h2>
                <p class="mt-0.5 text-sm text-fg-muted">Define qué impuestos declaras y cómo sale tu factura.</p>
              </div>
            </template>
            <div class="space-y-5">
              <fieldset data-field="taxRegime">
                <legend class="text-[13px] font-medium">Régimen</legend>
                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                  <label v-for="r in [{ v: 'ORDINARIO', t: 'Régimen ordinario', d: 'Declaras IVA, retenciones e ICA por separado.' }, { v: 'SIMPLE', t: 'Régimen SIMPLE', d: 'Un anticipo cada dos meses (incluye el ICA) y una declaración al año.' }] as const" :key="r.v" :class="cn('flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-ring', form.taxRegime === r.v ? 'border-primary bg-primary/5' : 'border-border')">
                    <input type="radio" name="fd-regime" :value="r.v" :checked="form.taxRegime === r.v" class="mt-0.5 accent-[rgb(var(--primary))]" :data-testid="`fd-regime-${r.v}`" @change="setRegime(r.v)" />
                    <span><span class="font-medium">{{ r.t }}</span><span class="block text-xs text-fg-muted">{{ r.d }}</span></span>
                  </label>
                </div>
                <p v-if="from('taxRegime')" class="mt-1 text-xs text-fg-muted">{{ from('taxRegime') }}</p>
              </fieldset>
              <div v-if="form.taxRegime === 'SIMPLE'" data-field="simpleGroup">
                <FormField label="Grupo de actividad del SIMPLE" for="fd-simple" required :error="errors.simpleGroup" :hint="form.simpleGroup ? SIMPLE_GROUPS[form.simpleGroup].article : 'Define la tarifa de tus anticipos.'">
                  <Select id="fd-simple" v-model="form.simpleGroup" :options="simpleOptions" placeholder="Elige tu grupo…" :invalid="!!errors.simpleGroup" data-testid="fd-simple" />
                </FormField>
              </div>
              <div data-field="responsableIva">
                <FormField label="¿Eres responsable de IVA?" for="fd-iva" :hint="hint(TERMS.responsableIva.text, 'responsableIva')">
                  <template #label-extra><HelpTip :title="TERMS.responsableIva.title" :text="TERMS.responsableIva.text" /></template>
                  <Select id="fd-iva" v-model="ivaChoice" :options="[{ value: 'YES', label: 'Sí, cobro IVA' }, { value: 'NO', label: 'No, no cobro IVA' }, { value: 'UNKNOWN', label: 'No estoy seguro (se asume que sí)' }]" data-testid="fd-iva" />
                </FormField>
              </div>
              <fieldset data-field="responsibilities">
                <legend class="flex items-center gap-1 text-[13px] font-medium">Responsabilidades del RUT (casilla 53) <HelpTip :title="TERMS.responsabilidades.title" :text="TERMS.responsabilidades.text" /></legend>
                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                  <Checkbox
                    v-for="k in RESPONSIBILITY_KEYS"
                    :key="k"
                    :model-value="form.responsibilities.includes(k)"
                    :disabled="!canEdit || k === 'O-47'"
                    :data-testid="`fd-resp-${k}`"
                    @update:model-value="form.responsibilities = toggleResponsibility(form.responsibilities, k, $event)"
                  >
                    <span class="font-mono text-xs text-fg-muted">{{ k }}</span> <span class="font-medium">{{ RESPONSIBILITY_HELP[k].title }}</span>
                    <span class="block text-xs text-fg-muted">{{ RESPONSIBILITY_HELP[k].text }}</span>
                  </Checkbox>
                </div>
                <p v-if="errors.responsibilities" class="mt-1 text-xs text-danger" role="alert">{{ errors.responsibilities }}</p>
                <p class="mt-1 text-xs text-fg-muted">Gran contribuyente = O-13 · Autorretenedor = O-15. {{ from('responsibilities') ?? '' }}</p>
              </fieldset>
              <div class="grid gap-4 sm:grid-cols-2">
                <div data-field="withholdingAgent">
                  <Switch id="fd-withholding" v-model="form.withholdingAgent" :disabled="!canEdit" :label="term('Practico retención en la fuente', 'Agente de retención en la fuente')" :description="TERMS.agenteRetencion.text" />
                </div>
                <div data-field="reteIvaAgent" class="space-y-3">
                  <Switch id="fd-reteiva" v-model="form.reteIvaAgent" :disabled="!canEdit" :label="term('Practico retención de IVA', 'Agente de retención de IVA (ReteIVA)')" :description="TERMS.reteIva.text" />
                  <FormField v-if="form.reteIvaAgent" label="¿Por qué practicas retención de IVA?" for="fd-reteiva-type" :hint="form.reteIvaAgentType ? RETEIVA_AGENT_TYPES[form.reteIvaAgentType].help : undefined">
                    <Select id="fd-reteiva-type" v-model="form.reteIvaAgentType" :options="agentTypeOptions" />
                  </FormField>
                </div>
              </div>
            </div>
          </Card>

          <Card title="Facturación y ubicación" description="Salen impresos en tus facturas electrónicas y en los certificados de retención.">
            <div class="grid gap-4 sm:grid-cols-2">
              <div data-field="billingEmail">
                <FormField label="Correo de facturación" for="fd-email" :error="errors.billingEmail" :hint="hint('Donde recibes las facturas de tus proveedores.', 'billingEmail')">
                  <Input id="fd-email" v-model="form.billingEmail" type="email" maxlength="200" autocomplete="email" :invalid="!!errors.billingEmail" data-testid="fd-email" />
                </FormField>
              </div>
              <div data-field="phone">
                <FormField label="Teléfono" for="fd-phone" optional :error="errors.phone" :hint="hint(undefined, 'phone')">
                  <Input id="fd-phone" v-model="form.phone" type="tel" maxlength="20" :invalid="!!errors.phone" />
                </FormField>
              </div>
              <div data-field="address" class="sm:col-span-2">
                <FormField label="Dirección fiscal" for="fd-address" :error="errors.address" :hint="hint('Como aparece en tu RUT.', 'address')">
                  <Input id="fd-address" v-model="form.address" maxlength="200" autocomplete="street-address" :invalid="!!errors.address" />
                </FormField>
              </div>
              <div data-field="cityCode" class="sm:col-span-2">
                <FormField label="Municipio principal" for="fd-city" :error="errors.cityCode" :hint="hint(TERMS.municipio.text, 'cityCode')">
                  <CitySearch id="fd-city" v-model="form.cityCode" :disabled="!canEdit" :invalid="!!errors.cityCode" :known-name="view.cityCode === form.cityCode ? view.cityName : null" :suggested-code="view.suggestions?.cityCode ?? null" :suggested-label="view.suggestions?.cityName ?? null" />
                </FormField>
              </div>
            </div>
          </Card>

          <Card>
            <template #header>
              <div>
                <h2 class="flex items-center gap-1 text-[15px] font-semibold">Tu contabilidad <HelpTip :title="TERMS.marco.title" :text="TERMS.marco.text" /></h2>
                <p class="mt-0.5 text-sm text-fg-muted">Con esto la contabilidad elige las reglas y las cuentas que más vas a usar.</p>
              </div>
            </template>
            <div class="grid gap-4 sm:grid-cols-2">
              <fieldset data-field="accountingFramework">
                <legend class="text-[13px] font-medium">Marco contable</legend>
                <div class="mt-2 grid gap-2">
                  <label v-for="k in FRAMEWORK_KEYS" :key="k" :class="cn('flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-ring', form.accountingFramework === k ? 'border-primary bg-primary/5' : 'border-border')">
                    <input v-model="form.accountingFramework" type="radio" name="fd-framework" :value="k" class="mt-0.5 accent-[rgb(var(--primary))]" :data-testid="`fd-framework-${k}`" />
                    <span><span class="font-medium">{{ FRAMEWORK_TEXT[k].label }}</span><span class="block text-xs text-fg-muted">{{ FRAMEWORK_TEXT[k].text }}</span></span>
                  </label>
                </div>
                <p v-if="from('accountingFramework')" class="mt-1 text-xs text-fg-muted">{{ from('accountingFramework') }}</p>
              </fieldset>
              <div data-field="businessType">
                <FormField label="Tipo de negocio" for="fd-btype" :hint="hint('Para las cuentas contables y las sugerencias de impuestos.', 'businessType')">
                  <Select id="fd-btype" v-model="form.businessType" :options="BUSINESS_TYPE_OPTIONS" placeholder="Elige…" data-testid="fd-btype" />
                </FormField>
              </div>
            </div>
          </Card>

          <Card>
            <template #header>
              <div>
                <h2 class="flex items-center gap-1 text-[15px] font-semibold">{{ term('Impuesto al consumo y bolsas', 'INC (8 %) e impuesto a las bolsas plásticas') }} <HelpTip :title="TERMS.inc.title" :text="TERMS.inc.text" /></h2>
                <p class="mt-0.5 text-sm text-fg-muted">Solo aplica si vendes comidas y bebidas o entregas bolsas plásticas.</p>
              </div>
            </template>
            <div class="grid gap-4 sm:grid-cols-2">
              <div data-field="incResponsible">
                <FormField label="¿Eres responsable del impuesto al consumo?" for="fd-inc" :hint="hint('No lo eres si eres persona natural con un solo local e ingresos bajos, o si vendes bajo franquicia.', 'incResponsible')">
                  <Select id="fd-inc" v-model="incChoice" :options="[{ value: 'AUTO', label: 'Según la sugerencia de Impuestos' }, { value: 'YES', label: 'Sí, soy responsable' }, { value: 'NO', label: 'No soy responsable' }]" />
                </FormField>
              </div>
              <div data-field="incFranchise">
                <Switch id="fd-franchise" v-model="form.incFranchise" :disabled="!canEdit" label="Vendo bajo franquicia" :description="TERMS.franquicia.text" />
              </div>
              <div data-field="plasticBagsEnabled">
                <Switch id="fd-bags" v-model="form.plasticBagsEnabled" :disabled="!canEdit" label="Entrego bolsas plásticas a mis clientes" :description="TERMS.bolsas.text" />
              </div>
              <div data-field="sellsWithInc" tabindex="-1" class="rounded-lg bg-muted/40 p-3 text-sm">
                <p class="font-medium">¿Qué sedes venden con impuesto al consumo?</p>
                <p class="text-xs text-fg-muted">Se marca en cada sede (restaurante o bar), junto con su municipio y su actividad.</p>
                <RouterLink :to="{ name: 'settings-locations' }" class="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Revisar sedes <ArrowRight class="h-3 w-3" aria-hidden="true" /></RouterLink>
              </div>
            </div>
          </Card>
        </fieldset>

        <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
        <div v-if="canEdit" class="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex lg:bottom-4 flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-surface/95 p-3 shadow-card backdrop-blur" data-testid="fiscal-save-bar">
          <span v-if="dirty" class="mr-auto text-xs text-fg-muted" role="status">Tienes cambios sin guardar.</span>
          <Button v-if="dirty" variant="ghost" @click="discard">Descartar</Button>
          <Button type="submit" :loading="saving" :disabled="!dirty" data-testid="fiscal-save"><Save class="h-4 w-4" aria-hidden="true" /> Guardar datos fiscales</Button>
        </div>
      </form>

      <IvaPeriodicityCard v-if="view.effectiveResponsableIva" :business="view" :can-edit="canEdit" :accountant-mode="accounting.accountantMode" @updated="onPeriodicity" />
      <Alert v-else variant="info" title="No declaras IVA" data-field="ivaPeriodicity" tabindex="-1">Tu negocio no es responsable de IVA, así que no presentas el formulario 300 ni eliges periodicidad.</Alert>

      <ConflictsCard :can-edit="canEdit" @reviewed="onReviewed" />
    </div>

    <FiscalWizard v-if="canEdit" v-model:open="wizardOpen" @done="onWizardDone" />
  </div>
</template>
