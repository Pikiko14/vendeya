<script setup lang="ts">
import { formatCOP, formatDateTime, IVA_PERIODICITIES, suggestIvaPeriodicity, type IvaPeriodicity } from '@vendeya/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { friendlyError, PERSON_TYPES, periodicityLabel, SOURCE_LABELS, taxesApi, type PersonType, type ProfileInput, type TaxProfile } from '../api';
import EstablishmentsCard from '../components/EstablishmentsCard.vue';
import TaxProfileBCard from '../components/TaxProfileBCard.vue';
import { useTaxesStore } from '../store';

/**
 * Perfil tributario: NIT, tipo de persona, gran contribuyente y responsable de IVA (con de dónde salió cada dato) y la
 * periodicidad del IVA sugerida (ingresos del año anterior vs. el tope en UVT) que el contador confirma.
 */
const store = useTaxesStore();
const loading = ref(true);
const error = ref<string | null>(null);
const p = computed(() => store.profile);
const readonly = computed(() => !store.canManage);

const form = reactive({ personType: null as PersonType | null, nit: '', granContribuyente: false, responsableIva: true, withholdingCity: '', notifyEmails: [] as string[], autoCertificates: true });
const tried = ref(false);
const saving = ref(false);
const saveError = ref<string | null>(null);

function fill(x: TaxProfile) {
  Object.assign(form, {
    personType: x.personType,
    nit: x.nit ?? '',
    granContribuyente: !!x.granContribuyente,
    responsableIva: x.responsableIva !== false,
    withholdingCity: x.stored?.withholdingCity ?? x.city ?? '',
    notifyEmails: [...(x.notifyEmails ?? [])],
    autoCertificates: x.autoCertificates !== false,
  });
  pForm.periodicity = x.suggestion?.periodicity ?? x.periodicity ?? 'CUATRIMESTRAL';
  if (x.periodicityConfirmed && x.periodicity) pForm.periodicity = x.periodicity;
}

async function load() {
  loading.value = true;
  error.value = null;
  await store.ensureProfile(true);
  if (store.profile) fill(store.profile);
  else error.value = 'No pudimos cargar tus datos tributarios';
  loading.value = false;
}

const errors = computed(() => {
  const e: Record<string, string> = {};
  if (!form.nit.trim()) e.nit = 'Escribe el NIT (sin el dígito de verificación)';
  else if (!/^\d{5,15}$/.test(form.nit.trim())) e.nit = 'Solo dígitos, sin puntos, guiones ni dígito de verificación';
  if (!form.personType) e.personType = 'Elige el tipo de persona';
  if (form.withholdingCity.length > 80 || /[<>]/.test(form.withholdingCity)) e.withholdingCity = 'Máximo 80 caracteres, sin < ni >';
  const bad = form.notifyEmails.find((m) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m));
  if (bad) e.notifyEmails = `Correo inválido: ${bad}`;
  else if (form.notifyEmails.length > 5) e.notifyEmails = 'Máximo 5 correos';
  return e;
});

function profilePayload(): ProfileInput {
  return {
    ...(form.personType ? { personType: form.personType } : {}),
    nit: form.nit.trim(),
    granContribuyente: form.granContribuyente,
    responsableIva: form.responsableIva,
    ...(form.withholdingCity.trim() ? { withholdingCity: form.withholdingCity.trim() } : {}),
    notifyEmails: form.notifyEmails,
    autoCertificates: form.autoCertificates,
  };
}

async function save() {
  tried.value = true;
  saveError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const r = await taxesApi.saveProfile(profilePayload());
    store.setProfile(r);
    fill(r);
    toast.success('Datos tributarios guardados');
  } catch (e) {
    saveError.value = friendlyError(e, 'No se pudieron guardar tus datos');
  } finally {
    saving.value = false;
  }
}

const source = (field: string) => {
  const s = p.value?.sources?.[field];
  return s && s !== 'TAX_PROFILE' ? SOURCE_LABELS[s] ?? null : null;
};
const dv = computed(() => (p.value?.nit && p.value.nit === form.nit.trim() && p.value.dv !== null && p.value.dv !== undefined ? String(p.value.dv) : null));

