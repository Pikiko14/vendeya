<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Plus, Save, Trash2, Workflow } from 'lucide-vue-next';
import { computed, reactive, ref, shallowRef } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { categoriesApi, flattenCategories } from '@/modules/products/api';
import { toast } from '@/stores/toast';
import { CASH_SHORTAGE_TREATMENTS, type CashShortageTreatment } from '@vendeya/shared';
import { confirm } from '@/composables/useConfirm';
import { useAuthStore } from '@/stores/auth';
import { accountingApi, currentMonth, feeErrors, feeFor, MAX_FEE_PCT, monthNameCap, ruleChanges, type MethodFee, type PaymentAccount, type RuleOverride, type RulesView } from '../api';
import AccountPicker from '../components/AccountPicker.vue';
import HelpTip from '../components/HelpTip.vue';
import MonthPicker from '../components/MonthPicker.vue';
import { ACCOUNTING_METHODS, methodName } from '../labels';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
void store.ensureAccounts();
const readonly = computed(() => !store.canManage);

// ── Reglas (evento → papel → cuenta) y excepciones ──
const clone = (r: RulesView): RulesView => ({ events: r.events.map((e) => ({ ...e, roles: e.roles.map((x) => ({ ...x })) })), overrides: r.overrides.map((o) => ({ ...o })) });
const original = shallowRef<RulesView>({ events: [], overrides: [] });
const rules = ref<RulesView>({ events: [], overrides: [] });
const loading = ref(true);
const failed = ref(false);
const savingRules = ref(false);
const categories = shallowRef<{ id: string; label: string }[]>([]);

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    const r = await accountingApi.rules();
    original.value = clone(r);
    rules.value = clone(r);
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar las reglas');
  } finally {
    loading.value = false;
  }
}
void load();
categoriesApi
  .tree()
  .then((t) => (categories.value = flattenCategories(t)))
  .catch(() => undefined);

const changes = computed(() => ruleChanges(original.value, rules.value));
const eventLabelOf = (e: string) => rules.value.events.find((x) => x.event === e)?.label ?? e;
const roleOf = (e: string, role: string) => rules.value.events.find((x) => x.event === e)?.roles.find((r) => r.role === role);
const methodOptions = Object.entries(ACCOUNTING_METHODS).map(([value, label]) => ({ value, label }));
const categoryOptions = computed(() => categories.value.map((c) => ({ value: c.id, label: c.label })));
const categoryName = (o: RuleOverride) => o.categoryName ?? categories.value.find((c) => c.id === o.categoryId)?.label.replace(/^(— )+/, '') ?? 'Categoría';

/** Papeles que admiten excepción (por categoría o por medio de pago). */
const overridable = computed(() =>
  rules.value.events.flatMap((e) => e.roles.filter((r) => r.byCategory || r.byMethod).map((r) => ({ value: `${e.event}|${r.role}`, label: `${e.label}: ${r.label}`, byCategory: !!r.byCategory, byMethod: !!r.byMethod }))),
);
const ov = reactive({ target: '', method: 'CASH', categoryId: '' });
const ovTarget = computed(() => overridable.value.find((o) => o.value === ov.target) ?? overridable.value[0]);
const ovError = ref<string | null>(null);
function addOverride() {
  const t = ovTarget.value;
  if (!t) return;
  const [event, role] = t.value.split('|') as [string, string];
  const method = t.byMethod ? ov.method : null;
  const categoryId = t.byCategory ? ov.categoryId || null : null;
  if (t.byCategory && !categoryId) return void (ovError.value = 'Elige la categoría');
  if (rules.value.overrides.some((o) => o.event === event && o.role === role && o.method === method && o.categoryId === categoryId)) return void (ovError.value = 'Ya existe esa excepción');
  ovError.value = null;
  const base = roleOf(event, role);
  rules.value.overrides.push({ event, role, method, categoryId, accountId: base?.accountId ?? null });
}
function removeOverride(i: number) {
  rules.value.overrides.splice(i, 1);
}
async function saveRules() {
  if (rules.value.overrides.some((o) => !o.accountId)) return void toast.warning('Elige la cuenta de cada excepción');
  if (!changes.value.length) return void toast.info('No hay cambios por guardar');
  savingRules.value = true;
  try {
    const r = await accountingApi.saveRules(changes.value);
    if (r?.events) {
      original.value = clone(r);
      rules.value = clone(r);
    } else await load();
    toast.success('Reglas guardadas', 'Se aplican a las próximas operaciones. Las pendientes puedes reintentarlas.');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar las reglas');
  } finally {
    savingRules.value = false;
  }
}

