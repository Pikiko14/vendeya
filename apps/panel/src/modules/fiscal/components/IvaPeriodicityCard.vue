<script setup lang="ts">
import { formatCOP, formatDateTime, IVA_PERIODICITIES, suggestIvaPeriodicity, type IvaPeriodicity } from '@vendeya/shared';
import { CheckCircle2 } from 'lucide-vue-next';
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { fiscalApi, TERMS, type FiscalBusinessView, type PeriodicitySuggestion } from '../api';

/**
 * Periodicidad del IVA: sugerida por los ingresos del año anterior frente al tope en UVT y confirmada por el contador
 * (`POST /fiscal/business/periodicity`). Si elige otra, debe explicar el motivo (queda auditado).
 */
const props = defineProps<{ business: FiscalBusinessView; canEdit: boolean; accountantMode?: boolean }>();
const emit = defineEmits<{ updated: [view: FiscalBusinessView] }>();

const sug = shallowRef<PeriodicitySuggestion | null>(null);
const loading = ref(true);
const form = reactive({ periodicity: 'CUATRIMESTRAL' as IvaPeriodicity, income: null as number | null, reason: '', reviewed: false });
const tried = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const label = (p: IvaPeriodicity | null | undefined) => (p ? IVA_PERIODICITIES[p].friendly : 'Sin definir');
const confirmed = computed(() => !!props.business.periodicityConfirmedAt && !!props.business.ivaPeriodicity);

async function load() {
  loading.value = true;
  try {
    sug.value = await fiscalApi.periodicity();
  } catch {
    sug.value = null;
  } finally {
    loading.value = false;
  }
  form.periodicity = confirmed.value ? props.business.ivaPeriodicity! : (sug.value?.periodicity ?? 'CUATRIMESTRAL');
}
void load();
watch(
  () => props.business.periodicityConfirmedAt,
  () => confirmed.value && (form.periodicity = props.business.ivaPeriodicity!),
);

/** Si el contador escribe los ingresos (la contabilidad no tiene el año completo), la sugerencia se recalcula aquí. */
const live = computed(() => {
  const s = sug.value;
  if (!s) return null;
  if (form.income !== null && s.uvt && s.thresholdUvt) return { ...s, ...suggestIvaPeriodicity({ grossIncomePrevYear: form.income, uvtPrevYear: s.uvt, thresholdUvt: s.thresholdUvt, granContribuyente: props.business.granContribuyente }) };
  return s;
});
const differs = computed(() => !!live.value && form.periodicity !== live.value.periodicity);
const errors = computed(() => {
  const e: Record<string, string> = {};
  if (form.income !== null && (!Number.isInteger(form.income) || form.income < 0)) e.income = 'Usa pesos enteros, sin decimales';
  if (differs.value && !form.reason.trim()) e.reason = 'Cuéntanos por qué eliges una periodicidad distinta a la sugerida';
  if (form.reason.length > 300 || /[<>]/.test(form.reason)) e.reason = 'Máximo 300 caracteres, sin < ni >';
  if (!form.reviewed) e.reviewed = 'Confirma que lo revisaste con tu contador';
  return e;
});

