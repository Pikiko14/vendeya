<script setup lang="ts">
import { EXPENSE_CATEGORIES, formatCOP, ROLE_LABELS, type ExpenseCategory, type PaymentMethodOut } from '@vendeya/shared';
import { Calculator, Plus, Receipt, RefreshCcw, WalletCards } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { CATEGORY_OPTIONS, friendlyError, isInt, METHOD_OUT_LABELS, purchasesApi, todayISO, type PettyCashFund, type PettyCashFundDetail } from '../api';
import PaidFromField from '../components/PaidFromField.vue';
import { usePurchasesStore } from '../store';

/** Caja menor por sede: fondos, gastos con recibo, reembolso (legalización) y arqueo. */
const store = usePurchasesStore();
const auth = useAuthStore();
const locations = useLocationsStore();
const funds = ref<PettyCashFund[]>([]);
const loaded = ref(false);
const error = ref<string | null>(null);
const selectedId = ref<string | null>(null);
const detail = shallowRef<PettyCashFundDetail | null>(null);
const live = ref('');

async function load() {
  error.value = null;
  try {
    funds.value = await purchasesApi.funds();
    if (!selectedId.value || !funds.value.some((f) => f.id === selectedId.value)) selectedId.value = funds.value[0]?.id ?? null;
    if (selectedId.value) await loadDetail();
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar la caja menor');
  } finally {
    loaded.value = true;
  }
}
async function loadDetail() {
  if (!selectedId.value) return;
  try {
    detail.value = await purchasesApi.fund(selectedId.value);
  } catch (e) {
    toast.error(friendlyError(e));
  }
}
async function select(id: string) {
  selectedId.value = id;
  await loadDetail();
}
onMounted(() => {
  void locations.ensure();
  void load();
});

const fund = computed(() => funds.value.find((f) => f.id === selectedId.value) ?? null);
const isCustodian = computed(() => !!fund.value && fund.value.custodianUserId === store.userId);
const canOperate = computed(() => !!fund.value?.active && (store.canManage || isCustodian.value));

// ── Crear fondo ──
const createOpen = ref(false);
const people = ref<{ value: string; label: string }[]>([]);
const peopleLimited = ref(false);
const fundForm = reactive({ locationId: '', name: 'Caja menor', custodianUserId: '', amount: null as number | null, method: 'CASH' as PaymentMethodOut, fromAccountId: null as string | null });
const fundErrors = ref<Record<string, string>>({});
const saving = ref(false);
async function openCreate() {
  Object.assign(fundForm, { locationId: locations.list[0]?.id ?? '', name: 'Caja menor', custodianUserId: '', amount: null, method: 'CASH', fromAccountId: null });
  fundErrors.value = {};
  createOpen.value = true;
  try {
    // GET /purchases/team: dueño, administrador y contador ven al equipo (solo nombre y rol).
    const r = await purchasesApi.team();
    people.value = r.map((m) => ({ value: m.id, label: `${m.name}${m.id === auth.user?.id ? ' (tú)' : ''} · ${ROLE_LABELS[m.role] ?? m.role}` }));
    peopleLimited.value = false;
  } catch {
    // Si no se pudo cargar el equipo, al menos puede asignarse a sí mismo.
    people.value = auth.user ? [{ value: auth.user.id, label: `${auth.user.name} (tú)` }] : [];
    peopleLimited.value = true;
  }
}
async function createFund() {
  const e: Record<string, string> = {};
  if (!fundForm.locationId) e.locationId = 'Elige la sede';
  if (!fundForm.name.trim()) e.name = 'Ponle un nombre';
  if (!fundForm.custodianUserId) e.custodian = 'Elige la persona responsable';
  if (!isInt(fundForm.amount) || fundForm.amount <= 0) e.amount = 'Escribe el monto del fondo en pesos enteros';
  fundErrors.value = e;
  if (Object.keys(e).length) return;
  saving.value = true;
  try {
    const f = await purchasesApi.createFund({
      locationId: fundForm.locationId,
      name: fundForm.name.trim(),
      custodianUserId: fundForm.custodianUserId,
      amount: Number(fundForm.amount),
      ...(fundForm.fromAccountId ? { fromAccountId: fundForm.fromAccountId } : { method: fundForm.method }),
    });
    toast.success('Caja menor creada', `${f.name}: ${formatCOP(f.amount)}`);
    createOpen.value = false;
    selectedId.value = f.id;
    await load();
  } catch (err) {
    fundErrors.value = { form: friendlyError(err, 'No se pudo crear el fondo') };
  } finally {
    saving.value = false;
  }
}

