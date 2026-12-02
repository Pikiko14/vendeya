<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { CheckCircle2, Package, Plus, Save, Trash2, UserPlus } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { notifyError } from '@/lib/notify';
import { accountingApi, accountingDay, auxiliaryErrors, nextSuffix, todayISO, voucherNumber, voucherPayload, type ThirdParty, type Voucher } from '../api';
import {
  buildOpening,
  debtRow,
  moneyAccounts,
  moneyRow,
  OPENING_DEBT_KINDS,
  OPENING_MONEY_PARENTS,
  openingSummary,
  receivableRow,
  type OpeningDebtKind,
  type OpeningState,
} from '../opening';
import { useAccountingStore } from '../store';
import AccountPicker from './AccountPicker.vue';
import ThirdPartyDialog from './ThirdPartyDialog.vue';
import ThirdPartyPicker from './ThirdPartyPicker.vue';

/**
 * «¿Cuánto tenías al empezar?»: saldos iniciales sin débitos ni créditos.
 * El usuario escribe valores positivos; las líneas y la contrapartida en «Saldos iniciales» (37050502) se arman solas.
 */
const props = defineProps<{ defaultDate?: string | null }>();
const emit = defineEmits<{ saved: [v: Voucher]; posted: [v: Voucher] }>();
const store = useAccountingStore();
void store.ensureAccounts();

const startDate = () => {
  const d = (props.defaultDate || store.settings?.startDate || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayISO() ? d : todayISO();
};
const head = reactive({ date: startDate(), description: 'Saldos iniciales' });
const state = reactive<OpeningState>({ money: [], receivables: [receivableRow()], debts: [debtRow()] });
const tpLabels = reactive<Record<string, string>>({});
const submitted = ref(false);
const busy = ref<'' | 'save' | 'post'>('');
const done = shallowRef<Voucher | null>(null);

// Una fila por cada caja, banco o billetera que ya existe (se llena cuando cargan las cuentas).
let prefilled = false;
watch(
  () => store.accounts,
  (list) => {
    if (prefilled || !list.length) return;
    prefilled = true;
    const rows = moneyAccounts(list).map((a) => moneyRow(a.id));
    state.money = rows.length ? rows : [moneyRow()];
  },
  { immediate: true },
);

// ── Saldos iniciales ya registrados ──
const existing = shallowRef<Voucher | null>(null);
const addAnother = ref(false);
onMounted(async () => {
  try {
    const r = await accountingApi.vouchers({ type: 'OPENING', pageSize: 20 });
    // El «Inventario inicial» también es un comprobante de apertura, pero no son saldos de dinero ni deudas.
    existing.value = r.items.find((v) => v.type === 'OPENING' && !v.reversedById && v.source?.type !== 'STOCK_ADJUSTMENT') ?? null;
  } catch {
    existing.value = null;
  }
});

const result = computed(() => buildOpening(state, store.accounts));
const summary = computed(() => openingSummary(result.value.totals));
const headErrors = computed(() => {
  const e: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(head.date)) e.date = 'Elige la fecha';
  else if (head.date > todayISO()) e.date = 'La fecha no puede ser futura';
  const d = head.description.trim();
  if (d.length < 3) e.description = 'Describe el movimiento (mínimo 3 caracteres)';
  else if (d.length > 300) e.description = 'Máximo 300 caracteres';
  return e;
});
/** Los errores se muestran tras el primer intento de guardar y se recalculan mientras el usuario corrige. */
const shown = computed<Record<string, string>>(() => (submitted.value ? { ...headErrors.value, ...result.value.errors } : {}));
const valid = computed(() => !Object.keys(headErrors.value).length && !Object.keys(result.value.errors).length && result.value.lines.length > 0);
const accountLine = (id: string | null) => (id ? store.accountById.get(id) : undefined);
const debtOptions = (Object.keys(OPENING_DEBT_KINDS) as OpeningDebtKind[]).map((k) => ({ value: k, label: OPENING_DEBT_KINDS[k].label }));

function setAmount(r: { amount: number | null }, v: string | number | null | undefined) {
  if (v === '' || v === null || v === undefined) r.amount = null;
  else {
    const n = Number(v);
    r.amount = Number.isFinite(n) ? n : null;
  }
}
const removeFrom = <T extends { key: string }>(list: T[], k: string) => list.splice(list.findIndex((r) => r.key === k), 1);

