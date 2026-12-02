<script setup lang="ts">
import { formatDate } from '@vendeya/shared';
import { ArrowLeft, ArrowRight, Check, Landmark, Plus, Sparkles, Wallet, X } from 'lucide-vue-next';
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { useAccountingStore } from '../store';
import { accountingApi, bankNameError, firstDayOfMonth, MAX_BANKS, setupPayload, todayISO, WIZARD_STEPS, wizardErrors, type AccountingSettings, type WizardState, type WizardStep } from '../api';
import { BANK_KIND_LABELS, BUSINESS_TYPES, COMMON_BANKS, FRAMEWORKS, RECOMMENDED_FRAMEWORK, type BankKind, type BusinessType, type Framework } from '../labels';
import HelpTip from './HelpTip.vue';
import OpeningBalancesForm from './OpeningBalancesForm.vue';

/**
 * Asistente de configuración inicial (hasta 4 pasos). Valores por defecto listos: el comercio no toca el plan de cuentas.
 * El tipo de negocio y el marco contable son datos fiscales (Configuración › Datos fiscales): si ya existen se toman del
 * `GET /accounting/settings` (`configuredFramework`/`configuredBusinessType`) y no se vuelven a preguntar (el `POST /accounting/setup` los sigue exigiendo y se envían igual).
 * Al activar emite `done` y ofrece un paso opcional de saldos iniciales; `close` cuando el usuario lo termina u omite.
 */
const emit = defineEmits<{ done: [settings: AccountingSettings]; close: [] }>();
/** setup: los 4 pasos · opening: «¿Ya tenías dinero, deudas o mercancía?» (opcional). */
const phase = ref<'setup' | 'opening'>('setup');
const openingForm = ref(false);
const openingSaved = ref(false);

const STEP_TITLES: Record<WizardStep, string> = { business: 'Tu negocio', framework: 'Marco contable', banks: 'Bancos y billeteras', start: 'Desde cuándo' };
const step = ref(0);
const state = reactive<WizardState>({ businessType: '', framework: RECOMMENDED_FRAMEWORK, banks: [], startDate: firstDayOfMonth() });
/** Datos fiscales que ya existen (no se vuelven a preguntar). */
const known = reactive({ businessType: false, framework: false });
const steps = computed<WizardStep[]>(() => WIZARD_STEPS.filter((s) => !(s === 'business' && known.businessType) && !(s === 'framework' && known.framework)));
const current = computed<WizardStep>(() => steps.value[step.value] ?? 'start');

/** `GET /accounting/settings` dice si el marco y el tipo de negocio ya están en los datos fiscales (`configured…`). */
const accounting = useAccountingStore();
onMounted(() => {
  const s = accounting.settings;
  if (s?.configuredBusinessType && s.configuredBusinessType in BUSINESS_TYPES) {
    state.businessType = s.configuredBusinessType;
    known.businessType = true;
  }
  if (s?.configuredFramework && s.configuredFramework in FRAMEWORKS) {
    state.framework = s.configuredFramework;
    known.framework = true;
  }
});
const errors = ref<Record<string, string>>({});
const saving = ref(false);
const custom = reactive({ name: '', kind: 'BANK' as BankKind });
const customError = ref<string | null>(null);
const panel = ref<HTMLElement | null>(null);
const today = todayISO();

const businessKeys = Object.keys(BUSINESS_TYPES) as BusinessType[];
const frameworkKeys = Object.keys(FRAMEWORKS) as Framework[];
const kindOptions = (Object.keys(BANK_KIND_LABELS) as BankKind[]).map((k) => ({ value: k, label: BANK_KIND_LABELS[k] }));
const isLast = computed(() => step.value === steps.value.length - 1);

const hasBank = (name: string) => state.banks.some((b) => b.name.toLowerCase() === name.toLowerCase());
const full = computed(() => state.banks.length >= MAX_BANKS);
function toggleBank(b: { name: string; kind: BankKind }) {
  if (!hasBank(b.name) && full.value) return;
  state.banks = hasBank(b.name) ? state.banks.filter((x) => x.name.toLowerCase() !== b.name.toLowerCase()) : [...state.banks, { ...b }];
}
function addCustom() {
  customError.value = full.value ? `Máximo ${MAX_BANKS} bancos y billeteras` : bankNameError(custom.name, state.banks);
  if (customError.value) return;
  state.banks = [...state.banks, { name: custom.name.trim(), kind: custom.kind }];
  custom.name = '';
}
const customBanks = computed(() => state.banks.filter((b) => !COMMON_BANKS.some((c) => c.name.toLowerCase() === b.name.toLowerCase())));