// ── Periodicidad del IVA ──
const pForm = reactive({ periodicity: 'CUATRIMESTRAL' as IvaPeriodicity, income: null as number | null, reason: '', reviewed: false });
const pTried = ref(false);
const confirming = ref(false);
const pError = ref<string | null>(null);
const sug = computed(() => p.value?.suggestion ?? null);
/** Si el contador escribe los ingresos (la contabilidad no tiene el año completo), recalculamos la sugerencia aquí. */
const liveSuggestion = computed(() => {
  const s = sug.value;
  if (!s) return null;
  if (pForm.income !== null && s.uvt && s.thresholdUvt) return { ...s, ...suggestIvaPeriodicity({ grossIncomePrevYear: pForm.income, uvtPrevYear: s.uvt, thresholdUvt: s.thresholdUvt, granContribuyente: form.granContribuyente }) };
  return s;
});
const differs = computed(() => !!liveSuggestion.value && pForm.periodicity !== liveSuggestion.value.periodicity);
const pErrors = computed(() => {
  const e: Record<string, string> = {};
  if (pForm.income !== null && (!Number.isInteger(pForm.income) || pForm.income < 0)) e.income = 'Usa pesos enteros, sin decimales';
  if (differs.value && !pForm.reason.trim()) e.reason = 'Cuéntanos por qué eliges una periodicidad distinta a la sugerida';
  if (pForm.reason.length > 300 || /[<>]/.test(pForm.reason)) e.reason = 'Máximo 300 caracteres, sin < ni >';
  if (!pForm.reviewed) e.reviewed = 'Confirma que lo revisaste con tu contador';
  return e;
});

async function confirmPeriodicity() {
  pTried.value = true;
  pError.value = null;
  if (Object.keys(pErrors.value).length) return;
  confirming.value = true;
  try {
    const r = await taxesApi.confirmPeriodicity({
      periodicity: pForm.periodicity,
      ...(sug.value?.year ? { year: sug.value.year } : {}),
      ...(pForm.income !== null ? { previousYearGrossIncome: pForm.income } : {}),
      ...(pForm.reason.trim() ? { reason: pForm.reason.trim() } : {}),
    });
    store.setProfile(r);
    pTried.value = false;
    pForm.reviewed = false;
    toast.success('Periodicidad confirmada', periodicityLabel(r.periodicity));
  } catch (e) {
    pError.value = friendlyError(e, 'No se pudo confirmar la periodicidad');
  } finally {
    confirming.value = false;
  }
}
watch(
  () => p.value?.periodicityConfirmed,
  (c) => c && p.value?.periodicity && (pForm.periodicity = p.value.periodicity),
);
void load();
</script>

