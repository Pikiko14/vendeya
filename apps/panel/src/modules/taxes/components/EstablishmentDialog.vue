<script setup lang="ts">
import { ICA_PERIODICITIES, type IcaActivityRate, type IcaPeriodicity, type IcaRegimeKey } from '@vendeya/shared';
import { computed, reactive, ref, shallowRef, useId, watch } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import { friendlyError } from '../api';
import {
  emptyEstablishmentForm,
  establishmentErrors,
  establishmentForm,
  establishmentPayload,
  ICA_GROUP_OPTIONS,
  ICA_REGIME_LABELS,
  taxesBApi,
  type Establishment,
  type EstablishmentForm,
  type EstablishmentsView,
} from '../api-b';
import { useTaxesStore } from '../store';
import UnverifiedBadge from './UnverifiedBadge.vue';

/**
 * Crear o editar un establecimiento: sede → ciudad, actividad CIIU (lista de la ciudad, con su tarifa por mil),
 * avisos y tableros, principal, sobretasa bomberil y el régimen / periodicidad de ICA que confirma el contador.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ view: EstablishmentsView; editing?: Establishment | null; preset?: Partial<EstablishmentForm> | null }>();
const emit = defineEmits<{ saved: [e: Establishment] }>();
const store = useTaxesStore();
const uid = useId();

const form = reactive<EstablishmentForm>(emptyEstablishmentForm());
const tried = ref(false);
const saving = ref(false);
const serverError = ref<string | null>(null);
const activities = shallowRef<IcaActivityRate[]>([]);
const cityInfo = shallowRef<{ researched: boolean; verified: boolean; name: string } | null>(null);
const activityQuery = ref('');

watch(
  open,
  (o) => {
    if (!o) return;
    Object.assign(form, props.editing ? establishmentForm(props.editing) : emptyEstablishmentForm({ isMain: !props.view.establishments.length, ...(props.preset ?? {}) }));
    activityQuery.value = form.ciiu ? `${form.ciiu}${form.activityLabel ? ` — ${form.activityLabel}` : ''}` : '';
    tried.value = false;
    serverError.value = null;
  },
  { immediate: true },
);

/** Actividades de la ciudad (lista para buscar por código o nombre). */
watch(
  () => [open.value, form.cityCode] as const,
  async ([o, code]) => {
    activities.value = [];
    cityInfo.value = null;
    if (!o || !/^\d{5}$/.test(code)) return;
    try {
      const c = await taxesBApi.city(code, props.view.year);
      const seen = new Set<string>();
      activities.value = (c.ica?.activities ?? []).filter((a) => !seen.has(a.code) && seen.add(a.code));
      cityInfo.value = { researched: c.researched, verified: c.verified, name: c.name };
    } catch {
      cityInfo.value = { researched: false, verified: false, name: props.view.municipalities.find((m) => m.code === code)?.name ?? code };
    }
  },
  { immediate: true },
);

const cityOptions = computed(() => props.view.municipalities.map((m) => ({ value: m.code, label: `${m.name} (${m.department})` })));
const locationOptions = computed(() => {
  const opts: { value: string | null; label: string }[] = [{ value: null, label: 'Sin sede (facturas directas, movimientos manuales)' }];
  if (props.editing?.location) opts.push({ value: props.editing.location.id, label: props.editing.location.name });
  for (const l of props.view.unassignedLocations) if (!opts.some((o) => o.value === l.id)) opts.push({ value: l.id, label: `${l.name}${l.city ? ` · ${l.city}` : ''}` });
  return opts;
});
watch(
  () => form.locationId,
  (id) => {
    const l = props.view.unassignedLocations.find((x) => x.id === id);
    if (!l || props.editing) return;
    if (!form.name.trim()) form.name = l.name;
    if (!form.cityCode && l.suggestedCityCode) form.cityCode = l.suggestedCityCode;
  },
);