function focusPanel() {
  void nextTick(() => panel.value?.querySelector<HTMLElement>('h3')?.focus());
}
function next() {
  errors.value = wizardErrors(state, current.value, today);
  if (Object.keys(errors.value).length) return;
  step.value++;
  focusPanel();
}
function back() {
  errors.value = {};
  step.value = Math.max(0, step.value - 1);
  focusPanel();
}

async function submit() {
  errors.value = wizardErrors(state, undefined, today);
  const firstBad = steps.value.findIndex((s) => Object.keys(wizardErrors(state, s, today)).length);
  if (firstBad !== -1) {
    step.value = firstBad;
    return;
  }
  saving.value = true;
  try {
    const s = await accountingApi.setup(setupPayload(state));
    const queued = s.backfillQueued ?? 0;
    toast.success(
      '¡Contabilidad activada!',
      queued > 0
        ? `Estamos registrando ${queued} operación(es) desde la fecha de inicio; en unos segundos las verás en tu resumen. De aquí en adelante todo se registra solo.`
        : 'Desde ahora cada venta, pago y movimiento de inventario se registra solo.',
    );
    phase.value = 'opening';
    emit('done', { ...s, configured: true });
  } catch (e) {
    notifyError(e, 'No pudimos activar la contabilidad');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Card v-if="phase === 'opening'" data-testid="acc-wz-opening">
    <div class="flex items-center gap-2 text-success"><Check class="h-5 w-5" aria-hidden="true" /><span class="text-sm font-medium">Contabilidad activada</span></div>
    <h2 class="mt-1 flex items-center gap-2 text-lg font-semibold text-fg"><Wallet class="h-5 w-5 text-primary" aria-hidden="true" /> ¿Ya tenías dinero, deudas o mercancía?</h2>
    <p class="mt-1 text-sm text-fg-muted">
      Registra tus saldos iniciales para que tu contabilidad muestre cuánto tienes de verdad en caja y bancos, cuánto te deben y cuánto debes. Es opcional: puedes hacerlo después desde «Movimiento manual».
    </p>
    <div v-if="!openingForm" class="mt-4 flex flex-col gap-2 sm:flex-row">
      <Button data-testid="acc-wz-opening-start" @click="openingForm = true"><Wallet class="h-4 w-4" /> Registrar mis saldos iniciales</Button>
      <Button variant="ghost" data-testid="acc-wz-opening-skip" @click="emit('close')">Omitir por ahora</Button>
    </div>
    <div v-else class="mt-5">
      <OpeningBalancesForm :default-date="state.startDate" @saved="openingSaved = true" @posted="openingSaved = true" />
      <div class="mt-4 flex justify-end">
        <Button :variant="openingSaved ? 'primary' : 'ghost'" @click="emit('close')">{{ openingSaved ? 'Ir a mi resumen' : 'Omitir por ahora' }}</Button>
      </div>
    </div>
  </Card>
  <Card v-else :padded="false">
    <div class="border-b border-border p-5">
      <div class="flex items-center gap-2 text-primary"><Sparkles class="h-5 w-5" aria-hidden="true" /><span class="text-sm font-medium">Configuración en {{ steps.length }} pasos</span></div>
      <h2 class="mt-1 text-lg font-semibold text-fg">Activa tu contabilidad automática</h2>
      <p class="mt-1 text-sm text-fg-muted">Te dejamos todo listo con el plan de cuentas colombiano (PUC). No necesitas saber de contabilidad: puedes cambiar cualquier respuesta después.</p>
      <div v-if="known.businessType || known.framework" class="mt-3 flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm sm:flex-row sm:items-center" data-testid="acc-wz-fiscal">
        <Landmark class="hidden h-4 w-4 shrink-0 text-primary sm:block" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          <span v-if="known.businessType">Negocio: <strong>{{ BUSINESS_TYPES[state.businessType as BusinessType].label }}</strong></span>
          <span v-if="known.businessType && known.framework"> · </span>
          <span v-if="known.framework">Marco: <strong>{{ FRAMEWORKS[state.framework as Framework].label }}</strong></span>
          <span class="block text-xs text-fg-muted">Tomados de tus datos fiscales: no te los volvemos a preguntar.</span>
        </p>
        <Button variant="link" size="sm" :to="{ name: 'settings-fiscal', query: { campo: known.businessType ? 'businessType' : 'accountingFramework' } }">Editar en Configuración</Button>
      </div>
      <ol class="mt-4 grid gap-2" :style="{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }" aria-label="Pasos de la configuración">
        <li v-for="(k, i) in steps" :key="k" :aria-current="i === step ? 'step' : undefined" class="min-w-0">
          <span :class="cn('block h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-border')" aria-hidden="true" />
          <span :class="cn('mt-1.5 block truncate text-xs', i === step ? 'font-medium text-fg' : 'text-fg-muted')">
            <span class="sr-only">Paso {{ i + 1 }}{{ i < step ? ' (listo)' : '' }}: </span>{{ STEP_TITLES[k] }}
          </span>
        </li>
      </ol>
    </div>

    <form ref="panel" class="p-5" novalidate @submit.prevent="isLast ? submit() : next()">
      <!-- Paso 1: tipo de negocio -->
      <fieldset v-if="current === 'business'" aria-describedby="acc-wz-business-error">
        <legend class="sr-only">Tipo de negocio</legend>
        <h3 tabindex="-1" class="text-base font-semibold text-fg focus:outline-none">¿Qué tipo de negocio tienes?</h3>
        <p class="mt-1 text-sm text-fg-muted">Con esto elegimos las cuentas que más vas a usar. Queda guardado en tus datos fiscales.</p>
        <div class="mt-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de negocio">
          <label
            v-for="k in businessKeys"
            :key="k"
            :class="cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring', state.businessType === k ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')"
          >
            <input v-model="state.businessType" type="radio" name="acc-business" :value="k" class="mt-1 accent-[rgb(var(--primary))]" />
            <span>
              <span class="block text-sm font-medium text-fg">{{ BUSINESS_TYPES[k].label }}</span>
              <span class="block text-xs text-fg-muted">{{ BUSINESS_TYPES[k].hint }}</span>
            </span>
          </label>
        </div>
        <p v-if="errors.businessType" id="acc-wz-business-error" class="mt-2 text-xs text-danger" role="alert">{{ errors.businessType }}</p>
      </fieldset>

      <!-- Paso 2: marco normativo -->
      <fieldset v-else-if="current === 'framework'">
        <legend class="sr-only">Marco contable</legend>
        <h3 tabindex="-1" class="flex items-center gap-1.5 text-base font-semibold text-fg focus:outline-none">¿Qué reglas contables te aplican? <HelpTip topic="framework" /></h3>
        <p class="mt-1 text-sm text-fg-muted">Si no estás seguro, deja la recomendada; tu contador la puede cambiar después.</p>
        <div class="mt-4 grid gap-2" role="radiogroup" aria-label="Marco normativo">
          <label
            v-for="k in frameworkKeys"
            :key="k"
            :class="cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring', state.framework === k ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')"
          >
            <input v-model="state.framework" type="radio" name="acc-framework" :value="k" class="mt-1 accent-[rgb(var(--primary))]" />
            <span>
              <span class="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">{{ FRAMEWORKS[k].label }} <Badge v-if="k === RECOMMENDED_FRAMEWORK" variant="primary">Recomendado</Badge></span>
              <span class="block text-xs text-fg-muted">{{ FRAMEWORKS[k].sentence }}</span>
            </span>
          </label>
        </div>
        <p v-if="errors.framework" class="mt-2 text-xs text-danger" role="alert">{{ errors.framework }}</p>
      </fieldset>

      <!-- Paso 3: bancos y billeteras -->
      <fieldset v-else-if="current === 'banks'">
        <legend class="sr-only">Bancos y billeteras</legend>
        <h3 tabindex="-1" class="text-base font-semibold text-fg focus:outline-none">¿En qué bancos y billeteras recibes dinero?</h3>
        <p class="mt-1 text-sm text-fg-muted">Creamos una cuenta para cada uno y así sabes cuánto tienes en cada lugar. Si solo recibes efectivo, sigue sin marcar ninguno.</p>
        <div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="Bancos y billeteras comunes">
          <button
            v-for="b in COMMON_BANKS"
            :key="b.name"
            type="button"
            :aria-pressed="hasBank(b.name)"
            :disabled="!hasBank(b.name) && full"
            :class="cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors', hasBank(b.name) ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg hover:bg-muted')"
            @click="toggleBank(b)"
          >
            <Check v-if="hasBank(b.name)" class="h-3.5 w-3.5" aria-hidden="true" />
            {{ b.name }}
            <span class="sr-only">({{ BANK_KIND_LABELS[b.kind] }})</span>
          </button>
        </div>
        <ul v-if="customBanks.length" class="mt-3 flex flex-wrap gap-2" aria-label="Agregados por ti">
          <li v-for="b in customBanks" :key="b.name">
            <Badge variant="primary" class="gap-1.5">
              {{ b.name }} · {{ BANK_KIND_LABELS[b.kind] }}
              <button type="button" class="rounded hover:text-fg" :aria-label="`Quitar ${b.name}`" @click="toggleBank(b)"><X class="h-3 w-3" /></button>
            </Badge>
          </li>
        </ul>
        <div class="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end">
          <FormField label="¿Otro banco o billetera?" for="acc-wz-custom" :error="customError">
            <Input id="acc-wz-custom" v-model="custom.name" placeholder="Ej.: Banco Agrario" maxlength="60" :invalid="!!customError" @keydown.enter.prevent="addCustom" />
          </FormField>
          <FormField label="Tipo" for="acc-wz-kind"><Select id="acc-wz-kind" v-model="custom.kind" :options="kindOptions" /></FormField>
          <Button variant="outline" :class="customError ? 'sm:mb-5' : ''" @click="addCustom"><Plus class="h-4 w-4" /> Agregar</Button>
        </div>
        <p v-if="errors.banks" class="mt-2 text-xs text-danger" role="alert">{{ errors.banks }}</p>
      </fieldset>

      <!-- Paso 4: fecha de inicio -->
      <fieldset v-else>
        <legend class="sr-only">Fecha de inicio</legend>
        <h3 tabindex="-1" class="text-base font-semibold text-fg focus:outline-none">¿Desde qué fecha quieres llevar la contabilidad?</h3>
        <p class="mt-1 text-sm text-fg-muted">Lo normal es el primer día de este mes. Las ventas anteriores las puedes contabilizar después desde «Pendientes».</p>
        <FormField class="mt-4 max-w-xs" label="Fecha de inicio" for="acc-wz-start" :error="errors.startDate" required>
          <Input id="acc-wz-start" v-model="state.startDate" type="date" :max="today" :invalid="!!errors.startDate" />
        </FormField>
        <div class="mt-5 rounded-lg border border-border bg-muted/30 p-4 text-sm">
          <p class="font-medium text-fg">Así quedará tu contabilidad</p>
          <ul class="mt-2 space-y-1 text-fg-muted">
            <li>Negocio: <span class="text-fg">{{ state.businessType ? BUSINESS_TYPES[state.businessType].label : '—' }}</span></li>
            <li>Marco: <span class="text-fg">{{ state.framework ? FRAMEWORKS[state.framework].label : '—' }}</span></li>
            <li>Bancos y billeteras: <span class="text-fg">{{ state.banks.length ? state.banks.map((b) => b.name).join(', ') : 'Solo efectivo' }}</span></li>
            <li>Desde: <span class="text-fg">{{ state.startDate ? formatDate(`${state.startDate}T12:00:00`) : '—' }}</span></li>
            <li>Un centro de costo por cada sede y las reglas automáticas por defecto.</li>
          </ul>
        </div>
        <Alert variant="info" class="mt-4">Los valores por defecto siguen el PUC colombiano. Te recomendamos que tu contador los revise una vez.</Alert>
      </fieldset>

      <div class="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
        <Button v-if="step > 0" variant="ghost" @click="back"><ArrowLeft class="h-4 w-4" /> Atrás</Button>
        <span v-else />
        <Button v-if="!isLast" type="submit">Siguiente <ArrowRight class="h-4 w-4" /></Button>
        <Button v-else type="submit" :loading="saving"><Check class="h-4 w-4" /> Activar contabilidad</Button>
      </div>
    </form>
  </Card>
</template>