// ── Gasto ──
const expOpen = ref(false);
const expForm = reactive({ date: todayISO(), category: 'OTHER' as ExpenseCategory, amount: null as number | null, iva: null as number | null, description: '' });
const expFile = ref<File | null>(null);
const expErrors = ref<Record<string, string>>({});
function openExpense() {
  Object.assign(expForm, { date: todayISO(), category: 'OTHER', amount: null, iva: null, description: '' });
  expFile.value = null;
  expErrors.value = {};
  expOpen.value = true;
}
async function saveExpense() {
  if (!fund.value) return;
  const e: Record<string, string> = {};
  if (!isInt(expForm.amount) || expForm.amount <= 0) e.amount = 'Escribe el valor en pesos enteros';
  else if (expForm.amount > fund.value.balance) e.amount = `La caja solo tiene ${formatCOP(fund.value.balance)}`;
  if (expForm.iva !== null && (!isInt(expForm.iva) || (isInt(expForm.amount) && expForm.iva >= expForm.amount))) e.iva = 'El IVA debe ser menor que el valor';
  expErrors.value = e;
  if (Object.keys(e).length) return;
  saving.value = true;
  try {
    const m = await purchasesApi.fundExpense(fund.value.id, {
      date: expForm.date,
      category: expForm.category,
      amount: Number(expForm.amount),
      ...(isInt(expForm.iva) && expForm.iva > 0 ? { iva: expForm.iva } : {}),
      description: expForm.description.trim() || EXPENSE_CATEGORIES[expForm.category].label,
    });
    if (expFile.value) await purchasesApi.attachMovement(m.id, expFile.value).catch(() => toast.warning('El recibo no se pudo subir'));
    toast.success('Gasto de caja menor registrado');
    expOpen.value = false;
    await load();
  } catch (err) {
    expErrors.value = { form: friendlyError(err, 'No se pudo registrar el gasto') };
  } finally {
    saving.value = false;
  }
}

// ── Reembolso ──
const reimOpen = ref(false);
const reimForm = reactive({ method: 'TRANSFER' as PaymentMethodOut, fromAccountId: null as string | null, date: todayISO() });
const reimError = ref<string | null>(null);
const pendingByCategory = computed(() => {
  const by = new Map<string, number>();
  for (const m of detail.value?.movements ?? []) {
    if (m.type !== 'EXPENSE' || m.reimbursed) continue;
    const label = m.categoryLabel ?? (m.category ? EXPENSE_CATEGORIES[m.category]?.label : null) ?? 'Gasto';
    by.set(label, (by.get(label) ?? 0) + m.amount);
  }
  return [...by.entries()].map(([label, amount]) => ({ label, amount }));
});
function openReimburse() {
  reimError.value = null;
  Object.assign(reimForm, { method: 'TRANSFER', fromAccountId: null, date: todayISO() });
  reimOpen.value = true;
}
async function reimburse() {
  if (!fund.value) return;
  saving.value = true;
  reimError.value = null;
  try {
    const r = await purchasesApi.reimburse(fund.value.id, { date: reimForm.date, ...(reimForm.fromAccountId ? { fromAccountId: reimForm.fromAccountId } : { method: reimForm.method }) });
    toast.success('Caja menor repuesta', `${r.expenses} gasto${r.expenses === 1 ? '' : 's'} legalizado${r.expenses === 1 ? '' : 's'} por ${formatCOP(r.total)}.`);
    live.value = `Reembolso de ${formatCOP(r.total)} registrado`;
    reimOpen.value = false;
    await load();
  } catch (err) {
    reimError.value = friendlyError(err, 'No se pudo reembolsar');
  } finally {
    saving.value = false;
  }
}

