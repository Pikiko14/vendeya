<script setup lang="ts">
import { ICA_PERIODICITIES } from '@vendeya/shared';
import { AlertTriangle, Plus, Save, X } from 'lucide-vue-next';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { useAccountingStore } from '@/modules/accounting/store';
import { toast } from '@/stores/toast';
import {
  fiscalApi,
  focusField,
  ICA_REGIME_TEXT,
  locationErrors,
  locationForm,
  locationPayload,
  TERMS,
  type CiiuOption,
  type FiscalLocationView,
  type IcaRateResult,
  type IcaRegime,
  type LocationForm,
} from '../api';
import { useFiscalStore } from '../store';
import CiiuSearch from './CiiuSearch.vue';
import CitySearch from './CitySearch.vue';
import FiscalMissingNotices from './FiscalMissingNotices.vue';

/**
 * Datos fiscales de una sede (`GET/PUT /fiscal/locations/:id`): municipio, actividad CIIU principal y secundarias, ICA
 * (tarifa sugerida por la ciudad y la actividad, o una propia con su fuente), avisos y tableros, impuesto al consumo,
 * sede principal, régimen y periodicidad del ICA y sobretasa bomberil. `focus` enfoca un campo (enlaces «Completar»).
 */
const props = defineProps<{ locationId: string; canEdit: boolean; focus?: string | null }>();
const emit = defineEmits<{ saved: [view: FiscalLocationView] }>();

const fiscal = useFiscalStore();
const accounting = useAccountingStore();
const view = shallowRef<FiscalLocationView | null>(null);
const form = ref<LocationForm>(locationForm(null));
const loading = ref(true);
const loadError = ref<string | null>(null);
const saving = ref(false);
const tried = ref(false);
const saveError = ref<string | null>(null);
const root = ref<HTMLElement | null>(null);
const rate = shallowRef<IcaRateResult | null>(null);
const rateLoading = ref(false);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    view.value = await fiscalApi.location(props.locationId);
    form.value = locationForm(view.value);
    rate.value = view.value?.ica ? { cityName: view.value.fiscal.cityName, cityLoaded: view.value.ica.cityLoaded, rate: view.value.ica.suggestedRate, message: view.value.ica.message } : null;
  } catch (e) {
    loadError.value = toApiError(e).message || 'No pudimos cargar los datos fiscales de la sede';
  } finally {
    loading.value = false;
  }
}

async function doFocus() {
  if (!props.focus) return;
  await nextTick();
  await nextTick();
  focusField(root.value, props.focus === 'icaRateOverridePerMil' ? 'icaRate' : props.focus);
}
watch(
  () => props.locationId,
  () => void load().then(doFocus),
  { immediate: true },
);
watch(() => props.focus, () => !loading.value && void doFocus());

/** Tarifa sugerida en vivo (`GET /fiscal/ica-rate`) al cambiar el municipio o la actividad. */
let rateSeq = 0;
watch(
  () => [form.value.cityCode, form.value.ciiu] as const,
  async ([city, ciiu], old) => {
    if (loading.value || !old) return;
    const v = view.value;
    if (v && city === (v.fiscal.cityCode ?? '') && ciiu === (v.fiscal.ciiu ?? '')) {
      rate.value = v.ica ? { cityName: v.fiscal.cityName, cityLoaded: v.ica.cityLoaded, rate: v.ica.suggestedRate, message: v.ica.message } : null;
      return;
    }
    if (!/^\d{5}$/.test(city)) {
      rate.value = null;
      return;
    }
    const my = ++rateSeq;
    rateLoading.value = true;
    try {
      const r = await fiscalApi.icaRate(city, ciiu || null);
      if (my === rateSeq) rate.value = r ?? null;
    } catch {
      if (my === rateSeq) rate.value = null;
    } finally {
      if (my === rateSeq) rateLoading.value = false;
    }
  },
);

const errors = computed(() => (tried.value ? locationErrors(form.value) : {}));
const dirty = computed(() => !!view.value && Object.keys(locationPayload(form.value, view.value)).length > 0);
const suggested = computed(() => rate.value?.rate ?? null);
/** Ciudad sin cargar o tarifa sin verificar: la valida el contador. */
const unverified = computed(() => !!rate.value && (!rate.value.cityLoaded || (!!rate.value.rate && !rate.value.rate.verified)));