// ── Faltantes de caja del POS ──
const shortage = ref<CashShortageTreatment>('EXPENSE');
const savingShortage = ref(false);
const shortageOptions = Object.entries(CASH_SHORTAGE_TREATMENTS).map(([value, v]) => ({ value: value as CashShortageTreatment, ...v }));
async function saveShortage() {
  savingShortage.value = true;
  try {
    store.setSettings(await accountingApi.updateSettings({ cashShortageTreatment: shortage.value }));
    toast.success('Guardado', shortage.value === 'EMPLOYEE' ? 'Los próximos faltantes de caja quedarán como dinero que te debe el cajero.' : 'Los próximos faltantes de caja se registrarán como gasto.');
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  } finally {
    savingShortage.value = false;
  }
}

// ── Reclasificar ajustes de inventario de un mes abierto (solo propietario y contador) ──
const auth = useAuthStore();
const canReclassify = computed(() => ['OWNER', 'ACCOUNTANT'].includes(auth.role ?? ''));
const reclassMonth = ref(currentMonth());
const reclassifying = ref(false);
async function reclassify() {
  const ok = await confirm({
    title: `¿Reclasificar los ajustes de ${monthNameCap(reclassMonth.value)}?`,
    description:
      'Los ajustes de inventario de ese mes que usen cuentas distintas a las reglas actuales se reversan y se vuelven a registrar con las cuentas de hoy. No se edita ni se borra nada: todo queda en los movimientos y en la auditoría. El mes debe estar abierto.',
    confirmLabel: 'Reclasificar',
  });
  if (!ok) return;
  reclassifying.value = true;
  try {
    const r = await accountingApi.reclassifyAdjustments(reclassMonth.value);
    toast.success(
      r.reclassified ? `${r.reclassified} ajuste(s) reclasificado(s)` : 'No había nada por reclasificar',
      r.unchanged ? `${r.unchanged} ajuste(s) ya usaban las cuentas actuales.` : undefined,
    );
  } catch (e) {
    notifyError(e, 'No se pudo reclasificar');
  } finally {
    reclassifying.value = false;
  }
}

// ── Medios de pago: cuenta de destino y comisiones ──
const methods = Object.keys(ACCOUNTING_METHODS);
const payAccounts = ref<PaymentAccount[]>([]);
const fees = ref<MethodFee[]>([]);
const savingSettings = ref(false);
const feeErr = computed(() => feeErrors(fees.value));
function initSettings() {
  const s = store.settings;
  shortage.value = s?.cashShortageTreatment === 'EMPLOYEE' ? 'EMPLOYEE' : 'EXPENSE';
  payAccounts.value = methods.map((m) => ({ method: m, accountId: s?.paymentAccounts?.find((p) => p.method === m)?.accountId ?? null }));
  fees.value = methods.map((m) => {
    const f = s?.fees?.find((x) => x.method === m);
    return { method: m, pct: f?.pct ?? 0, fixed: f?.fixed ?? 0 };
  });
}
initSettings();
void store.ensure().then(initSettings);