// ── Arqueo ──
const countOpen = ref(false);
const counted = ref<number | null>(null);
const countNotes = ref('');
const countError = ref<string | null>(null);
const countResult = ref<{ expected: number; counted: number; difference: number; message: string } | null>(null);
function openCount() {
  counted.value = null;
  countNotes.value = '';
  countError.value = null;
  countResult.value = null;
  countOpen.value = true;
}
async function doCount() {
  if (!fund.value) return;
  if (!isInt(counted.value) || counted.value < 0) {
    countError.value = 'Escribe cuánto dinero contaste, en pesos enteros';
    return;
  }
  saving.value = true;
  countError.value = null;
  try {
    const r = await purchasesApi.count(fund.value.id, { counted: counted.value, ...(countNotes.value.trim() ? { notes: countNotes.value.trim() } : {}) });
    countResult.value = r;
    live.value = r.message;
    await load();
  } catch (err) {
    countError.value = friendlyError(err, 'No se pudo registrar el arqueo');
  } finally {
    saving.value = false;
  }
}

defineExpose({ reimburse, reimForm, select, openReimburse });
</script>

<template>
  <div>
    <PageHeader title="Caja menor" description="El dinero en efectivo para gastos pequeños de cada sede. Registra cada gasto con su recibo; cuando se acabe, repón el fondo.">
      <template v-if="store.canManage" #actions><Button @click="openCreate"><Plus class="h-4 w-4" /> Nuevo fondo</Button></template>
    </PageHeader>
    <p class="sr-only" aria-live="polite">{{ live }}</p>

    <div v-if="!loaded" class="space-y-3"><Skeleton class="h-28" /><Skeleton class="h-48" /></div>
    <Alert v-else-if="error" variant="danger" title="No pudimos cargar la caja menor">{{ error }}</Alert>
    <Card v-else-if="!funds.length">
      <EmptyState :icon="WalletCards" :title="store.canView ? 'Aún no tienes caja menor' : 'No tienes una caja menor a tu cargo'" :description="store.canManage ? 'Crea un fondo por sede con su responsable y el monto inicial.' : 'Cuando un administrador te asigne un fondo, lo verás aquí.'">
        <Button v-if="store.canManage" @click="openCreate"><Plus class="h-4 w-4" /> Crear caja menor</Button>
      </EmptyState>
    </Card>
    <template v-else>
      <ul class="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="f in funds" :key="f.id">
          <button type="button" :aria-pressed="f.id === selectedId" :class="cn('w-full rounded-xl border bg-surface p-4 text-left shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', f.id === selectedId ? 'border-primary ring-1 ring-primary/40' : 'border-border hover:bg-muted/40')" @click="select(f.id)">
            <p class="font-medium">{{ f.name }} <Badge v-if="!f.active" variant="outline" class="ml-1">Inactivo</Badge></p>
            <p class="text-xs text-fg-muted">{{ locations.name(f.locationId) }} · {{ f.custodianName ?? 'Responsable' }}</p>
            <p class="mt-2 text-xl font-semibold tabular-nums">{{ formatCOP(f.balance) }} <span class="text-xs font-normal text-fg-muted">de {{ formatCOP(f.amount) }}</span></p>
            <p v-if="f.pendingExpenses.count" class="text-xs text-warning">{{ f.pendingExpenses.count }} gasto{{ f.pendingExpenses.count === 1 ? '' : 's' }} por reembolsar ({{ formatCOP(f.pendingExpenses.total) }})</p>
            <p v-if="store.accountantMode && f.accountCode" class="text-xs text-fg-muted">Cuenta {{ f.accountCode }}</p>
          </button>
        </li>
      </ul>

      <Card v-if="fund" :title="fund.name" :description="`Responsable: ${fund.custodianName ?? '—'}`">
        <template #actions>
          <Button v-if="canOperate" size="sm" data-testid="pc-expense" @click="openExpense"><Receipt class="h-4 w-4" /> Registrar gasto</Button>
          <Button v-if="store.canManage" size="sm" variant="outline" :disabled="!fund.pendingExpenses.count" data-testid="pc-reimburse" @click="openReimburse"><RefreshCcw class="h-4 w-4" /> Reembolsar</Button>
          <Button v-if="canOperate" size="sm" variant="outline" @click="openCount"><Calculator class="h-4 w-4" /> Arqueo</Button>
        </template>
        <p v-if="!detail?.movements?.length" class="text-sm text-fg-muted">Sin movimientos todavía.</p>
        <ul v-else class="divide-y divide-border text-sm">
          <li v-for="m in detail.movements" :key="m.id" class="flex items-start justify-between gap-3 py-2">
            <span class="min-w-0">
              <span class="font-medium">{{ m.typeLabel ?? m.type }}</span>
              <template v-if="m.categoryLabel || m.category"> · {{ m.categoryLabel ?? EXPENSE_CATEGORIES[m.category!]?.label }}</template>
              <span class="block text-xs text-fg-muted">{{ accountingDay(m.date) }}<template v-if="m.description"> · {{ m.description }}</template><template v-if="m.attachments?.length"> · con recibo</template></span>
            </span>
            <span class="shrink-0 text-right tabular-nums">
              {{ formatCOP(m.amount) }}
              <Badge v-if="m.type === 'EXPENSE'" :variant="m.reimbursed ? 'success' : 'warning'" class="ml-1">{{ m.reimbursed ? 'Reembolsado' : 'Por reembolsar' }}</Badge>
            </span>
          </li>
        </ul>
      </Card>
    </template>

    <!-- Crear fondo -->
    <Dialog v-model:open="createOpen" title="Nueva caja menor" description="Un fondo de efectivo por sede, con una persona responsable.">
      <form id="pc-create" class="space-y-4" novalidate @submit.prevent="createFund">
        <FormField label="Sede" for="pc-loc" :error="fundErrors.locationId" required><Select id="pc-loc" v-model="fundForm.locationId" :options="locations.options" placeholder="Elige la sede" /></FormField>
        <FormField label="Nombre" for="pc-name" :error="fundErrors.name" required><Input id="pc-name" v-model="fundForm.name" maxlength="80" /></FormField>
        <FormField label="Responsable" for="pc-cust" :error="fundErrors.custodian" required :hint="peopleLimited ? 'Solo el propietario o un administrador pueden asignar a otra persona del equipo.' : 'Quien maneja el efectivo y registra los gastos.'">
          <Select id="pc-cust" v-model="fundForm.custodianUserId" :options="people" placeholder="Elige la persona" />
        </FormField>
        <FormField label="Monto del fondo" for="pc-amount" :error="fundErrors.amount" required><Input id="pc-amount" v-model="fundForm.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" /></FormField>
        <PaidFromField v-model:method="fundForm.method" v-model:account-id="fundForm.fromAccountId" label="¿De dónde sale el dinero del fondo?" id-prefix="pc-from" />
        <p v-if="fundErrors.form" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ fundErrors.form }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="createOpen = false">Cancelar</Button>
        <Button type="submit" form="pc-create" :loading="saving">Crear fondo</Button>
      </template>
    </Dialog>

    <!-- Gasto -->
    <Dialog v-model:open="expOpen" variant="sheet" title="Gasto de caja menor" :description="fund ? `Disponible: ${formatCOP(fund.balance)}` : undefined">
      <form id="pc-exp" class="space-y-4" novalidate @submit.prevent="saveExpense">
        <FormField label="Valor (con IVA)" for="pc-exp-amount" :error="expErrors.amount" required><Input id="pc-exp-amount" v-model="expForm.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" class="h-11 text-base" /></FormField>
        <FormField label="Categoría" for="pc-exp-cat" required><Select id="pc-exp-cat" v-model="expForm.category" :options="CATEGORY_OPTIONS" /></FormField>
        <FormField label="Descripción" for="pc-exp-desc" optional><Input id="pc-exp-desc" v-model="expForm.description" maxlength="200" /></FormField>
        <div class="grid grid-cols-2 gap-3">
          <FormField label="Fecha" for="pc-exp-date" required><Input id="pc-exp-date" v-model="expForm.date" type="date" :max="todayISO()" /></FormField>
          <FormField label="IVA" for="pc-exp-iva" :error="expErrors.iva" optional><Input id="pc-exp-iva" v-model="expForm.iva" type="number" min="0" step="1" inputmode="numeric" prefix="$" /></FormField>
        </div>
        <div>
          <label for="pc-exp-file" class="text-[13px] font-medium">Foto del recibo <span class="font-normal text-fg-muted">(opcional)</span></label>
          <input id="pc-exp-file" type="file" accept="image/*,application/pdf" capture="environment" class="mt-1 block w-full text-sm" @change="expFile = ($event.target as HTMLInputElement).files?.[0] ?? null" />
        </div>
        <p v-if="expErrors.form" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ expErrors.form }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="expOpen = false">Cancelar</Button>
        <Button type="submit" form="pc-exp" :loading="saving">Registrar gasto</Button>
      </template>
    </Dialog>

    <!-- Reembolso -->
    <Dialog v-model:open="reimOpen" title="Reembolsar la caja menor" description="Legalizamos los gastos pendientes y reponemos el dinero del fondo.">
      <div v-if="fund" class="space-y-4" data-testid="pc-reimburse-preview">
        <div class="rounded-lg bg-muted/50 p-3 text-sm">
          <p class="font-medium">Se registrará:</p>
          <ul class="mt-1 space-y-1">
            <li v-for="c in pendingByCategory" :key="c.label" class="flex justify-between gap-2"><span>Gasto · {{ c.label }}</span><span class="tabular-nums">{{ formatCOP(c.amount) }}</span></li>
          </ul>
          <p class="mt-2 flex justify-between gap-2 border-t border-border pt-2 font-semibold"><span>Total a reponer</span><span class="tabular-nums" data-testid="pc-reimburse-total">{{ formatCOP(fund.pendingExpenses.total) }}</span></p>
          <p class="mt-2 text-xs text-fg-muted">
            {{ store.term(
              `Los ${fund.pendingExpenses.count} gastos pasan a tu contabilidad y salen ${formatCOP(fund.pendingExpenses.total)} de ${reimForm.fromAccountId ? 'la cuenta elegida' : METHOD_OUT_LABELS[reimForm.method].toLowerCase()} para volver a llenar la caja.`,
              `Db gastos por categoría (51/52) · Cr caja menor ${fund.accountCode ?? '110510'}; reposición: Db caja menor ${fund.accountCode ?? '110510'} · Cr ${reimForm.fromAccountId ? 'cuenta elegida' : 'cuenta del medio de pago'}.`,
            ) }}
          </p>
        </div>
        <FormField label="Fecha" for="pc-reim-date"><Input id="pc-reim-date" v-model="reimForm.date" type="date" :max="todayISO()" /></FormField>
        <PaidFromField v-model:method="reimForm.method" v-model:account-id="reimForm.fromAccountId" label="¿De dónde sale el dinero para reponer?" id-prefix="pc-reim-from" />
        <p v-if="reimError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ reimError }}</p>
      </div>
      <template #footer>
        <Button variant="ghost" @click="reimOpen = false">Cancelar</Button>
        <Button :loading="saving" data-testid="pc-reimburse-confirm" @click="reimburse">Reembolsar {{ fund ? formatCOP(fund.pendingExpenses.total) : '' }}</Button>
      </template>
    </Dialog>

    <!-- Arqueo -->
    <Dialog v-model:open="countOpen" title="Arqueo de caja menor" description="Cuenta el efectivo que hay en la caja y escríbelo. Te decimos si cuadra.">
      <form v-if="!countResult" id="pc-count" class="space-y-4" novalidate @submit.prevent="doCount">
        <FormField label="Dinero contado" for="pc-counted" :error="countError" required><Input id="pc-counted" v-model="counted" type="number" min="0" step="1" inputmode="numeric" prefix="$" class="h-11 text-base" /></FormField>
        <FormField label="Notas" for="pc-count-notes" optional><Input id="pc-count-notes" v-model="countNotes" maxlength="300" /></FormField>
      </form>
      <div v-else role="status" aria-live="polite" class="space-y-2 text-sm" data-testid="pc-count-result">
        <p :class="cn('rounded-lg p-3 font-medium', countResult.difference === 0 ? 'bg-success/5 text-success' : countResult.difference < 0 ? 'bg-danger/5 text-danger' : 'bg-warning/5 text-warning')">{{ countResult.message }}</p>
        <p>Debía haber {{ formatCOP(countResult.expected) }} · contaste {{ formatCOP(countResult.counted) }} · diferencia {{ formatCOP(countResult.difference) }}</p>
        <p class="text-xs text-fg-muted">Un faltante se registra como gasto y un sobrante como ingreso.</p>
      </div>
      <template #footer>
        <Button variant="ghost" @click="countOpen = false">{{ countResult ? 'Cerrar' : 'Cancelar' }}</Button>
        <Button v-if="!countResult" type="submit" form="pc-count" :loading="saving">Registrar arqueo</Button>
      </template>
    </Dialog>
  </div>
</template>
