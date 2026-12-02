<script setup lang="ts">
import { ID_TYPES, SIMPLE_GROUPS, type IdType } from '@vendeya/shared';
import { ArrowLeft, ArrowRight, Check, FileText } from 'lucide-vue-next';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import {
  BUSINESS_TYPE_OPTIONS,
  businessErrors,
  businessForm,
  businessPayload,
  FRAMEWORK_KEYS,
  FRAMEWORK_TEXT,
  fiscalApi,
  liveNitDv,
  regimeResponsibilities,
  RESPONSIBILITY_HELP,
  RESPONSIBILITY_KEYS,
  TERMS,
  toggleResponsibility,
  type BusinessForm,
  type FiscalBusinessView,
} from '../api';
import { useFiscalStore } from '../store';
import CitySearch from './CitySearch.vue';

/**
 * Asistente «Datos fiscales» (4 pasos, lenguaje sencillo). Se precarga con los datos unificados y con las sugerencias del
 * registro del negocio. Al terminar guarda (`PUT /fiscal/business`) y lo marca como hecho para todos los módulos
 * (`POST /fiscal/wizard/complete`). Sin lectura del RUT en PDF: los datos se escriben a mano.
 */
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ done: [view: FiscalBusinessView] }>();

const fiscal = useFiscalStore();
const STEPS = [
  { key: 'who', title: 'Quién eres' },
  { key: 'taxes', title: 'Cómo tributas' },
  { key: 'billing', title: 'Dónde facturas' },
  { key: 'accounting', title: 'Tu contabilidad' },
] as const;
type StepKey = (typeof STEPS)[number]['key'];
const STEP_FIELDS: Record<StepKey, string[]> = {
  who: ['personType', 'idType', 'nit', 'dv', 'legalName', 'tradeName'],
  taxes: ['taxRegime', 'simpleGroup', 'responsableIva', 'responsibilities'],
  billing: ['billingEmail', 'address', 'cityCode', 'phone'],
  accounting: ['accountingFramework', 'businessType'],
};

const step = ref(0);
const view = shallowRef<FiscalBusinessView | null>(null);
const form = ref<BusinessForm>(businessForm(null));
const loading = ref(false);
const loadError = ref(false);
const saving = ref(false);
const tried = ref(false);
const panel = ref<HTMLElement | null>(null);

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    view.value = await fiscalApi.business();
    form.value = businessForm(view.value, true);
    if (!form.value.idType) form.value.idType = form.value.personType === 'NATURAL' ? 'CC' : 'NIT';
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}
watch(
  open,
  (o) => {
    if (!o) return;
    step.value = 0;
    tried.value = false;
    void load();
  },
  { immediate: true },
);

const idOptions = (['NIT', 'CC', 'CE', 'PASAPORTE', 'PPT', 'PEP', 'DOC_EXTRANJERO'] as IdType[]).map((k) => ({ value: k, label: ID_TYPES[k].label }));
const simpleOptions = (Object.keys(SIMPLE_GROUPS) as (keyof typeof SIMPLE_GROUPS)[]).map((k) => ({ value: k, label: `Grupo ${k} · ${SIMPLE_GROUPS[k].label}` }));
const dv = computed(() => liveNitDv(form.value));
const isNit = computed(() => form.value.idType === 'NIT');
const ivaChoice = computed({
  get: () => (form.value.responsableIva === null ? 'UNKNOWN' : form.value.responsableIva ? 'YES' : 'NO'),
  set: (v: string) => (form.value.responsableIva = v === 'UNKNOWN' ? null : v === 'YES'),
});

function setRegime(r: 'ORDINARIO' | 'SIMPLE') {
  form.value.taxRegime = r;
  form.value.responsibilities = regimeResponsibilities(form.value.responsibilities, r);
  if (r === 'ORDINARIO') form.value.simpleGroup = null;
}
function setPerson(p: 'NATURAL' | 'JURIDICA') {
  form.value.personType = p;
  if (p === 'JURIDICA') form.value.idType = 'NIT';
}