function pickCiiu(o: CiiuOption) {
  form.value.ciiu = o.code;
  form.value.activityLabel = o.label || '';
}
function addSecondary(o: CiiuOption) {
  if (o.code === form.value.ciiu || form.value.secondaryCiius.includes(o.code) || form.value.secondaryCiius.length >= 10) return;
  form.value.secondaryCiius = [...form.value.secondaryCiius, o.code];
}
function removeSecondary(code: string) {
  form.value.secondaryCiius = form.value.secondaryCiius.filter((c) => c !== code);
}
function useOverride(on: boolean) {
  form.value.override = on;
  if (on && form.value.icaRateOverridePerMil === null && suggested.value) form.value.icaRateOverridePerMil = suggested.value.perMil;
}

const regimeOptions = [{ value: null, label: 'Según la sugerencia de Impuestos' }, ...(Object.keys(ICA_REGIME_TEXT) as IcaRegime[]).map((k) => ({ value: k, label: ICA_REGIME_TEXT[k].label }))];
const periodicityOptions = [{ value: null, label: 'Según la ciudad' }, ...(['BIMESTRAL', 'ANUAL'] as const).map((k) => ({ value: k, label: ICA_PERIODICITIES[k].friendly }))];
const bomberilChoice = computed({
  get: () => (form.value.bomberil === null ? 'AUTO' : form.value.bomberil ? 'YES' : 'NO'),
  set: (v: string) => (form.value.bomberil = v === 'AUTO' ? null : v === 'YES'),
});

async function save() {
  tried.value = true;
  saveError.value = null;
  const e = locationErrors(form.value);
  if (Object.keys(e).length) {
    await nextTick();
    focusField(root.value, Object.keys(e)[0] === 'icaRateSource' ? 'icaRateSource' : Object.keys(e)[0]);
    return;
  }
  const body = locationPayload(form.value, view.value);
  if (!Object.keys(body).length) return;
  saving.value = true;
  try {
    const r = await fiscalApi.saveLocation(props.locationId, body);
    if (r && typeof r === 'object' && 'fiscal' in r) {
      view.value = r;
      form.value = locationForm(r);
      rate.value = r.ica ? { cityName: r.fiscal.cityName, cityLoaded: r.ica.cityLoaded, rate: r.ica.suggestedRate, message: r.ica.message } : rate.value;
    } else await load();
    tried.value = false;
    void fiscal.ensureSummary(true);
    toast.success('Datos fiscales de la sede guardados');
    emit('saved', view.value!);
  } catch (err) {
    const x = toApiError(err);
    saveError.value = x.code === 'ICA_RATE_SOURCE_REQUIRED' ? 'Indica de dónde sale la tarifa propia (acuerdo municipal o concepto de tu contador).' : x.message || 'No se pudieron guardar los datos fiscales de la sede';
  } finally {
    saving.value = false;
  }
}
function discard() {
  form.value = locationForm(view.value);
  tried.value = false;
}
</script>