/** El usuario escribe «4771» o «4771 — Comercio…»: tomamos el código y, si está en la lista, su nombre. */
function onActivity(v: string | number | null | undefined) {
  const text = String(v ?? '');
  activityQuery.value = text;
  const code = /^\s*([0-9A-Z]{3,6})\b/i.exec(text)?.[1]?.toUpperCase() ?? '';
  form.ciiu = code;
  const found = activities.value.find((a) => a.code.toUpperCase() === code);
  form.activityLabel = found ? found.label : text.replace(/^\s*[0-9A-Z]{3,6}\s*[—-]?\s*/i, '').trim();
}
const selectedActivity = computed(() => activities.value.find((a) => a.code.toUpperCase() === form.ciiu.toUpperCase()) ?? null);

const REGIME_OPTIONS = (Object.keys(ICA_REGIME_LABELS) as IcaRegimeKey[]).map((k) => ({ value: k, label: ICA_REGIME_LABELS[k].friendly }));
const PERIODICITY_OPTIONS = (Object.keys(ICA_PERIODICITIES) as IcaPeriodicity[]).map((k) => ({ value: k, label: `${ICA_PERIODICITIES[k].friendly} (${ICA_PERIODICITIES[k].label.toLowerCase()})` }));
const BOMBERIL_OPTIONS = [
  { value: 'AUTO', label: 'Según el tope de la ciudad' },
  { value: 'YES', label: 'Sí, la pago' },
  { value: 'NO', label: 'No la pago' },
] as const;
const bomberil = computed({ get: () => form.bomberil as string, set: (v: string) => (form.bomberil = v as EstablishmentForm['bomberil']) });

const errors = computed(() => establishmentErrors(form));