/** Errores del paso (obligatorios del asistente + reglas del esquema). */
function stepErrors(k: StepKey): Record<string, string> {
  const all = businessErrors(form.value);
  const e: Record<string, string> = {};
  for (const f of STEP_FIELDS[k]) if (all[f]) e[f === 'dv' ? 'nit' : f] = all[f]!;
  const f = form.value;
  if (k === 'who') {
    if (!f.personType) e.personType ??= 'Elige si eres persona natural o jurídica';
    if (!f.idType) e.idType ??= 'Elige el tipo de documento';
    if (!f.nit.trim()) e.nit ??= isNit.value ? 'Escribe el NIT, sin el dígito de verificación' : 'Escribe el número de documento';
    if (!f.legalName.trim()) e.legalName ??= f.personType === 'NATURAL' ? 'Escribe tu nombre completo como aparece en el RUT' : 'Escribe la razón social como aparece en el RUT';
  }
  if (k === 'taxes' && !f.taxRegime) e.taxRegime ??= 'Elige tu régimen';
  if (k === 'billing') {
    if (!f.billingEmail.trim()) e.billingEmail ??= 'Escribe el correo donde recibes y envías facturas';
    if (!f.address.trim()) e.address ??= 'Escribe la dirección que aparece en tu RUT';
    if (!f.cityCode.trim()) e.cityCode ??= 'Elige el municipio principal';
  }
  if (k === 'accounting') {
    if (!f.businessType) e.businessType ??= 'Elige el tipo de negocio';
    if (!f.accountingFramework) e.accountingFramework ??= 'Elige el marco contable (si no sabes, deja el recomendado)';
  }
  return e;
}
const errors = computed(() => (tried.value ? stepErrors(STEPS[step.value]!.key) : {}));
const isLast = computed(() => step.value === STEPS.length - 1);

function focusPanel() {
  void nextTick(() => panel.value?.querySelector<HTMLElement>('h3')?.focus());
}
function next() {
  tried.value = true;
  if (Object.keys(stepErrors(STEPS[step.value]!.key)).length) return;
  tried.value = false;
  step.value++;
  if (isLast.value && !form.value.accountingFramework) form.value.accountingFramework = 'MICRO';
  focusPanel();
}
function back() {
  tried.value = false;
  step.value = Math.max(0, step.value - 1);
  focusPanel();
}

