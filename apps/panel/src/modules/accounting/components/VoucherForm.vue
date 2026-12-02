<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { ArrowLeftRight, CheckCircle2, Plus, Save, Trash2, X } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { accountingApi, balanceCheck, canPostVoucher, emptyLine, lineErrors, todayISO, voucherPayload, type DraftLine, type Voucher } from '../api';
import { MANUAL_VOUCHER_TYPES, voucherTypeLabel, type VoucherType } from '../labels';
import { openingSideHint } from '../opening';
import { useAccountingStore } from '../store';
import AccountPicker from './AccountPicker.vue';
import CostCenterPicker from './CostCenterPicker.vue';
import HelpTip from './HelpTip.vue';
import OpeningBalancesForm from './OpeningBalancesForm.vue';
import ThirdPartyPicker from './ThirdPartyPicker.vue';

/**
 * Movimiento manual: se guarda como borrador y se contabiliza cuando cuadra.
 * "Contabilizar" queda deshabilitado mientras débitos ≠ créditos o falte algún dato.
 */
/** `initialType`: tipo con el que abre un movimiento nuevo (p. ej. OPENING desde «Saldos iniciales»). */
const props = defineProps<{ voucher?: Voucher | null; initialType?: VoucherType | null }>();
const emit = defineEmits<{ saved: [v: Voucher]; posted: [v: Voucher] }>();
const store = useAccountingStore();
void store.ensureAccounts();

const toLine = (l: NonNullable<Voucher['lines']>[number]): DraftLine => ({
  ...emptyLine(),
  accountId: l.accountId,
  thirdPartyId: l.thirdPartyId ?? null,
  costCenterId: l.costCenterId ?? null,
  debit: l.debit || null,
  credit: l.credit || null,
  description: l.description ?? '',
});

const form = reactive({
  type: ((props.voucher?.type as VoucherType) ?? props.initialType ?? 'ADJUSTMENT') as VoucherType,
  date: props.voucher?.date?.slice(0, 10) ?? todayISO(),
  description: props.voucher?.description ?? '',
  lines: props.voucher?.lines?.length ? props.voucher.lines.map(toLine) : [emptyLine(), emptyLine()],
});
const tpLabels: Record<string, string> = Object.fromEntries((props.voucher?.lines ?? []).filter((l) => l.thirdPartyId && l.thirdPartyName).map((l) => [l.thirdPartyId!, l.thirdPartyName!]));
const submitted = ref(false);
/**
 * Errores del encabezado: aparecen tras el primer intento de guardar y se recalculan mientras el usuario escribe
 * (así un «mínimo 3 caracteres» viejo desaparece en cuanto la descripción es válida).
 */
const errors = computed<Record<string, string>>(() => {
  if (!submitted.value) return {};
  const e = headerErrors();
  if (!form.lines.some((l) => l.accountId)) e.lines = 'Agrega al menos una cuenta';
  return e;
});
/** Saldos iniciales: por defecto el formulario sencillo; el avanzado (débitos y créditos) queda a un clic. */
const advanced = ref(!!props.voucher);
const simpleOpening = computed(() => form.type === 'OPENING' && !advanced.value);
const openingTip = ref(true);
const sideHint = (l: DraftLine) => (form.type === 'OPENING' && l.accountId ? openingSideHint(accounts.value.get(l.accountId), l) : null);
const busy = ref<'' | 'save' | 'post'>('');

const typeOptions = computed(() => MANUAL_VOUCHER_TYPES.map((t) => ({ value: t, label: voucherTypeLabel(t, store.accountantMode) })));
const balance = computed(() => balanceCheck(form.lines));
const accounts = computed(() => store.accountById);
const lErrors = computed(() => lineErrors(form.lines, accounts.value));
const canPost = computed(() => canPostVoucher(form.lines, accounts.value) && !headerErrors().date && !headerErrors().description);
/** Los errores por línea se muestran al intentar guardar o en cuanto el movimiento cuadra. */
const showErrors = computed(() => submitted.value || balance.value.balanced);
const reqTp = (l: DraftLine) => !!(l.accountId && accounts.value.get(l.accountId)?.requiresThirdParty);
const reqCc = (l: DraftLine) => !!(l.accountId && accounts.value.get(l.accountId)?.requiresCostCenter);

function headerErrors() {
  const e: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) e.date = 'Elige la fecha';
  else if (form.date > todayISO()) e.date = 'La fecha no puede ser futura';
  const d = form.description.trim();
  if (d.length < 3) e.description = 'Describe el movimiento (mínimo 3 caracteres)';
  else if (d.length > 300) e.description = 'Máximo 300 caracteres';
  return e;
}