// ── Cuenta de dinero nueva ──
const parents = computed(() => OPENING_MONEY_PARENTS.filter((p) => store.accounts.some((a) => a.code === p.code && a.active)).map((p) => ({ value: p.code as string, label: p.label })));
const creating = ref(false);
const newAcc = reactive({ name: '', parentCode: '' });
const newAccError = ref<string | null>(null);
const newAccBusy = ref(false);
function openNewAccount() {
  creating.value = true;
  newAcc.name = '';
  newAcc.parentCode = parents.value[0]?.value ?? '';
  newAccError.value = null;
}
async function createAccount() {
  const parent = store.accounts.find((a) => a.code === newAcc.parentCode);
  newAccError.value = !parent ? 'Elige el tipo de cuenta' : (auxiliaryErrors({ suffix: '', name: newAcc.name }, newAcc.parentCode, store.accounts).name ?? null);
  if (newAccError.value || !parent) return;
  const suffix = nextSuffix(parent.code, store.accounts);
  if (!suffix) return void (newAccError.value = 'Ya no hay códigos libres en esa cuenta. Créala desde «Plan de cuentas».');
  newAccBusy.value = true;
  try {
    const a = await accountingApi.createAccount({
      parentCode: parent.code,
      code: `${parent.code}${suffix}`,
      name: newAcc.name.trim(),
      requiresThirdParty: parent.requiresThirdParty,
      requiresCostCenter: parent.requiresCostCenter,
    });
    store.upsertAccount(a);
    const empty = state.money.find((r) => !r.accountId);
    if (empty) empty.accountId = a.id;
    else state.money.push(moneyRow(a.id));
    creating.value = false;
  } catch (e) {
    notifyError(e, 'No se pudo crear la cuenta');
  } finally {
    newAccBusy.value = false;
  }
}

// ── Tercero nuevo ──
const tpDialog = ref(false);
const tpTarget = ref<{ thirdPartyId: string | null } | null>(null);
const tpRoles = ref<string[]>(['CUSTOMER']);
function newThirdParty(row: { thirdPartyId: string | null }, roles: string[]) {
  tpTarget.value = row;
  tpRoles.value = roles;
  tpDialog.value = true;
}
function onThirdPartySaved(t: ThirdParty) {
  tpLabels[t.id] = t.name;
  if (tpTarget.value) tpTarget.value.thirdPartyId = t.id;
}

async function save(andPost: boolean) {
  submitted.value = true;
  if (!valid.value) return;
  busy.value = andPost ? 'post' : 'save';
  try {
    let v = await accountingApi.createVoucher(voucherPayload('OPENING', head.date, head.description, result.value.lines));
    if (andPost) {
      v = await accountingApi.postVoucher(v.id);
      done.value = v;
      emit('posted', v);
    } else {
      done.value = v;
      emit('saved', v);
    }
  } catch (e) {
    notifyError(e, andPost ? 'No se pudieron contabilizar los saldos iniciales' : 'No se pudo guardar el borrador');
  } finally {
    busy.value = '';
  }
}
defineExpose({ state, head, result, summary });
</script>