async function finish() {
  tried.value = true;
  const bad = STEPS.findIndex((s) => Object.keys(stepErrors(s.key)).length);
  if (bad !== -1) {
    step.value = bad;
    return;
  }
  saving.value = true;
  try {
    const body = businessPayload(form.value, view.value);
    if (Object.keys(body).length) await fiscalApi.saveBusiness(body);
    const done = await fiscalApi.completeWizard();
    toast.success('¡Datos fiscales listos!', 'Facturación, Contabilidad, Impuestos y Compras ya los usan. Puedes cambiarlos cuando quieras en Configuración › Datos fiscales.');
    void fiscal.ensureSummary(true);
    emit('done', done);
    open.value = false;
  } catch (e) {
    notifyError(e, 'No pudimos guardar tus datos fiscales');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" title="Asistente de datos fiscales" description="Una sola vez para todo VendeYa: facturación, contabilidad, impuestos y compras." size="lg">
    <div v-if="loading" class="space-y-3"><Skeleton class="h-8" /><Skeleton class="h-40" /></div>
    <Alert v-else-if="loadError" variant="danger" title="No pudimos cargar tus datos">
      <Button variant="link" size="sm" @click="load">Reintentar</Button>
    </Alert>
    <form v-else ref="panel" novalidate data-testid="fiscal-wizard" @submit.prevent="isLast ? finish() : next()">
      <ol class="mb-5 grid grid-cols-4 gap-2" aria-label="Pasos del asistente">
        <li v-for="(s, i) in STEPS" :key="s.key" :aria-current="i === step ? 'step' : undefined" class="min-w-0">
          <span :class="cn('block h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-border')" aria-hidden="true" />
          <span :class="cn('mt-1.5 block truncate text-xs', i === step ? 'font-medium text-fg' : 'text-fg-muted')">
            <span class="sr-only">Paso {{ i + 1 }} de {{ STEPS.length }}{{ i < step ? ' (listo)' : '' }}: </span>{{ s.title }}
          </span>
        </li>
      </ol>

      <!-- Paso 1: quién eres -->
      <fieldset v-if="step === 0" class="space-y-4">
        <legend class="sr-only">Quién eres ante la DIAN</legend>
        <h3 tabindex="-1" class="text-base font-semibold focus:outline-none">¿Quién eres ante la DIAN?</h3>
        <p class="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-sm text-fg-muted"><FileText class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> Ten a mano tu RUT y copia los datos tal como aparecen: la DIAN rechaza facturas con diferencias.</p>
        <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de persona">
          <label v-for="p in [{ v: 'NATURAL', t: 'Persona natural', d: 'Tienes el negocio a tu nombre, con tu cédula.' }, { v: 'JURIDICA', t: 'Persona jurídica (empresa)', d: 'Una sociedad (S.A.S., Ltda.…) con su propio NIT.' }] as const" :key="p.v" :class="cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 focus-within:ring-2 focus-within:ring-ring', form.personType === p.v ? 'border-primary bg-primary/5' : 'border-border')">
            <input type="radio" name="fw-person" :value="p.v" :checked="form.personType === p.v" class="mt-1 accent-[rgb(var(--primary))]" @change="setPerson(p.v)" />
            <span><span class="block text-sm font-medium">{{ p.t }}</span><span class="block text-xs text-fg-muted">{{ p.d }}</span></span>
          </label>
        </div>
        <p v-if="errors.personType" class="text-xs text-danger" role="alert">{{ errors.personType }}</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="Tipo de documento" for="fw-idtype" :error="errors.idType" required>
            <Select id="fw-idtype" v-model="form.idType" :options="idOptions" placeholder="Elige…" :invalid="!!errors.idType" />
          </FormField>
          <FormField :label="isNit ? 'NIT (sin dígito de verificación)' : 'Número de documento'" for="fw-nit" :error="errors.nit" :hint="dv !== null ? `Dígito de verificación: ${dv}` : isNit ? 'Solo los dígitos; el DV lo calculamos.' : undefined" required>
            <Input id="fw-nit" v-model="form.nit" :inputmode="isNit ? 'numeric' : 'text'" maxlength="20" autocomplete="off" :suffix="dv !== null ? `-${dv}` : undefined" :invalid="!!errors.nit" data-testid="fw-nit" />
          </FormField>
          <FormField :label="form.personType === 'NATURAL' ? 'Nombre completo' : 'Razón social'" for="fw-name" :error="errors.legalName" required>
            <Input id="fw-name" v-model="form.legalName" maxlength="200" autocomplete="organization" :invalid="!!errors.legalName" data-testid="fw-name" />
          </FormField>
          <FormField label="Nombre comercial" for="fw-trade" :error="errors.tradeName" optional hint="El nombre con el que te conocen tus clientes.">
            <Input id="fw-trade" v-model="form.tradeName" maxlength="200" />
          </FormField>
        </div>
      </fieldset>

      <!-- Paso 2: cómo tributas -->
      <fieldset v-else-if="step === 1" class="space-y-4">
        <legend class="sr-only">Cómo tributas</legend>
        <h3 tabindex="-1" class="flex items-center gap-1 text-base font-semibold focus:outline-none">¿Cómo tributas? <HelpTip :title="TERMS.regimen.title" :text="TERMS.regimen.text" /></h3>
        <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Régimen">
          <label v-for="r in [{ v: 'ORDINARIO', t: 'Régimen ordinario', d: 'Declaras IVA, retenciones e ICA por separado. Es el más común.' }, { v: 'SIMPLE', t: 'Régimen SIMPLE', d: 'Un anticipo cada dos meses que incluye el ICA, y una declaración al año.' }] as const" :key="r.v" :class="cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 focus-within:ring-2 focus-within:ring-ring', form.taxRegime === r.v ? 'border-primary bg-primary/5' : 'border-border')">
            <input type="radio" name="fw-regime" :value="r.v" :checked="form.taxRegime === r.v" class="mt-1 accent-[rgb(var(--primary))]" :data-testid="`fw-regime-${r.v}`" @change="setRegime(r.v)" />
            <span><span class="block text-sm font-medium">{{ r.t }}</span><span class="block text-xs text-fg-muted">{{ r.d }}</span></span>
          </label>
        </div>
        <p v-if="errors.taxRegime" class="text-xs text-danger" role="alert">{{ errors.taxRegime }}</p>
        <FormField v-if="form.taxRegime === 'SIMPLE'" label="Grupo de actividad del SIMPLE" for="fw-simple" :error="errors.simpleGroup" required hint="Define la tarifa de tus anticipos.">
          <Select id="fw-simple" v-model="form.simpleGroup" :options="simpleOptions" placeholder="Elige tu grupo…" :invalid="!!errors.simpleGroup" />
        </FormField>
        <FormField label="¿Cobras IVA en tus ventas?" for="fw-iva" :hint="TERMS.responsableIva.text">
          <Select id="fw-iva" v-model="ivaChoice" :options="[{ value: 'YES', label: 'Sí, soy responsable de IVA' }, { value: 'NO', label: 'No, no soy responsable de IVA' }, { value: 'UNKNOWN', label: 'No estoy seguro (lo reviso con mi contador)' }]" />
        </FormField>
        <fieldset>
          <legend class="flex items-center gap-1 text-[13px] font-medium">Responsabilidades de tu RUT (casilla 53) <HelpTip :title="TERMS.responsabilidades.title" :text="TERMS.responsabilidades.text" /></legend>
          <div class="mt-2 grid gap-2">
            <Checkbox
              v-for="k in RESPONSIBILITY_KEYS"
              :key="k"
              :model-value="form.responsibilities.includes(k)"
              :disabled="k === 'O-47'"
              @update:model-value="form.responsibilities = toggleResponsibility(form.responsibilities, k, $event)"
            >
              <span class="font-mono text-xs text-fg-muted">{{ k }}</span> <span class="font-medium">{{ RESPONSIBILITY_HELP[k].title }}</span>
              <span class="block text-xs text-fg-muted">{{ RESPONSIBILITY_HELP[k].text }}</span>
            </Checkbox>
          </div>
        </fieldset>
        <Switch id="fw-withholding" v-model="form.withholdingAgent" label="Practico retención en la fuente a mis proveedores" :description="TERMS.agenteRetencion.text" />
      </fieldset>

      <!-- Paso 3: dónde facturas -->
      <fieldset v-else-if="step === 2" class="space-y-4">
        <legend class="sr-only">Dónde facturas</legend>
        <h3 tabindex="-1" class="text-base font-semibold focus:outline-none">¿Dónde y con qué correo facturas?</h3>
        <p class="text-sm text-fg-muted">Estos datos salen impresos en cada factura electrónica.</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="Correo de facturación" for="fw-email" :error="errors.billingEmail" required hint="Donde recibes las facturas de tus proveedores y desde donde envías las tuyas.">
            <Input id="fw-email" v-model="form.billingEmail" type="email" maxlength="200" autocomplete="email" :invalid="!!errors.billingEmail" />
          </FormField>
          <FormField label="Teléfono" for="fw-phone" :error="errors.phone" optional>
            <Input id="fw-phone" v-model="form.phone" type="tel" maxlength="20" :invalid="!!errors.phone" />
          </FormField>
          <FormField label="Dirección (como en el RUT)" for="fw-address" :error="errors.address" required class="sm:col-span-2">
            <Input id="fw-address" v-model="form.address" maxlength="200" autocomplete="street-address" :invalid="!!errors.address" />
          </FormField>
          <FormField label="Municipio principal" for="fw-city" :error="errors.cityCode" required :hint="TERMS.municipio.text" class="sm:col-span-2">
            <CitySearch id="fw-city" v-model="form.cityCode" :invalid="!!errors.cityCode" :known-name="view?.cityName" :suggested-code="view?.suggestions?.cityCode ?? null" :suggested-label="view?.suggestions?.cityName ?? null" />
          </FormField>
        </div>
      </fieldset>

      <!-- Paso 4: contabilidad -->
      <fieldset v-else class="space-y-4">
        <legend class="sr-only">Tu contabilidad</legend>
        <h3 tabindex="-1" class="text-base font-semibold focus:outline-none">Tu negocio y tu contabilidad</h3>
        <FormField label="Tipo de negocio" for="fw-btype" :error="errors.businessType" required hint="Con esto elegimos las cuentas que más vas a usar.">
          <Select id="fw-btype" v-model="form.businessType" :options="BUSINESS_TYPE_OPTIONS" placeholder="Elige…" :invalid="!!errors.businessType" />
        </FormField>
        <fieldset>
          <legend class="flex items-center gap-1 text-[13px] font-medium">Marco contable <HelpTip :title="TERMS.marco.title" :text="TERMS.marco.text" /></legend>
          <div class="mt-2 grid gap-2" role="radiogroup" aria-label="Marco contable">
            <label v-for="k in FRAMEWORK_KEYS" :key="k" :class="cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 focus-within:ring-2 focus-within:ring-ring', form.accountingFramework === k ? 'border-primary bg-primary/5' : 'border-border')">
              <input v-model="form.accountingFramework" type="radio" name="fw-framework" :value="k" class="mt-1 accent-[rgb(var(--primary))]" />
              <span><span class="block text-sm font-medium">{{ FRAMEWORK_TEXT[k].label }}<span v-if="k === 'MICRO'" class="ml-1 text-xs font-normal text-primary">(recomendado)</span></span><span class="block text-xs text-fg-muted">{{ FRAMEWORK_TEXT[k].text }}</span></span>
            </label>
          </div>
          <p v-if="errors.accountingFramework" class="mt-1 text-xs text-danger" role="alert">{{ errors.accountingFramework }}</p>
        </fieldset>
        <div class="rounded-lg border border-border bg-muted/30 p-4 text-sm" data-testid="fw-summary">
          <p class="font-medium">Así quedarán tus datos</p>
          <ul class="mt-2 space-y-1 text-fg-muted">
            <li>{{ form.legalName || '—' }} · {{ form.idType ? ID_TYPES[form.idType].label : 'Documento' }} {{ form.nit }}<template v-if="dv !== null">-{{ dv }}</template></li>
            <li>{{ form.taxRegime === 'SIMPLE' ? 'Régimen SIMPLE' : 'Régimen ordinario' }} · {{ form.responsableIva === null ? 'IVA por confirmar' : form.responsableIva ? 'Responsable de IVA' : 'No responsable de IVA' }}</li>
            <li>{{ form.billingEmail || '—' }} · {{ form.address || '—' }}</li>
          </ul>
        </div>
      </fieldset>

      <div class="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
        <Button v-if="step > 0" variant="ghost" @click="back"><ArrowLeft class="h-4 w-4" /> Atrás</Button>
        <Button v-else variant="ghost" @click="open = false">Ahora no</Button>
        <Button v-if="!isLast" type="submit" data-testid="fw-next">Siguiente <ArrowRight class="h-4 w-4" /></Button>
        <Button v-else type="submit" :loading="saving" data-testid="fw-finish"><Check class="h-4 w-4" /> Guardar y terminar</Button>
      </div>
    </form>
  </Dialog>
</template>