async function submit() {
  tried.value = true;
  serverError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const body = establishmentPayload(form, { edit: !!props.editing });
    const r = props.editing ? await taxesBApi.updateEstablishment(props.editing.id, body) : await taxesBApi.createEstablishment(body);
    emit('saved', r);
    open.value = false;
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo guardar el establecimiento');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" variant="sheet" size="lg" :title="editing ? `Editar ${editing.name}` : 'Nuevo establecimiento'" description="Cada sede pertenece a una ciudad: sus ventas pagan el ICA de esa ciudad con la tarifa de su actividad.">
    <form :id="`${uid}-form`" class="space-y-4" novalidate data-testid="establishment-form" @submit.prevent="submit">
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField label="Sede" :for="`${uid}-loc`" hint="Las ventas de esta sede se atribuyen a este establecimiento.">
          <Select :id="`${uid}-loc`" v-model="form.locationId" :options="locationOptions" data-testid="est-location" />
        </FormField>
        <FormField label="Nombre" :for="`${uid}-name`" required :error="tried ? errors.name : null">
          <Input :id="`${uid}-name`" v-model="form.name" maxlength="120" :invalid="tried && !!errors.name" data-testid="est-name" />
        </FormField>
        <FormField label="Ciudad" :for="`${uid}-city`" required :error="tried ? errors.cityCode : null">
          <Select :id="`${uid}-city`" v-model="form.cityCode" :options="cityOptions" placeholder="Elige la ciudad…" :invalid="tried && !!errors.cityCode" data-testid="est-city" />
        </FormField>
        <div v-if="cityInfo" class="self-end pb-1 text-xs">
          <Badge v-if="!cityInfo.researched" variant="warning" data-testid="est-city-missing">Sin investigar: datos por cargar</Badge>
          <UnverifiedBadge v-else-if="!cityInfo.verified" />
          <span v-else class="text-fg-muted">Tarifas de {{ cityInfo.name }} cargadas.</span>
        </div>
      </div>

      <FormField
        label="Actividad económica (CIIU)"
        :for="`${uid}-ciiu`"
        :error="tried ? errors.ciiu : null"
        :hint="activities.length ? 'Escribe el código o parte del nombre y elige de la lista.' : 'Escribe el código CIIU de tu RUT (p. ej. 4771).'"
      >
        <Input :id="`${uid}-ciiu`" :model-value="activityQuery" :list="`${uid}-activities`" autocomplete="off" :invalid="tried && !!errors.ciiu" data-testid="est-ciiu" @update:model-value="onActivity" />
        <datalist :id="`${uid}-activities`">
          <option v-for="a in activities" :key="a.code" :value="`${a.code} — ${a.label}`" />
        </datalist>
      </FormField>
      <p v-if="selectedActivity" class="flex flex-wrap items-center gap-2 text-sm" data-testid="est-rate">
        Tarifa: <strong class="tabular-nums">{{ selectedActivity.perMil.toLocaleString('es-CO') }} por mil</strong>
        <Badge v-if="selectedActivity.residual" variant="outline">Demás actividades</Badge>
        <UnverifiedBadge v-if="!selectedActivity.verified" :source="selectedActivity.source" />
      </p>
      <FormField v-if="!selectedActivity" label="Grupo de la actividad" :for="`${uid}-group`" optional hint="Si tu actividad no tiene tarifa propia en la ciudad, usamos la de «demás actividades» de este grupo.">
        <Select :id="`${uid}-group`" v-model="form.icaGroup" :options="ICA_GROUP_OPTIONS" placeholder="Elige…" />
      </FormField>

      <div class="grid gap-4 sm:grid-cols-2">
        <Switch :id="`${uid}-main`" v-model="form.isMain" label="Establecimiento principal" description="Recibe los ingresos sin sede (facturas directas, movimientos manuales)." />
        <Switch :id="`${uid}-avisos`" v-model="form.hasAvisos" label="Tiene avisos o letreros a la calle" description="Paga avisos y tableros (un % del ICA)." />
        <FormField :label="store.term('Sobretasa bomberil', 'Sobretasa bomberil')" :for="`${uid}-bomb`">
          <Select :id="`${uid}-bomb`" v-model="bomberil" :options="[...BOMBERIL_OPTIONS]" />
        </FormField>
        <Switch v-if="editing" :id="`${uid}-active`" v-model="form.active" label="Activo" description="Un establecimiento cerrado deja de recibir ingresos." />
      </div>

      <fieldset class="space-y-3 rounded-lg border border-border p-3">
        <legend class="px-1 text-[13px] font-medium">Régimen de ICA en esta ciudad</legend>
        <p v-if="editing?.suggestion" class="text-sm" data-testid="est-suggestion">
          Te sugerimos: <strong>{{ ICA_REGIME_LABELS[editing.suggestion.regime].friendly }}</strong>, {{ ICA_PERIODICITIES[editing.suggestion.periodicity].friendly.toLowerCase() }}. {{ editing.suggestion.reason }}
          <UnverifiedBadge v-if="!editing.suggestion.verified" class="ml-1" />
        </p>
        <Checkbox :id="`${uid}-confirm`" v-model="form.confirm" data-testid="est-confirm">Mi contador confirmó el régimen y cada cuánto declaro en esta ciudad.</Checkbox>
        <div v-if="form.confirm" class="grid gap-4 sm:grid-cols-2">
          <FormField label="Régimen" :for="`${uid}-regime`" required :error="tried ? errors.icaRegime : null">
            <Select :id="`${uid}-regime`" v-model="form.icaRegime" :options="REGIME_OPTIONS" placeholder="Elige…" data-testid="est-regime" />
          </FormField>
          <FormField label="Cada cuánto declaras" :for="`${uid}-per`" required>
            <Select :id="`${uid}-per`" v-model="form.icaPeriodicity" :options="PERIODICITY_OPTIONS" placeholder="Elige…" data-testid="est-periodicity" />
          </FormField>
        </div>
      </fieldset>
      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancelar</Button>
      <Button type="submit" :form="`${uid}-form`" :loading="saving" data-testid="est-submit">{{ editing ? 'Guardar cambios' : 'Crear establecimiento' }}</Button>
    </template>
  </Dialog>
</template>