async function confirm() {
  tried.value = true;
  error.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const r = await fiscalApi.confirmPeriodicity({
      periodicity: form.periodicity,
      ...(sug.value?.year ? { year: sug.value.year } : {}),
      ...(form.income !== null ? { previousYearGrossIncome: form.income } : {}),
      ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
    });
    tried.value = false;
    form.reviewed = false;
    toast.success('Periodicidad confirmada', label(r?.ivaPeriodicity ?? form.periodicity));
    emit('updated', r);
  } catch (e) {
    error.value = toApiError(e).message || 'No se pudo confirmar la periodicidad';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Card data-testid="periodicity">
    <template #header>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-1 text-[15px] font-semibold">¿Cada cuánto declaras IVA? <HelpTip :title="TERMS.periodicidad.title" :text="TERMS.periodicidad.text" /></h2>
        <Badge v-if="confirmed" variant="success" dot data-testid="periodicity-confirmed">Confirmada: {{ label(business.ivaPeriodicity) }}</Badge>
        <Badge v-else variant="warning" dot>Sin confirmar</Badge>
      </div>
    </template>
    <div v-if="loading" class="space-y-2"><Skeleton class="h-16" /></div>
    <template v-else>
      <div v-if="live" class="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm" data-testid="periodicity-suggestion">
        <p class="font-medium">Te sugerimos: {{ label(live.periodicity) }}</p>
        <p class="mt-1">{{ live.reason }}</p>
        <dl class="mt-2 grid gap-x-4 gap-y-1 text-xs text-fg-muted sm:grid-cols-3">
          <div><dt>Ingresos de {{ live.year - 1 }}</dt><dd class="font-medium tabular-nums text-fg">{{ formatCOP(live.grossIncome) }}</dd></div>
          <div v-if="live.thresholdUvt && live.uvt">
            <dt>Tope ({{ live.thresholdUvt.toLocaleString('es-CO') }} UVT × {{ formatCOP(live.uvt) }})</dt>
            <dd class="font-medium tabular-nums text-fg">{{ formatCOP(live.thresholdPesos) }}</dd>
          </div>
          <div><dt>Ingresos tomados de</dt><dd class="text-fg">{{ form.income !== null || live.incomeSource === 'ACCOUNTANT' ? 'lo que escribió el contador' : 'tu contabilidad (cuentas 41)' }}</dd></div>
        </dl>
        <p v-if="!live.incomeComplete && form.income === null" class="mt-2 text-xs text-warning" data-testid="periodicity-incomplete">
          Tu contabilidad en VendeYa no tiene todo el año {{ live.year - 1 }}: escribe abajo los ingresos brutos de ese año para que la sugerencia sea correcta.
        </p>
        <p v-if="accountantMode && !live.verified" class="mt-2 text-xs text-fg-muted">El tope del año está marcado como «por validar con tu contador».</p>
      </div>
      <p v-if="confirmed && business.periodicityConfirmedAt" class="mt-3 text-xs text-fg-muted">
        Confirmada el {{ formatDateTime(business.periodicityConfirmedAt) }}<template v-if="business.periodicityYear"> para {{ business.periodicityYear }}</template>.
        <template v-if="business.periodicityBasis?.reason"> Motivo: {{ business.periodicityBasis.reason }}</template>
      </p>

      <form v-if="canEdit" id="fiscal-periodicity-form" class="mt-4 space-y-4" novalidate @submit.prevent="confirm">
        <fieldset data-field="ivaPeriodicity">
          <legend class="text-[13px] font-medium">{{ confirmed ? 'Cambiar la periodicidad' : 'Confirma con tu contador' }}</legend>
          <div class="mt-2 grid gap-2 sm:grid-cols-2">
            <label v-for="(v, k) in IVA_PERIODICITIES" :key="k" :class="['flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-ring', form.periodicity === k ? 'border-primary bg-primary/5' : 'border-border']">
              <input v-model="form.periodicity" type="radio" name="fiscal-periodicity" :value="k" class="mt-0.5 accent-[rgb(var(--primary))]" :data-testid="`periodicity-${k}`" />
              <span><span class="font-medium">{{ v.friendly }}</span> <span class="text-fg-muted">({{ v.label.toLowerCase() }})</span>
                <Badge v-if="live?.periodicity === k" variant="primary" class="ml-1">Sugerida</Badge></span>
            </label>
          </div>
        </fieldset>
        <FormField v-if="sug && (!sug.incomeComplete || form.income !== null)" :label="`Ingresos brutos de ${sug.year - 1}`" for="fiscal-income" :optional="sug.incomeComplete" :error="tried ? errors.income : null" hint="Lo que facturaste ese año, según tu contador.">
          <Input id="fiscal-income" v-model="form.income" type="number" min="0" step="1" inputmode="numeric" prefix="$" :invalid="tried && !!errors.income" data-testid="periodicity-income" />
        </FormField>
        <p v-if="differs" class="rounded-lg bg-warning/10 p-3 text-xs" role="status">Elegiste una periodicidad distinta a la sugerida. Quedará registrado con tu motivo.</p>
        <FormField label="Motivo" for="fiscal-reason" :optional="!differs" :required="differs" :error="tried ? errors.reason : null">
          <Textarea id="fiscal-reason" v-model="form.reason" :rows="2" maxlength="300" :invalid="tried && !!errors.reason" />
        </FormField>
        <div>
          <Checkbox id="fiscal-reviewed" v-model="form.reviewed" :invalid="tried && !!errors.reviewed" data-testid="periodicity-reviewed">Lo revisé con mi contador (o soy el contador).</Checkbox>
          <p v-if="tried && errors.reviewed" class="mt-1 text-xs text-danger" role="alert">{{ errors.reviewed }}</p>
        </div>
        <p v-if="error" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end">
          <Button type="submit" :loading="saving" data-testid="periodicity-confirm"><CheckCircle2 class="h-4 w-4" aria-hidden="true" /> Confirmar periodicidad</Button>
        </div>
      </form>
      <div v-else data-field="ivaPeriodicity" tabindex="-1" />
    </template>
  </Card>
</template>