async function saveSettings() {
  if (Object.keys(feeErr.value).length) return;
  savingSettings.value = true;
  try {
    store.setSettings(
      await accountingApi.updateSettings({
        paymentAccounts: payAccounts.value.filter((p) => p.accountId),
        fees: fees.value.filter((f) => Number(f.pct) || Number(f.fixed)).map((f) => ({ method: f.method, pct: Number(f.pct) || 0, fixed: Math.trunc(Number(f.fixed) || 0) })),
      }),
    );
    initSettings();
    await load();
    toast.success('Medios de pago guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los medios de pago');
  } finally {
    savingSettings.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader :title="store.accountantMode ? 'Reglas de contabilización' : 'Reglas automáticas'" description="A qué cuentas va cada operación del negocio. Vienen listas con el PUC; cámbialas solo con la ayuda de tu contador.">
      <template #actions><HelpTip topic="rules" align="end" /></template>
    </PageHeader>
    <Alert v-if="readonly" variant="info">Estás en modo consulta: puedes ver las reglas pero no cambiarlas.</Alert>

    <Card title="Medios de pago" description="En qué cuenta entra el dinero de cada medio y cuánto te cobra de comisión (se registra como gasto financiero).">
      <template #actions><HelpTip topic="fees" align="end" /></template>
      <form class="space-y-4" novalidate @submit.prevent="saveSettings">
        <div class="hidden grid-cols-[11rem_minmax(0,1fr)_7rem_8rem_8rem] gap-3 text-xs font-medium uppercase tracking-wide text-fg-muted lg:grid">
          <span>Medio</span><span>Cuenta donde entra el dinero</span><span>Comisión %</span><span>Comisión fija</span><span>En $100.000</span>
        </div>
        <div v-for="(m, i) in methods" :key="m" class="grid gap-2 rounded-lg border border-border p-3 lg:grid-cols-[11rem_minmax(0,1fr)_7rem_8rem_8rem] lg:items-center lg:gap-3 lg:border-0 lg:p-0">
          <p class="text-sm font-medium text-fg">{{ methodName(m) }}</p>
          <AccountPicker :id="`acc-pm-${m}`" v-model="payAccounts[i]!.accountId" prefix="11" :aria-label="`Cuenta para ${methodName(m)}`" :disabled="readonly" placeholder="Por defecto" />
          <Input v-model="fees[i]!.pct" type="number" min="0" :max="MAX_FEE_PCT" step="0.01" suffix="%" :aria-label="`Comisión porcentual de ${methodName(m)}`" :disabled="readonly" :invalid="!!feeErr[i]" />
          <Input v-model="fees[i]!.fixed" type="number" min="0" step="1" prefix="$" :aria-label="`Comisión fija de ${methodName(m)}`" :disabled="readonly" :invalid="!!feeErr[i]" />
          <p class="text-sm tabular-nums text-fg-muted">
            <span class="lg:hidden">Comisión en $100.000: </span>{{ formatCOP(feeFor(100_000, { pct: Number(fees[i]!.pct) || 0, fixed: Number(fees[i]!.fixed) || 0 })) }}
          </p>
          <p v-if="feeErr[i]" class="text-xs text-danger lg:col-span-5" role="alert">{{ feeErr[i] }}</p>
        </div>
        <Button v-if="!readonly" type="submit" :loading="savingSettings"><Save class="h-4 w-4" /> Guardar medios de pago</Button>
      </form>
    </Card>

    <Card title="Faltantes de caja" description="Qué pasa cuando al cerrar el turno del punto de venta falta dinero. Aplica a los cierres desde ahora.">
      <form class="space-y-3" novalidate @submit.prevent="saveShortage">
        <fieldset :disabled="readonly" class="grid gap-3 sm:grid-cols-2">
          <legend class="sr-only">Tratamiento de los faltantes de caja</legend>
          <label v-for="o in shortageOptions" :key="o.value" class="flex cursor-pointer gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input v-model="shortage" type="radio" name="acc-shortage" :value="o.value" class="mt-1 h-4 w-4 accent-[rgb(var(--primary))]" />
            <span>
              <span class="block text-sm font-medium text-fg">{{ o.label }}</span>
              <span class="block text-xs text-fg-muted">{{ o.help }}</span>
            </span>
          </label>
        </fieldset>
        <p class="text-xs text-fg-muted">Los sobrantes de caja siempre se registran como otro ingreso. Pregúntale a tu contador cuál opción usar.</p>
        <Button v-if="!readonly" type="submit" variant="outline" :loading="savingShortage"><Save class="h-4 w-4" /> Guardar</Button>
      </form>
    </Card>

    <Card title="Reglas por operación" description="La cuenta de cada parte del registro automático.">
      <div v-if="loading" class="space-y-2"><Skeleton v-for="i in 4" :key="i" class="h-16" /></div>
      <p v-else-if="failed" class="text-sm text-fg-muted">No pudimos cargar las reglas. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
      <EmptyState v-else-if="!rules.events.length" :icon="Workflow" title="Aún no hay reglas" description="Se crean solas al configurar la contabilidad desde Inicio.">
        <Button variant="outline" :to="{ name: 'accounting' }">Ir a Inicio</Button>
      </EmptyState>
      <div v-else class="space-y-4">
        <fieldset v-for="ev in rules.events" :key="ev.event" class="rounded-lg border border-border p-4">
          <legend class="px-1 text-sm font-semibold text-fg">{{ store.accountantMode ? ev.label : ev.friendly || ev.label }}</legend>
          <p v-if="ev.help" class="mb-3 text-xs text-fg-muted">{{ ev.help }}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <FormField v-for="r in ev.roles" :key="r.role" :label="r.label" :for="`acc-rule-${ev.event}-${r.role}`" :hint="r.help" :error="r.accountId && r.accountActive === false ? 'La cuenta está desactivada: elige otra' : null">
              <AccountPicker :id="`acc-rule-${ev.event}-${r.role}`" v-model="r.accountId" :disabled="readonly" :aria-label="`${ev.label}: ${r.label}`" :invalid="r.accountActive === false" />
            </FormField>
          </div>
        </fieldset>
      </div>
    </Card>

    <Card title="Excepciones" description="Usa otra cuenta para una categoría de productos o un medio de pago. Ej.: las ventas de la categoría «Servicios» van a otra cuenta de ingresos.">
      <div v-if="!readonly && overridable.length" class="grid gap-3 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-end">
        <FormField label="Qué cambia" for="acc-ov-target"><Select id="acc-ov-target" v-model="ov.target" :options="overridable.map((o) => ({ value: o.value, label: o.label }))" :placeholder="overridable[0]?.label" /></FormField>
        <FormField v-if="ovTarget?.byMethod" label="Medio de pago" for="acc-ov-method"><Select id="acc-ov-method" v-model="ov.method" :options="methodOptions" /></FormField>
        <FormField v-else label="Categoría" for="acc-ov-cat" :error="ovError"><Select id="acc-ov-cat" v-model="ov.categoryId" :options="categoryOptions" placeholder="Elige una categoría" /></FormField>
        <Button variant="outline" @click="addOverride"><Plus class="h-4 w-4" /> Agregar</Button>
        <p v-if="ovError && ovTarget?.byMethod" class="text-xs text-danger sm:col-span-3" role="alert">{{ ovError }}</p>
      </div>
      <p v-if="!rules.overrides.length" class="mt-3 text-sm text-fg-muted">Sin excepciones: todas las operaciones usan las reglas de arriba.</p>
      <ul v-else class="mt-4 divide-y divide-border">
        <li v-for="(o, i) in rules.overrides" :key="o.id ?? `${o.event}-${o.role}-${o.method ?? o.categoryId}`" class="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:items-center">
          <p class="text-sm">
            <span class="font-medium text-fg">{{ eventLabelOf(o.event) }}: {{ roleOf(o.event, o.role)?.label ?? o.role }}</span>
            <span class="block text-xs text-fg-muted">Cuando {{ o.method ? `el medio de pago es ${methodName(o.method)}` : `la categoría es ${categoryName(o)}` }}</span>
          </p>
          <AccountPicker :id="`acc-ov-${i}`" v-model="o.accountId" :disabled="readonly" :aria-label="`Cuenta de la excepción ${i + 1}`" :invalid="!o.accountId || o.accountActive === false" />
          <Button v-if="!readonly" variant="ghost" size="icon-sm" :aria-label="`Quitar excepción ${i + 1}`" @click="removeOverride(i)"><Trash2 class="h-4 w-4" /></Button>
        </li>
      </ul>
    </Card>

    <div v-if="!readonly && rules.events.length" class="flex items-center justify-end gap-3">
      <span class="text-sm text-fg-muted" aria-live="polite">{{ changes.length ? `${changes.length} cambio(s) sin guardar` : 'Sin cambios' }}</span>
      <Button :loading="savingRules" :disabled="!changes.length" @click="saveRules"><Save class="h-4 w-4" /> Guardar reglas</Button>
    </div>

    <Card v-if="canReclassify" title="Reclasificar ajustes de inventario" description="Si cambiaste las cuentas de «Ajustes y mermas de inventario», aplica las nuevas a los ajustes de un mes que siga abierto. Los movimientos ya registrados no se editan: se reversan y se registran de nuevo.">
      <div class="flex flex-wrap items-end gap-3" data-testid="acc-reclassify">
        <MonthPicker v-model="reclassMonth" label="Mes a reclasificar" />
        <Button variant="outline" :loading="reclassifying" @click="reclassify">Reclasificar ajustes de {{ monthNameCap(reclassMonth) }}</Button>
      </div>
    </Card>
  </div>
</template>
