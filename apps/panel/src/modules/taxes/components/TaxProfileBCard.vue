<script setup lang="ts">
import { formatCOP, SIMPLE_GROUPS } from '@vendeya/shared';
import { ArrowRight } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { useFiscalStore } from '@/modules/fiscal/store';
import { toast } from '@/stores/toast';
import { friendlyError } from '../api';
import { bagsText, prevYearIncomePayload, SIMPLE_HIDDEN, taxesBApi } from '../api-b';
import { useTaxesStore } from '../store';
import UnverifiedBadge from './UnverifiedBadge.vue';

/**
 * Parte B en Impuestos: lo que se calcula con el régimen, el impuesto al consumo y las bolsas (de los datos fiscales, en
 * solo lectura con «Cambiar en Datos fiscales») y los ingresos del año anterior que escribe el contador (editable aquí).
 */
const store = useTaxesStore();
const fiscal = useFiscalStore();
const readonly = computed(() => !store.canManage);
const p = computed(() => store.profileB);
const loading = ref(true);
const income = ref<number | null>(null);
const tried = ref(false);
const saving = ref(false);
const saveError = ref<string | null>(null);

async function load() {
  loading.value = true;
  await store.ensureProfileB(true);
  loading.value = false;
}
void load();
watch(p, (x) => (income.value = x?.prevYearIncome?.source === 'ACCOUNTANT' ? x.prevYearIncome.amount : null), { immediate: true });

const incomeYear = computed(() => p.value?.prevYearIncome?.year ?? null);
const incomeError = computed(() => (income.value !== null && (!Number.isInteger(income.value) || income.value < 0) ? 'Usa pesos enteros, sin decimales' : null));
const incText = computed(() => {
  const x = p.value;
  if (!x) return '';
  if (x.incFranchise) return 'Vendes bajo franquicia: esas ventas llevan IVA, no impuesto al consumo.';
  if (x.incResponsibleConfirmed) return x.incResponsible ? 'Eres responsable del impuesto al consumo.' : 'No eres responsable del impuesto al consumo.';
  return `Según la sugerencia: ${x.incSuggestion.responsible ? 'responsable' : 'no responsable'}.`;
});