<template>
  <div>
    <PageHeader :title="store.term('Tus datos tributarios', 'Perfil tributario')" description="Con estos datos calculamos tus fechas de vencimiento y armamos los borradores de tus declaraciones: IVA, retenciones, ICA de cada ciudad, impuesto al consumo, bolsas y Régimen SIMPLE." />

    <div v-if="loading" class="space-y-3"><Skeleton class="h-64" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar tus datos" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="p" class="space-y-5">
      <Alert v-if="readonly" variant="info">Tienes acceso de solo lectura: puedes ver los datos, pero no cambiarlos.</Alert>

      <Card title="Datos del negocio" data-testid="profile-form">
        <form id="tax-profile-form" class="space-y-4" novalidate @submit.prevent="save">
          <p class="text-sm"><span class="text-fg-muted">Razón social:</span> <strong>{{ p.name }}</strong></p>
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField label="NIT" for="tax-nit" required :error="tried ? errors.nit : null" :hint="source('nit') ? `Lo ${source('nit')}. Sin el dígito de verificación.` : 'Solo dígitos, sin el dígito de verificación.'">
              <Input id="tax-nit" v-model="form.nit" inputmode="numeric" maxlength="15" :suffix="dv ? `DV ${dv}` : undefined" :disabled="readonly" :invalid="tried && !!errors.nit" data-testid="profile-nit" />
            </FormField>
            <FormField label="Tipo de persona" for="tax-person" required :error="tried ? errors.personType : null" :hint="source('personType') ? `Lo ${source('personType')}.` : undefined">
              <Select id="tax-person" v-model="form.personType" :options="PERSON_TYPES" placeholder="Elige…" :disabled="readonly" :invalid="tried && !!errors.personType" />
            </FormField>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <Switch id="tax-gran" v-model="form.granContribuyente" :disabled="readonly" label="Gran contribuyente" :description="source('granContribuyente') ? `Lo ${source('granContribuyente')} (responsabilidad O-13 del RUT).` : 'Responsabilidad O-13 en tu RUT. Si lo eres, declaras IVA cada dos meses.'" />
            </div>
            <div>
              <Switch id="tax-resp" v-model="form.responsableIva" :disabled="readonly" label="Responsable de IVA" :description="source('responsableIva') ? `Lo ${source('responsableIva')}.` : 'Cobras IVA en tus ventas (responsabilidad 48 del RUT).'" />
            </div>
          </div>
          <div class="rounded-lg bg-muted/40 p-3 text-sm" data-testid="profile-agents">
            <p class="flex items-center gap-1 font-medium">
              Retenciones que practicas
              <HelpTip title="Agente de retención" text="Si les descuentas retención a tus proveedores, presentas el formulario 350 cada mes. Esto se configura en Compras." />
            </p>
            <p class="mt-1 text-fg-muted">
              Retención en la fuente: <strong class="text-fg">{{ p.withholdingAgent ? 'Sí' : 'No' }}</strong> · Retención de IVA: <strong class="text-fg">{{ p.reteIvaAgent ? 'Sí' : 'No' }}</strong>.
              <RouterLink :to="{ name: 'purchases-settings' }" class="font-medium text-primary hover:underline">Cambiar en Compras</RouterLink>
            </p>
          </div>
          <FormField label="Ciudad donde se consignan las retenciones" for="tax-city" optional :error="tried ? errors.withholdingCity : null" hint="Aparece en los certificados de retención.">
            <Input id="tax-city" v-model="form.withholdingCity" maxlength="80" :disabled="readonly" />
          </FormField>
          <FormField label="Correos adicionales para los avisos" for="tax-emails" optional :error="tried ? errors.notifyEmails : null" hint="Hasta 5. Por ejemplo, el de tu contador. Los dueños y administradores ya los reciben.">
            <ChipsInput id="tax-emails" v-model="form.notifyEmails" :max="5" :max-length="200" placeholder="correo@ejemplo.com" :invalid="tried && !!errors.notifyEmails" />
          </FormField>
          <Switch id="tax-auto-cert" v-model="form.autoCertificates" :disabled="readonly" label="Enviar solos los certificados de retención" description="La retención de IVA cada dos meses y la retención en la fuente del año, a los proveedores con correo." />
          <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
          <div v-if="!readonly" class="flex justify-end"><Button type="submit" :loading="saving" data-testid="profile-save">Guardar datos</Button></div>
        </form>
      </Card>

      <Card v-if="form.responsableIva" data-testid="periodicity">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-1 text-base font-semibold">
              ¿Cada cuánto declaras IVA?
              <HelpTip title="Periodicidad del IVA" text="Bimestral (cada dos meses) si eres gran contribuyente o si tus ingresos del año anterior igualan o superan el tope en UVT; cuatrimestral (cada cuatro meses) en los demás casos." />
            </h2>
            <Badge v-if="p.periodicityConfirmed" variant="success" dot data-testid="periodicity-confirmed">Confirmada: {{ periodicityLabel(p.periodicity) }}</Badge>
            <Badge v-else variant="warning" dot>Sin confirmar</Badge>
          </div>
        </template>

        <div v-if="liveSuggestion" class="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm" data-testid="periodicity-suggestion">
          <p class="font-medium">Te sugerimos: {{ periodicityLabel(liveSuggestion.periodicity) }}</p>
          <p class="mt-1">{{ liveSuggestion.reason }}</p>
          <dl class="mt-2 grid gap-x-4 gap-y-1 text-xs text-fg-muted sm:grid-cols-3">
            <div><dt>Ingresos de {{ liveSuggestion.year - 1 }}</dt><dd class="font-medium tabular-nums text-fg">{{ formatCOP(liveSuggestion.grossIncome) }}</dd></div>
            <div v-if="liveSuggestion.thresholdUvt && liveSuggestion.uvt">
              <dt>Tope ({{ liveSuggestion.thresholdUvt.toLocaleString('es-CO') }} UVT × {{ formatCOP(liveSuggestion.uvt) }})</dt>
              <dd class="font-medium tabular-nums text-fg">{{ formatCOP(liveSuggestion.thresholdPesos) }}</dd>
            </div>
            <div><dt>Ingresos tomados de</dt><dd class="text-fg">{{ pForm.income !== null || liveSuggestion.incomeSource === 'ACCOUNTANT' ? 'lo que escribió el contador' : 'tu contabilidad (cuentas 41)' }}</dd></div>
          </dl>
          <p v-if="!liveSuggestion.incomeComplete && pForm.income === null" class="mt-2 text-xs text-warning" data-testid="periodicity-incomplete">
            Tu contabilidad en VendeYa no tiene todo el año {{ liveSuggestion.year - 1 }}: escribe abajo los ingresos brutos de ese año para que la sugerencia sea correcta.
          </p>
          <p v-if="store.accountantMode && !liveSuggestion.verified" class="mt-2 text-xs text-fg-muted">El tope del año está marcado como «por validar».</p>
        </div>

        <p v-if="p.periodicityConfirmed && p.periodicityConfirmedAt" class="mt-3 text-xs text-fg-muted">
          Confirmada el {{ formatDateTime(p.periodicityConfirmedAt) }}<template v-if="p.periodicityYear"> para {{ p.periodicityYear }}</template>.
          <template v-if="p.periodicityBasis?.reason"> Motivo: {{ p.periodicityBasis.reason }}</template>
        </p>

        <form v-if="!readonly" id="tax-periodicity-form" class="mt-4 space-y-4" novalidate @submit.prevent="confirmPeriodicity">
          <fieldset>
            <legend class="text-[13px] font-medium">{{ p.periodicityConfirmed ? 'Cambiar la periodicidad' : 'Confirma con tu contador' }}</legend>
            <div class="mt-2 grid gap-2 sm:grid-cols-2">
              <label v-for="(v, k) in IVA_PERIODICITIES" :key="k" :class="['flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm', pForm.periodicity === k ? 'border-primary bg-primary/5' : 'border-border']">
                <input v-model="pForm.periodicity" type="radio" name="tax-periodicity" :value="k" class="mt-0.5 accent-[rgb(var(--primary))]" :data-testid="`periodicity-${k}`" />
                <span><span class="font-medium">{{ v.friendly }}</span> <span class="text-fg-muted">({{ v.label.toLowerCase() }})</span>
                  <Badge v-if="liveSuggestion?.periodicity === k" variant="primary" class="ml-1">Sugerida</Badge></span>
              </label>
            </div>
          </fieldset>
          <FormField v-if="sug && (!sug.incomeComplete || pForm.income !== null)" :label="`Ingresos brutos de ${sug.year - 1}`" for="tax-income" :optional="sug.incomeComplete" :error="pTried ? pErrors.income : null" hint="Lo que facturaste ese año, según tu contador.">
            <Input id="tax-income" v-model="pForm.income" type="number" min="0" step="1" inputmode="numeric" prefix="$" :invalid="pTried && !!pErrors.income" data-testid="periodicity-income" />
          </FormField>
          <p v-if="differs" class="rounded-lg bg-warning/10 p-3 text-xs" role="status">Elegiste una periodicidad distinta a la sugerida. Quedará registrado con tu motivo.</p>
          <FormField label="Motivo" for="tax-reason" :optional="!differs" :required="differs" :error="pTried ? pErrors.reason : null">
            <Textarea id="tax-reason" v-model="pForm.reason" :rows="2" maxlength="300" :invalid="pTried && !!pErrors.reason" />
          </FormField>
          <div>
            <Checkbox id="tax-reviewed" v-model="pForm.reviewed" :invalid="pTried && !!pErrors.reviewed" data-testid="periodicity-reviewed">Lo revisé con mi contador (o soy el contador).</Checkbox>
            <p v-if="pTried && pErrors.reviewed" class="mt-1 text-xs text-danger" role="alert">{{ pErrors.reviewed }}</p>
          </div>
          <p v-if="pError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ pError }}</p>
          <div class="flex justify-end">
            <Button type="submit" :loading="confirming" data-testid="periodicity-confirm"><CheckCircle2 class="h-4 w-4" aria-hidden="true" /> Confirmar periodicidad</Button>
          </div>
        </form>
      </Card>
      <Alert v-else variant="info" title="No declaras IVA">Tu negocio no está marcado como responsable de IVA, así que no tienes que presentar el formulario 300.</Alert>

      <TaxProfileBCard />
      <EstablishmentsCard />
    </div>
  </div>
</template>