function addLine() {
  form.lines.push(emptyLine());
}
function removeLine(i: number) {
  if (form.lines.length > 2) form.lines.splice(i, 1);
}
/** Débito y crédito son excluyentes: al escribir uno se limpia el otro. */
function setAmount(l: DraftLine, side: 'debit' | 'credit', v: string | number | null | undefined) {
  const n = v === '' || v === null || v === undefined ? null : Math.trunc(Number(v));
  l[side] = Number.isFinite(n) ? n : null;
  if (l[side]) l[side === 'debit' ? 'credit' : 'debit'] = null;
}
/** Completa la línea con la diferencia para cuadrar. */
function fillDiff(l: DraftLine) {
  const diff = balance.value.diff + ((l.credit ?? 0) - (l.debit ?? 0));
  if (diff > 0) setAmount(l, 'credit', diff);
  else if (diff < 0) setAmount(l, 'debit', -diff);
}

async function save(andPost: boolean) {
  submitted.value = true;
  const hasLineErrors = Object.keys(lErrors.value).length > 0;
  if (Object.keys(errors.value).length || (andPost && (!canPost.value || hasLineErrors))) return;
  busy.value = andPost ? 'post' : 'save';
  try {
    const lines = form.lines.filter((l) => l.accountId);
    const body = voucherPayload(form.type, form.date, form.description, lines);
    let v = props.voucher?.id ? await accountingApi.updateVoucher(props.voucher.id, body) : await accountingApi.createVoucher(body);
    if (andPost) {
      v = await accountingApi.postVoucher(v.id);
      emit('posted', v);
    } else emit('saved', v);
  } catch (e) {
    notifyError(e, andPost ? 'No se pudo contabilizar' : 'No se pudo guardar el borrador');
  } finally {
    busy.value = '';
  }
}
defineExpose({ form, balance, canPost, errors });
</script>

