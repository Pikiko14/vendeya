<script setup lang="ts">
import { formatCOP, SIMPLE_GROUPS } from '@vendeya/shared';
import { computed, reactive, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { friendlyError } from '../api';
import { bagsText, profileBErrors, profileBForm, profileBPayload, SIMPLE_GROUP_OPTIONS, SIMPLE_HIDDEN, taxesBApi, type ProfileBForm } from '../api-b';
import { useTaxesStore } from '../store';
import UnverifiedBadge from './UnverifiedBadge.vue';

/**
 * Perfil tributario, parte B: régimen (ordinario o SIMPLE con su grupo), impuesto al consumo (responsable o
 * franquicia), impuesto a las bolsas plásticas e ingresos del año anterior que el contador escribe.
 */
const store = useTaxesStore();
const readonly = computed(() => !store.canManage);
const p = computed(() => store.profileB);
const loading = ref(true);
const form = reactive<ProfileBForm>({ taxRegime: 'ORDINARIO', simpleGroup: null, incResponsible: null, incFranchise: false, plasticBagsEnabled: false, prevYearIncome: null });
const tried = ref(false);
const saving = ref(false);
const saveError = ref<string | null>(null);

async function load() {
  loading.value = true;
  await store.ensureProfileB(true);
  if (store.profileB) Object.assign(form, profileBForm(store.profileB));
  loading.value = false;
}
void load();
watch(p, (x) => x && Object.assign(form, profileBForm(x)));

const errors = computed(() => profileBErrors(form));
const INC_OPTIONS = [
  { value: 'AUTO', label: 'Según la sugerencia' },
  { value: 'YES', label: 'Sí, soy responsable' },
  { value: 'NO', label: 'No soy responsable' },
];
const incChoice = computed({
  get: () => (form.incResponsible === null ? 'AUTO' : form.incResponsible ? 'YES' : 'NO'),
  set: (v: string) => (form.incResponsible = v === 'AUTO' ? null : v === 'YES'),
});
const incomeYear = computed(() => p.value?.prevYearIncome?.year ?? null);

async function save() {
  tried.value = true;
  saveError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const r = await taxesBApi.saveProfileB(profileBPayload(form, incomeYear.value));
    store.setProfileB(r);
    tried.value = false;
    toast.success('Régimen e impuestos guardados');
  } catch (e) {
    saveError.value = friendlyError(e, 'No se pudieron guardar los datos');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Card data-testid="profile-b">
    <template #header>
      <h2 class="flex items-center gap-1 text-base font-semibold">
        {{ store.term('Régimen, impuesto al consumo y bolsas', 'Régimen tributario, INC y bolsas plásticas') }}
        <HelpTip title="Régimen" text="El régimen ordinario declara IVA, retenciones e ICA por separado. El Régimen SIMPLE paga un anticipo cada dos meses que incluye el ICA, y una declaración al año." />
      </h2>
    </template>
    <div v-if="loading" class="space-y-2"><Skeleton class="h-6 w-1/2" /><Skeleton class="h-20" /></div>
    <p v-else-if="!p" class="text-sm text-fg-muted">No pudimos cargar estos datos. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <form v-else id="tax-profile-b-form" class="space-y-5" novalidate @submit.prevent="save">
      <fieldset>
        <legend class="text-[13px] font-medium">¿En qué régimen estás?</legend>
        <div class="mt-2 grid gap-2 sm:grid-cols-2">
          <label v-for="r in [{ v: 'ORDINARIO', t: 'Régimen ordinario', d: 'Declaras IVA, retenciones e ICA por separado.' }, { v: 'SIMPLE', t: 'Régimen SIMPLE', d: 'Pagas un anticipo cada dos meses y una declaración al año.' }]" :key="r.v" :class="['flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm', form.taxRegime === r.v ? 'border-primary bg-primary/5' : 'border-border']">
            <input v-model="form.taxRegime" type="radio" name="tax-regime" :value="r.v" :disabled="readonly" class="mt-0.5 accent-[rgb(var(--primary))]" :data-testid="`regime-${r.v}`" />
            <span><span class="font-medium">{{ r.t }}</span><span class="block text-xs text-fg-muted">{{ r.d }}</span></span>
          </label>
        </div>
      </fieldset>

      <template v-if="form.taxRegime === 'SIMPLE'">
        <FormField label="Actividad en el SIMPLE" for="tax-simple-group" required :error="tried ? errors.simpleGroup : null" :hint="form.simpleGroup ? SIMPLE_GROUPS[form.simpleGroup].article : 'Define la tarifa de tus anticipos.'">
          <Select id="tax-simple-group" v-model="form.simpleGroup" :options="SIMPLE_GROUP_OPTIONS" placeholder="Elige tu grupo…" :disabled="readonly" :invalid="tried && !!errors.simpleGroup" data-testid="simple-group" />
        </FormField>
        <div class="rounded-lg bg-muted/40 p-3 text-sm" data-testid="simple-hidden">
          <p class="font-medium">En el SIMPLE no presentas:</p>
          <ul class="mt-1 space-y-1 text-fg-muted">
            <li v-for="h in SIMPLE_HIDDEN" :key="h.key"><strong class="text-fg">{{ h.title }}.</strong> {{ h.text }}</li>
          </ul>
          <p v-if="p.simple.exemptFromAnticipos" class="mt-2 text-success">Como persona natural con ingresos del año anterior de hasta {{ p.simple.exemptUpToUvt.toLocaleString('es-CO') }} UVT no pagas anticipos: solo la declaración anual.</p>
        </div>
      </template>

      <section class="space-y-3" aria-labelledby="tax-inc-title">
        <h3 id="tax-inc-title" class="flex items-center gap-1 text-sm font-semibold">
          {{ store.term('Impuesto al consumo (restaurantes, cafeterías y bares)', 'Impuesto nacional al consumo — INC 8 %') }}
          <HelpTip title="Impuesto al consumo" :text="`Restaurantes, cafeterías y bares cobran 8 % de impuesto al consumo en lugar de IVA. No eres responsable si eres persona natural con un solo local e ingresos del año anterior menores a ${(p.incSuggestion.thresholdUvt ?? 3500).toLocaleString('es-CO')} UVT, o si vendes bajo franquicia.`" />
        </h3>
        <p class="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm" data-testid="inc-suggestion">
          <strong>{{ p.incSuggestion.responsible ? 'Te sugerimos: responsable' : 'Te sugerimos: no responsable' }}.</strong> {{ p.incSuggestion.reason }}
          <span v-if="p.incSuggestion.thresholdPesos" class="block text-xs text-fg-muted">Tope: {{ (p.incSuggestion.thresholdUvt ?? 3500).toLocaleString('es-CO') }} UVT = {{ formatCOP(p.incSuggestion.thresholdPesos) }}.</span>
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="¿Eres responsable del impuesto al consumo?" for="tax-inc-resp">
            <Select id="tax-inc-resp" v-model="incChoice" :options="INC_OPTIONS" :disabled="readonly" data-testid="inc-responsible" />
          </FormField>
          <Switch id="tax-inc-franchise" v-model="form.incFranchise" :disabled="readonly" label="Vendo bajo franquicia" description="Las ventas de comidas bajo franquicia no llevan impuesto al consumo: llevan IVA." />
        </div>
      </section>

      <section class="space-y-2" aria-labelledby="tax-bags-title">
        <h3 id="tax-bags-title" class="text-sm font-semibold">Bolsas plásticas</h3>
        <Switch
          id="tax-bags"
          v-model="form.plasticBagsEnabled"
          :disabled="readonly"
          label="Entrego bolsas plásticas a mis clientes"
          description="Activa el contador «Bolsas» en el punto de venta y los pedidos. El impuesto se declara en el formulario 310 cada dos meses."
        />
        <p class="flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="bag-rate">
          <template v-if="p.bagRate.rate">Tarifa {{ p.bagRate.year }}: {{ formatCOP(p.bagRate.rate) }} por bolsa (p. ej. {{ bagsText(10, p.bagRate.rate) }}).</template>
          <template v-else>Aún no está cargada la tarifa por bolsa de {{ p.bagRate.year }}.</template>
          <UnverifiedBadge v-if="p.bagRate.rate && !p.bagRate.verified" :source="p.bagRate.source" />
        </p>
        <p class="text-xs text-fg-muted">El impuesto no se suma solo al precio: para cobrarlo, crea un producto «Bolsa plástica» con ese precio o inclúyelo en tus precios.</p>
      </section>

      <FormField
        :label="`Ingresos brutos de ${incomeYear ?? 'el año anterior'}`"
        for="tax-prev-income"
        :optional="p.prevYearIncome.complete"
        :error="tried ? errors.prevYearIncome : null"
        :hint="p.prevYearIncome.complete ? `Tu contabilidad tiene el año completo: ${formatCOP(p.prevYearIncome.amount)}. Escríbelo solo si tu contador tiene otro valor.` : 'Tu contabilidad en VendeYa no tiene todo ese año: escribe lo que facturaste según tu contador (define el impuesto al consumo, el SIMPLE y el régimen de ICA).'"
      >
        <Input id="tax-prev-income" v-model="form.prevYearIncome" type="number" min="0" step="1" inputmode="numeric" prefix="$" :disabled="readonly" :invalid="tried && !!errors.prevYearIncome" data-testid="prev-income" />
      </FormField>

      <ul v-if="p.notices?.length" class="space-y-1 text-sm" data-testid="profile-b-notices">
        <li v-for="(n, i) in p.notices" :key="i" class="flex gap-2"><Badge variant="primary">Aviso</Badge><span>{{ n }}</span></li>
      </ul>
      <Alert v-if="readonly" variant="info">Tienes acceso de solo lectura.</Alert>
      <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
      <div v-if="!readonly" class="flex justify-end"><Button type="submit" :loading="saving" data-testid="profile-b-save">Guardar régimen e impuestos</Button></div>
    </form>
  </Card>
</template>