<template>
  <div class="space-y-6" data-testid="acc-opening">
    <Alert v-if="done" variant="success" :title="done.status === 'POSTED' ? 'Saldos iniciales contabilizados' : 'Saldos iniciales guardados como borrador'" data-testid="acc-opening-done">
      {{ summary }}
      <template #action>
        <Button variant="outline" size="sm" :to="{ name: 'accounting-voucher', params: { id: done.id } }">Ver el movimiento</Button>
      </template>
    </Alert>

    <Alert v-else-if="existing && !addAnother" variant="warning" title="Ya registraste saldos iniciales" data-testid="acc-opening-existing">
      El {{ accountingDay(existing.date) }} ({{ voucherNumber(existing) }}). Si te faltó algo, puedes agregar otro movimiento solo con lo que falta.
      <div class="mt-2 flex flex-wrap gap-2">
        <Button size="sm" @click="addAnother = true">Sí, agregar otro</Button>
        <Button variant="outline" size="sm" :to="{ name: 'accounting-voucher', params: { id: existing.id } }">Ver los que registré</Button>
      </div>
    </Alert>

    <form v-else class="space-y-6" novalidate @submit.prevent="save(true)">
      <Card>
        <h3 class="text-base font-semibold text-fg">¿Cuánto tenías al empezar?</h3>
        <p class="mt-1 text-sm text-fg-muted">Escribe lo que tenías y lo que debías el día que empiezas a llevar la contabilidad. Solo valores positivos: nosotros los ubicamos en débito o crédito.</p>
        <div class="mt-4 grid gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <FormField label="Fecha" for="acc-op-date" :error="shown.date" required>
            <Input id="acc-op-date" v-model="head.date" type="date" :max="todayISO()" :invalid="!!shown.date" />
          </FormField>
          <FormField label="Descripción" for="acc-op-desc" :error="shown.description" required>
            <Input id="acc-op-desc" v-model="head.description" maxlength="300" :invalid="!!shown.description" />
          </FormField>
        </div>
      </Card>

      <Card title="Dinero en caja, bancos y billeteras" description="Cuánto había en cada lugar ese día. Deja en blanco los que estaban en cero.">
        <ul class="space-y-3" data-testid="acc-op-money">
          <li v-for="(r, i) in state.money" :key="r.key" class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-start">
            <div class="space-y-2">
              <AccountPicker :id="`acc-op-m-acc-${r.key}`" v-model="r.accountId" prefix="11" :aria-label="`Dónde está el dinero (fila ${i + 1})`" placeholder="Caja, banco o billetera" :invalid="!!shown[r.key] && !r.accountId" />
              <ThirdPartyPicker v-if="accountLine(r.accountId)?.requiresThirdParty" :id="`acc-op-m-tp-${r.key}`" v-model="r.thirdPartyId" :selected-label="r.thirdPartyId ? tpLabels[r.thirdPartyId] : null" aria-label="Tercero de la cuenta" />
            </div>
            <Input :id="`acc-op-m-amt-${r.key}`" :model-value="r.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" class="tabular-nums" :aria-label="`Valor (fila ${i + 1})`" :invalid="!!shown[r.key]" @update:model-value="setAmount(r, $event)" />
            <Button variant="ghost" size="icon-sm" :aria-label="`Quitar fila ${i + 1}`" @click="removeFrom(state.money, r.key)"><Trash2 class="h-4 w-4" /></Button>
            <p v-if="shown[r.key]" class="text-xs text-danger sm:col-span-3" role="alert">{{ shown[r.key] }}</p>
          </li>
        </ul>
        <div class="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" @click="state.money.push(moneyRow())"><Plus class="h-4 w-4" /> Agregar otra</Button>
          <Button v-if="store.canManage && parents.length" variant="ghost" size="sm" data-testid="acc-op-new-account" @click="openNewAccount"><Plus class="h-4 w-4" /> Crear una cuenta nueva</Button>
        </div>
        <div v-if="creating" class="mt-3 grid gap-2 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end" data-testid="acc-op-new-account-form">
          <FormField label="Nombre" for="acc-op-new-name" :error="newAccError">
            <Input id="acc-op-new-name" v-model="newAcc.name" maxlength="120" placeholder="Ej.: Nequi del negocio" :invalid="!!newAccError" @keydown.enter.prevent="createAccount" />
          </FormField>
          <FormField label="Tipo" for="acc-op-new-parent">
            <Select id="acc-op-new-parent" v-model="newAcc.parentCode" :options="parents" />
          </FormField>
          <div class="flex gap-2" :class="newAccError ? 'sm:mb-5' : ''">
            <Button size="sm" :loading="newAccBusy" data-testid="acc-op-new-account-save" @click="createAccount">Crear</Button>
            <Button variant="ghost" size="sm" @click="creating = false">Cancelar</Button>
          </div>
        </div>
      </Card>

      <Card title="Lo que te deben tus clientes" description="Ventas a crédito que aún no te habían pagado. Una fila por cliente.">
        <ul class="space-y-3" data-testid="acc-op-receivables">
          <li v-for="(r, i) in state.receivables" :key="r.key" class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_11rem_auto] sm:items-start">
            <ThirdPartyPicker :id="`acc-op-r-tp-${r.key}`" v-model="r.thirdPartyId" :selected-label="r.thirdPartyId ? tpLabels[r.thirdPartyId] : null" :aria-label="`Cliente (fila ${i + 1})`" :invalid="!!shown[r.key] && !r.thirdPartyId" />
            <Button variant="ghost" size="sm" @click="newThirdParty(r, ['CUSTOMER'])"><UserPlus class="h-4 w-4" /> Crear</Button>
            <Input :id="`acc-op-r-amt-${r.key}`" :model-value="r.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" class="tabular-nums" :aria-label="`Cuánto te debe (fila ${i + 1})`" :invalid="!!shown[r.key]" @update:model-value="setAmount(r, $event)" />
            <Button variant="ghost" size="icon-sm" :aria-label="`Quitar cliente ${i + 1}`" @click="removeFrom(state.receivables, r.key)"><Trash2 class="h-4 w-4" /></Button>
            <p v-if="shown[r.key]" class="text-xs text-danger sm:col-span-4" role="alert">{{ shown[r.key] }}</p>
          </li>
        </ul>
        <Button variant="outline" size="sm" class="mt-3" @click="state.receivables.push(receivableRow())"><Plus class="h-4 w-4" /> Agregar cliente</Button>
      </Card>

      <Card title="Lo que debes a proveedores y otras deudas" description="Facturas de proveedores sin pagar, préstamos del banco u otras deudas del negocio.">
        <ul class="space-y-3" data-testid="acc-op-debts">
          <li v-for="(r, i) in state.debts" :key="r.key" class="grid gap-2 sm:grid-cols-[11rem_minmax(0,1fr)_auto_11rem_auto] sm:items-start">
            <Select :id="`acc-op-d-kind-${r.key}`" v-model="r.kind" :options="debtOptions" :aria-label="`Tipo de deuda (fila ${i + 1})`" />
            <ThirdPartyPicker :id="`acc-op-d-tp-${r.key}`" v-model="r.thirdPartyId" :selected-label="r.thirdPartyId ? tpLabels[r.thirdPartyId] : null" :aria-label="`${OPENING_DEBT_KINDS[r.kind].who} (fila ${i + 1})`" :invalid="!!shown[r.key] && !r.thirdPartyId" />
            <Button variant="ghost" size="sm" @click="newThirdParty(r, r.kind === 'SUPPLIER' ? ['SUPPLIER'] : ['OTHER'])"><UserPlus class="h-4 w-4" /> Crear</Button>
            <Input :id="`acc-op-d-amt-${r.key}`" :model-value="r.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" class="tabular-nums" :aria-label="`Cuánto debes (fila ${i + 1})`" :invalid="!!shown[r.key]" @update:model-value="setAmount(r, $event)" />
            <Button variant="ghost" size="icon-sm" :aria-label="`Quitar deuda ${i + 1}`" @click="removeFrom(state.debts, r.key)"><Trash2 class="h-4 w-4" /></Button>
            <p v-if="shown[r.key]" class="text-xs text-danger sm:col-span-5" role="alert">{{ shown[r.key] }}</p>
          </li>
        </ul>
        <Button variant="outline" size="sm" class="mt-3" @click="state.debts.push(debtRow())"><Plus class="h-4 w-4" /> Agregar deuda</Button>
      </Card>

      <Card title="Inventario inicial">
        <p class="text-sm text-fg-muted">La mercancía que ya tenías se registra desde Inventario, producto por producto, con su costo. Así quedan bien tus existencias y tu contabilidad al mismo tiempo.</p>
        <Button variant="outline" size="sm" class="mt-3" :to="{ name: 'inventory-adjustments', query: { tipo: 'inicial' } }"><Package class="h-4 w-4" /> Registrar inventario inicial</Button>
      </Card>

      <Card title="Así quedan tus saldos iniciales">
        <p v-if="summary" class="text-sm text-fg" data-testid="acc-op-summary">{{ summary }}</p>
        <p v-else class="text-sm text-fg-muted">Cuando escribas los valores, aquí verás el resumen.</p>
        <p v-if="result.merged" class="mt-2 text-xs text-fg-muted">Juntamos {{ result.merged }} fila(s) repetida(s) (misma cuenta y tercero) en una sola.</p>
        <table v-if="store.accountantMode && result.lines.length" class="mt-4 w-full text-sm" data-testid="acc-op-lines">
          <thead>
            <tr class="border-b border-border text-left text-xs text-fg-muted">
              <th class="py-1.5 font-medium">Cuenta</th>
              <th class="py-1.5 text-right font-medium">Débito</th>
              <th class="py-1.5 text-right font-medium">Crédito</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in result.lines" :key="l.key" class="border-b border-border/60">
              <td class="py-1.5">{{ accountLine(l.accountId) ? `${accountLine(l.accountId)!.code} · ${accountLine(l.accountId)!.name}` : '' }}<span v-if="l.thirdPartyId && tpLabels[l.thirdPartyId]" class="text-fg-muted"> · {{ tpLabels[l.thirdPartyId] }}</span></td>
              <td class="py-1.5 text-right tabular-nums">{{ l.debit ? formatCOP(l.debit) : '' }}</td>
              <td class="py-1.5 text-right tabular-nums">{{ l.credit ? formatCOP(l.credit) : '' }}</td>
            </tr>
          </tbody>
        </table>
        <Alert v-if="result.errors.equity" variant="warning" class="mt-3" data-testid="acc-op-equity-error">{{ result.errors.equity }}</Alert>
        <p v-if="shown.general" class="mt-3 text-xs text-danger" role="alert">{{ shown.general }}</p>
      </Card>

      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" :loading="busy === 'save'" data-testid="acc-op-save-draft" @click="save(false)"><Save class="h-4 w-4" /> Guardar como borrador</Button>
        <Button type="submit" :loading="busy === 'post'" data-testid="acc-op-post"><CheckCircle2 class="h-4 w-4" /> Guardar y contabilizar</Button>
      </div>
    </form>

    <ThirdPartyDialog v-model:open="tpDialog" :default-roles="tpRoles" @saved="onThirdPartySaved" />
  </div>
</template>