<template>
  <div v-if="simpleOpening" class="space-y-6">
    <Card>
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <FormField label="Tipo" for="acc-v-type" class="sm:w-56">
          <Select id="acc-v-type" v-model="form.type" :options="typeOptions" />
        </FormField>
        <Button variant="link" size="sm" data-testid="acc-opening-advanced" @click="advanced = true">Usar el formulario avanzado (débitos y créditos)</Button>
      </div>
    </Card>
    <OpeningBalancesForm @saved="emit('saved', $event)" @posted="emit('posted', $event)" />
  </div>
  <form v-else class="space-y-6" novalidate @submit.prevent="save(true)">
    <Alert v-if="form.type === 'OPENING' && openingTip" variant="info" data-testid="acc-opening-tip">
      En saldos iniciales, lo que tienes va en Débito y lo que debes en Crédito; la diferencia es tu patrimonio («Saldos iniciales»).
      <Button v-if="!voucher" variant="link" size="sm" class="ml-1" @click="advanced = false">Volver al formulario sencillo</Button>
      <template #action>
        <Button variant="ghost" size="icon-sm" aria-label="Ocultar consejo" @click="openingTip = false"><X class="h-4 w-4" /></Button>
      </template>
    </Alert>
    <Card>
      <div class="grid gap-4 sm:grid-cols-[14rem_11rem_minmax(0,1fr)]">
        <FormField label="Tipo" for="acc-v-type">
          <Select id="acc-v-type" v-model="form.type" :options="typeOptions" />
        </FormField>
        <FormField label="Fecha" for="acc-v-date" :error="errors.date" required>
          <Input id="acc-v-date" v-model="form.date" type="date" :max="todayISO()" :invalid="!!errors.date" />
        </FormField>
        <FormField label="Descripción" for="acc-v-desc" :error="errors.description" required>
          <Input id="acc-v-desc" v-model="form.description" maxlength="300" placeholder="Ej.: pago de arriendo de noviembre" :invalid="!!errors.description" />
        </FormField>
      </div>
    </Card>

    <Card :padded="false">
      <template #header>
        <div>
          <h3 class="flex items-center gap-1.5 text-[15px] font-semibold text-fg">Líneas <HelpTip topic="doubleEntry" /></h3>
          <p class="mt-0.5 text-sm text-fg-muted">Cada línea lleva un valor en débito o en crédito. Al final, los dos lados deben sumar lo mismo.</p>
        </div>
      </template>
      <ol class="mt-3 divide-y divide-border">
        <li v-for="(l, i) in form.lines" :key="l.key" class="grid gap-3 p-4 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_8.5rem_8.5rem_auto] lg:items-start" :data-testid="`acc-line-${i}`">
          <FormField :label="`Cuenta (línea ${i + 1})`" :for="`acc-l-acc-${l.key}`">
            <AccountPicker :id="`acc-l-acc-${l.key}`" v-model="l.accountId" :invalid="showErrors && lErrors[i] === 'Elige la cuenta'" />
            <Input v-model="l.description" class="mt-2" :aria-label="`Detalle de la línea ${i + 1}`" placeholder="Detalle (opcional)" maxlength="200" />
          </FormField>
          <FormField :label="reqTp(l) ? 'Tercero (obligatorio)' : 'Tercero'" :for="`acc-l-tp-${l.key}`">
            <ThirdPartyPicker :id="`acc-l-tp-${l.key}`" v-model="l.thirdPartyId" :selected-label="l.thirdPartyId ? tpLabels[l.thirdPartyId] : null" :invalid="showErrors && reqTp(l) && !l.thirdPartyId" />
          </FormField>
          <FormField :label="reqCc(l) ? 'Centro de costo (obligatorio)' : 'Centro de costo'" :for="`acc-l-cc-${l.key}`">
            <CostCenterPicker :id="`acc-l-cc-${l.key}`" v-model="l.costCenterId" :invalid="showErrors && reqCc(l) && !l.costCenterId" />
          </FormField>
          <FormField label="Débito" :for="`acc-l-d-${l.key}`">
            <Input :id="`acc-l-d-${l.key}`" :model-value="l.debit" type="number" min="0" step="1" inputmode="numeric" prefix="$" class="tabular-nums" @update:model-value="setAmount(l, 'debit', $event)" />
          </FormField>
          <FormField label="Crédito" :for="`acc-l-c-${l.key}`">
            <Input :id="`acc-l-c-${l.key}`" :model-value="l.credit" type="number" min="0" step="1" inputmode="numeric" prefix="$" class="tabular-nums" @update:model-value="setAmount(l, 'credit', $event)" />
          </FormField>
          <div class="flex items-center gap-1 lg:mt-6">
            <Button v-if="!balance.balanced && !l.debit && !l.credit && balance.diff !== 0" variant="link" size="sm" @click="fillDiff(l)">Cuadrar aquí</Button>
            <Button variant="ghost" size="icon-sm" :disabled="form.lines.length <= 2" :aria-label="`Quitar línea ${i + 1}`" @click="removeLine(i)"><Trash2 class="h-4 w-4" /></Button>
          </div>
          <p v-if="sideHint(l)" class="flex flex-wrap items-center gap-x-2 text-xs text-warning lg:col-span-6" :data-testid="`acc-side-hint-${i}`">
            <ArrowLeftRight class="h-3.5 w-3.5" aria-hidden="true" />{{ sideHint(l)!.message }}
            <Button variant="link" size="sm" :data-testid="`acc-side-fix-${i}`" @click="setAmount(l, sideHint(l)!.side, sideHint(l)!.amount)">Sí, pásalo a {{ sideHint(l)!.side === 'debit' ? 'Débito' : 'Crédito' }}</Button>
          </p>
          <p v-if="showErrors && lErrors[i]" class="text-xs text-danger lg:col-span-6" role="alert">{{ lErrors[i] }}</p>
        </li>
      </ol>
      <div class="border-t border-border p-4">
        <Button variant="outline" size="sm" @click="addLine"><Plus class="h-4 w-4" /> Agregar línea</Button>
        <p v-if="errors.lines" class="mt-2 text-xs text-danger" role="alert">{{ errors.lines }}</p>
      </div>
    </Card>

    <div class="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 rounded-xl border border-border bg-surface p-4 shadow-pop lg:bottom-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div class="grid flex-1 grid-cols-2 gap-3 text-sm sm:flex sm:gap-6">
          <p>Débitos <span class="block font-semibold tabular-nums">{{ formatCOP(balance.debit) }}</span></p>
          <p>Créditos <span class="block font-semibold tabular-nums">{{ formatCOP(balance.credit) }}</span></p>
          <p
            :class="cn('col-span-2 flex items-center gap-1.5 self-center font-medium', balance.balanced ? 'text-success' : 'text-warning')"
            role="status"
            aria-live="polite"
            data-testid="acc-balance"
          >
            <CheckCircle2 v-if="balance.balanced" class="h-4 w-4" aria-hidden="true" />{{ balance.message }}
          </p>
        </div>
        <div class="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" :loading="busy === 'save'" data-testid="acc-save-draft" @click="save(false)"><Save class="h-4 w-4" /> Guardar borrador</Button>
          <Button type="submit" :loading="busy === 'post'" :disabled="!canPost" data-testid="acc-post"><CheckCircle2 class="h-4 w-4" /> Contabilizar</Button>
        </div>
      </div>
      <Alert v-if="showErrors && !canPost && balance.balanced && Object.keys(lErrors).length" variant="warning" class="mt-3">Revisa las líneas marcadas antes de contabilizar.</Alert>
    </div>
  </form>
</template>