async function save() {
  tried.value = true;
  saveError.value = null;
  if (incomeError.value) return;
  const body = prevYearIncomePayload(income.value, incomeYear.value);
  if (!body) return;
  saving.value = true;
  try {
    const r = await taxesBApi.saveProfileB(body);
    store.setProfileB(r);
    tried.value = false;
    toast.success('Ingresos del año anterior guardados');
  } catch (e) {
    saveError.value = friendlyError(e, 'No se pudieron guardar los ingresos');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Card data-testid="profile-b">
    <template #header>
      <div class="flex w-full flex-wrap items-start justify-between gap-2">
        <h2 class="flex items-center gap-1 text-base font-semibold">
          {{ store.term('Régimen, impuesto al consumo y bolsas', 'Régimen tributario, INC y bolsas plásticas') }}
          <HelpTip title="Régimen" text="El régimen ordinario declara IVA, retenciones e ICA por separado. El Régimen SIMPLE paga un anticipo cada dos meses que incluye el ICA, y una declaración al año." />
        </h2>
        <Button v-if="fiscal.canView" variant="outline" size="sm" :to="{ name: 'settings-fiscal', query: { campo: 'taxRegime' } }" data-testid="profile-b-edit">
          {{ fiscal.canEdit ? 'Cambiar en Datos fiscales' : 'Ver en Datos fiscales' }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </template>
    <div v-if="loading" class="space-y-2"><Skeleton class="h-6 w-1/2" /><Skeleton class="h-20" /></div>
    <p v-else-if="!p" class="text-sm text-fg-muted">No pudimos cargar estos datos. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <div v-else class="space-y-5 text-sm">
      <dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2" data-testid="profile-b-summary">
        <div>
          <dt class="text-xs text-fg-muted">Régimen</dt>
          <dd class="font-medium">{{ p.taxRegime === 'SIMPLE' ? `Régimen SIMPLE${p.simpleGroup ? ` · grupo ${p.simpleGroup}` : ''}` : 'Régimen ordinario' }}</dd>
          <dd v-if="p.taxRegime === 'SIMPLE' && p.simpleGroup" class="text-xs text-fg-muted">{{ SIMPLE_GROUPS[p.simpleGroup].label }}</dd>
          <dd v-else-if="p.taxRegime === 'SIMPLE'" class="text-xs text-warning">Falta tu grupo del SIMPLE.</dd>
        </div>
        <div>
          <dt class="text-xs text-fg-muted">Impuesto al consumo</dt>
          <dd class="font-medium">{{ incText }}</dd>
        </div>
        <div>
          <dt class="text-xs text-fg-muted">Bolsas plásticas</dt>
          <dd class="font-medium">{{ p.plasticBagsEnabled ? 'Entregas bolsas: se declaran en el formulario 310' : 'No entregas bolsas' }}</dd>
        </div>
      </dl>

      <div v-if="p.taxRegime === 'SIMPLE'" class="rounded-lg bg-muted/40 p-3" data-testid="simple-hidden">
        <p class="font-medium">En el SIMPLE no presentas:</p>
        <ul class="mt-1 space-y-1 text-fg-muted">
          <li v-for="h in SIMPLE_HIDDEN" :key="h.key"><strong class="text-fg">{{ h.title }}.</strong> {{ h.text }}</li>
        </ul>
        <p v-if="p.simple.exemptFromAnticipos" class="mt-2 text-success">Como persona natural con ingresos del año anterior de hasta {{ p.simple.exemptUpToUvt.toLocaleString('es-CO') }} UVT no pagas anticipos: solo la declaración anual.</p>
      </div>

      <p class="rounded-lg border border-primary/20 bg-primary/5 p-3" data-testid="inc-suggestion">
        <strong>{{ p.incSuggestion.responsible ? 'Te sugerimos: responsable del impuesto al consumo' : 'Te sugerimos: no responsable del impuesto al consumo' }}.</strong> {{ p.incSuggestion.reason }}
        <span v-if="p.incSuggestion.thresholdPesos" class="block text-xs text-fg-muted">Tope: {{ (p.incSuggestion.thresholdUvt ?? 3500).toLocaleString('es-CO') }} UVT = {{ formatCOP(p.incSuggestion.thresholdPesos) }}.</span>
      </p>

      <p class="flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="bag-rate">
        <template v-if="p.bagRate.rate">Tarifa de bolsas {{ p.bagRate.year }}: {{ formatCOP(p.bagRate.rate) }} por bolsa (p. ej. {{ bagsText(10, p.bagRate.rate) }}).</template>
        <template v-else>Aún no está cargada la tarifa por bolsa de {{ p.bagRate.year }}.</template>
        <UnverifiedBadge v-if="p.bagRate.rate && !p.bagRate.verified" :source="p.bagRate.source" />
      </p>

      <form id="tax-profile-b-form" class="space-y-3" novalidate @submit.prevent="save">
        <FormField
          :label="`Ingresos brutos de ${incomeYear ?? 'el año anterior'}`"
          for="tax-prev-income"
          :optional="p.prevYearIncome.complete"
          :error="tried ? incomeError : null"
          :hint="p.prevYearIncome.complete ? `Tu contabilidad tiene el año completo: ${formatCOP(p.prevYearIncome.amount)}. Escríbelo solo si tu contador tiene otro valor.` : 'Tu contabilidad en VendeYa no tiene todo ese año: escribe lo que facturaste según tu contador (define el impuesto al consumo, el SIMPLE y el régimen de ICA).'"
        >
          <Input id="tax-prev-income" v-model="income" type="number" min="0" step="1" inputmode="numeric" prefix="$" :disabled="readonly" :invalid="tried && !!incomeError" data-testid="prev-income" />
        </FormField>
        <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
        <div v-if="!readonly" class="flex justify-end"><Button type="submit" :loading="saving" :disabled="income === null" data-testid="profile-b-save">Guardar ingresos</Button></div>
      </form>

      <ul v-if="p.notices?.length" class="space-y-1" data-testid="profile-b-notices">
        <li v-for="(n, i) in p.notices" :key="i" class="flex gap-2"><Badge variant="primary">Aviso</Badge><span>{{ n }}</span></li>
      </ul>
      <Alert v-if="readonly" variant="info">Tienes acceso de solo lectura.</Alert>
    </div>
  </Card>
</template>