<template>
  <div ref="root" data-testid="location-fiscal">
    <div v-if="loading" class="space-y-3"><Skeleton class="h-32" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="loadError" :icon="AlertTriangle" title="No pudimos cargar los datos fiscales" :description="loadError"><Button @click="load">Reintentar</Button></EmptyState>
    <form v-else-if="view" class="space-y-5" novalidate @submit.prevent="save">
      <Alert v-if="!canEdit" variant="info">Tu rol puede ver los datos fiscales de la sede, pero no cambiarlos.</Alert>
      <FiscalMissingNotices :items="view.missing ?? []" title="Lo que falta en esta sede" />

      <fieldset :disabled="!canEdit" class="space-y-5">
        <Card title="Ubicación y actividad" description="Con el municipio y la actividad calculamos el ICA de esta sede.">
          <div class="grid gap-4">
            <div data-field="cityCode">
              <FormField label="Municipio de la sede" for="lf-city" :hint="TERMS.municipio.text">
                <template #label-extra><span v-if="view.city" class="text-xs text-fg-muted">Dirección registrada: {{ view.city }}</span></template>
                <CitySearch id="lf-city" v-model="form.cityCode" :disabled="!canEdit" :invalid="!!errors.cityCode" :known-name="view.fiscal.cityCode === form.cityCode ? view.fiscal.cityName : null" :suggested-code="view.suggestions?.cityCode ?? null" :suggested-label="view.city" />
              </FormField>
              <p v-if="errors.cityCode" class="mt-1 text-xs text-danger" role="alert">{{ errors.cityCode }}</p>
            </div>

            <div data-field="ciiu">
              <FormField label="Actividad principal (CIIU)" for="lf-ciiu" :hint="TERMS.ciiu.text">
                <template #label-extra><HelpTip :title="TERMS.ciiu.title" :text="TERMS.ciiu.text" align="end" /></template>
                <p v-if="form.ciiu" class="mb-1.5 flex flex-wrap items-center gap-2 text-sm" data-testid="ciiu-selected">
                  <span class="font-mono text-xs">{{ form.ciiu }}</span> <strong>{{ form.activityLabel || 'Actividad' }}</strong>
                  <button v-if="canEdit" type="button" class="text-xs font-medium text-primary hover:underline" @click="form.ciiu = ''; form.activityLabel = ''">Quitar</button>
                </p>
                <CiiuSearch id="lf-ciiu" :city-code="form.cityCode || null" :disabled="!canEdit" :invalid="!!errors.ciiu" :placeholder="form.ciiu ? 'Cambiar actividad: busca por código o palabra' : undefined" @select="pickCiiu" />
              </FormField>
              <p v-if="errors.ciiu" class="mt-1 text-xs text-danger" role="alert">{{ errors.ciiu }}</p>
            </div>

            <div data-field="secondaryCiius">
              <FormField label="Actividades secundarias" for="lf-ciiu2" optional hint="Otras actividades de tu RUT (casillas 48 y 50). Hasta 10.">
                <ul v-if="form.secondaryCiius.length" class="mb-1.5 flex flex-wrap gap-1.5" aria-label="Actividades secundarias">
                  <li v-for="c in form.secondaryCiius" :key="c">
                    <Badge variant="primary" class="gap-1">
                      <span class="font-mono">{{ c }}</span>
                      <button v-if="canEdit" type="button" class="rounded hover:text-fg" :aria-label="`Quitar actividad ${c}`" @click="removeSecondary(c)"><X class="h-3 w-3" /></button>
                    </Badge>
                  </li>
                </ul>
                <CiiuSearch id="lf-ciiu2" :city-code="form.cityCode || null" :disabled="!canEdit || form.secondaryCiius.length >= 10" placeholder="Agregar otra actividad" @select="addSecondary" />
              </FormField>
              <p class="mt-1 flex items-center gap-1 text-xs text-fg-muted"><Plus class="h-3 w-3" aria-hidden="true" /> Elige de la lista para agregarla.</p>
            </div>
          </div>
        </Card>

        <Card>
          <template #header>
            <div class="flex w-full flex-wrap items-start justify-between gap-2">
              <div>
                <h2 class="flex items-center gap-1 text-[15px] font-semibold">{{ accounting.accountantMode ? 'ICA, avisos y tableros' : 'Impuesto de industria y comercio (ICA)' }} <HelpTip :title="TERMS.ica.title" :text="TERMS.ica.text" /></h2>
                <p class="mt-0.5 text-sm text-fg-muted">Impuesto municipal sobre lo que vende esta sede.</p>
              </div>
              <Badge v-if="unverified" variant="warning" data-testid="ica-unverified">Por validar con tu contador</Badge>
            </div>
          </template>
          <div class="space-y-5">
            <div data-field="declaresIca">
              <Switch id="lf-declares" v-model="form.declaresIca" :disabled="!canEdit" label="Declaro ICA en este municipio" description="Apágalo si esta sede no vende al público o tu contador te dijo que aquí no declaras." />
            </div>

            <div data-field="icaRate" class="space-y-3 rounded-lg border border-border p-3" data-testid="ica-rate">
              <p class="text-[13px] font-medium">Tarifa del ICA</p>
              <p v-if="rateLoading" class="text-sm text-fg-muted" role="status">Buscando la tarifa…</p>
              <template v-else>
                <p v-if="suggested" class="text-sm" data-testid="ica-suggested">
                  Sugerida: <strong class="tabular-nums">{{ suggested.perMil.toLocaleString('es-CO') }} por mil</strong>
                  <template v-if="suggested.label"> · {{ suggested.code }} {{ suggested.label }}</template>
                  <Badge v-if="suggested.residual" variant="outline" class="ml-1">Demás actividades</Badge>
                  <span v-if="accounting.accountantMode && suggested.source" class="block text-xs text-fg-muted">Fuente: {{ suggested.source }}</span>
                </p>
                <p v-else class="text-sm text-fg-muted" data-testid="ica-no-suggestion">{{ rate?.message || (form.cityCode ? 'Elige la actividad para sugerirte la tarifa.' : 'Elige el municipio y la actividad para sugerirte la tarifa.') }}</p>
                <p v-if="rate && !rate.cityLoaded && form.cityCode" class="text-xs text-warning">Aún no tenemos cargados los datos de {{ rate.cityName ?? 'este municipio' }}: por validar con tu contador.</p>
                <p v-else-if="suggested && !suggested.verified" class="text-xs text-warning">Tarifa por validar con tu contador{{ suggested.note ? `: ${suggested.note}` : '.' }}</p>
              </template>
              <Switch id="lf-override" :model-value="form.override" :disabled="!canEdit" label="Usar otra tarifa" description="Si tu contador o el acuerdo municipal indican una tarifa distinta." data-testid="ica-override" @update:model-value="useOverride" />
              <div v-if="form.override" class="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <FormField label="Tarifa propia" for="lf-rate" required :error="errors.icaRate">
                  <Input id="lf-rate" v-model="form.icaRateOverridePerMil" type="number" min="0" max="100" step="0.001" suffix="‰" :invalid="!!errors.icaRate" data-testid="ica-override-rate" />
                </FormField>
                <div data-field="icaRateSource">
                  <FormField label="¿De dónde sale?" for="lf-source" required :error="errors.icaRateSource" hint="Por ejemplo: «Acuerdo 065 de 2002, art. 12» o «Concepto de mi contador, nov. 2026».">
                    <Textarea id="lf-source" v-model="form.icaRateSource" :rows="2" maxlength="300" :invalid="!!errors.icaRateSource" data-testid="ica-override-source" />
                  </FormField>
                </div>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div data-field="hasAvisos">
                <Switch id="lf-avisos" v-model="form.hasAvisos" :disabled="!canEdit" label="Tiene aviso a la calle (avisos y tableros)" :description="TERMS.avisos.text" />
              </div>
              <div data-field="sellsWithInc">
                <Switch id="lf-inc" v-model="form.sellsWithInc" :disabled="!canEdit" label="Vende con impuesto al consumo (restaurante o bar)" :description="TERMS.inc.text" />
              </div>
              <div data-field="isMain">
                <Switch id="lf-main" v-model="form.isMain" :disabled="!canEdit" label="Sede principal" description="Lo que no tiene sede (facturas directas, movimientos manuales) se asigna aquí. Solo una sede puede ser la principal." />
              </div>
            </div>

            <details class="rounded-lg border border-border p-3" :open="accounting.accountantMode || !!form.icaRegime || !!form.icaPeriodicity || form.bomberil !== null">
              <summary class="cursor-pointer text-sm font-medium">Para tu contador: régimen, periodicidad y sobretasa bomberil</summary>
              <p class="mt-2 text-xs text-fg-muted">Si los dejas en «según…» usamos la sugerencia. Al elegir un valor queda «confirmado por tu contador».</p>
              <div class="mt-3 grid gap-4 sm:grid-cols-3">
                <div data-field="icaRegime">
                  <FormField label="Régimen de ICA" for="lf-regime" :hint="form.icaRegime ? ICA_REGIME_TEXT[form.icaRegime].text : undefined">
                    <Select id="lf-regime" v-model="form.icaRegime" :options="regimeOptions" />
                  </FormField>
                </div>
                <div data-field="icaPeriodicity">
                  <FormField label="Periodicidad del ICA" for="lf-periodicity">
                    <Select id="lf-periodicity" v-model="form.icaPeriodicity" :options="periodicityOptions" />
                  </FormField>
                </div>
                <div data-field="bomberil">
                  <FormField label="Sobretasa bomberil" for="lf-bomberil" :hint="TERMS.bomberil.text">
                    <Select id="lf-bomberil" v-model="bomberilChoice" :options="[{ value: 'AUTO', label: 'Según la ciudad' }, { value: 'YES', label: 'Sí la pago' }, { value: 'NO', label: 'No la pago' }]" />
                  </FormField>
                </div>
              </div>
              <p v-if="view.fiscal.confirmedAt" class="mt-2 text-xs text-success">Confirmado por tu contador.</p>
            </details>
          </div>
        </Card>
      </fieldset>

      <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
      <div v-if="canEdit" class="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex lg:bottom-4 flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-surface/95 p-3 shadow-card backdrop-blur">
        <span v-if="dirty" class="mr-auto text-xs text-fg-muted" role="status">Tienes cambios sin guardar.</span>
        <Button v-if="dirty" variant="ghost" @click="discard">Descartar</Button>
        <Button type="submit" :loading="saving" :disabled="!dirty" data-testid="location-fiscal-save"><Save class="h-4 w-4" aria-hidden="true" /> Guardar datos fiscales</Button>
      </div>
    </form>
  </div>
</template>
