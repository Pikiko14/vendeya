<script setup lang="ts">
import { formatCOP, type TaxObligation } from '@vendeya/shared';
import { ExternalLink, FileText, Paperclip, RefreshCw } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { accountingDay } from '@/modules/accounting/api';
import { toast } from '@/stores/toast';
import { attachmentError, DIAN_PORTAL_URL, dueText, friendlyError, settlesOnFile, taxesApi, todayISO, type Declaration } from '../api';
import { useAccountingStore } from '@/modules/accounting/store';
import { useTaxesStore } from '../store';
import FileDeclarationDialog from './FileDeclarationDialog.vue';
import PayDeclarationDialog from './PayDeclarationDialog.vue';
import StatusBadge from './StatusBadge.vue';
import TaxLink from './TaxLink.vue';

/**
 * Registro de la declaración del periodo: estado (pendiente → presentada → pagada), datos de la presentación y
 * el pago, movimientos contables creados solos (enlazados) y archivos adjuntos. Las acciones son para quien escribe.
 */
const props = withDefaults(
  defineProps<{
    obligation: TaxObligation;
    period: string;
    periodEnd?: string | null;
    ended: boolean;
    dueDate?: string | null;
    daysLeft?: number | null;
    /** Borrador: valor a pagar y saldo a favor (en miles, como se declara). */
    draftAmountDue: number;
    draftSaldoAFavor?: number;
    reteIvaPeriods?: string[];
    /** false = periodo sin operaciones: no hay que presentarla. */
    required?: boolean;
    /** ICA y ReteICA: municipio (código DANE) de la declaración. */
    jurisdiction?: string | null;
    jurisdictionName?: string | null;
  }>(),
  { required: true, periodEnd: null, dueDate: null, daysLeft: null, draftSaldoAFavor: 0, reteIvaPeriods: undefined, jurisdiction: null, jurisdictionName: null },
);
const emit = defineEmits<{ changed: [d: Declaration] }>();
const store = useTaxesStore();
/**
 * Periodos que terminaron antes de la fecha de inicio de la contabilidad en VendeYa: no se calculan aquí,
 * así que no se muestran como vencidos (salvo que ya se haya registrado algo).
 */
const accounting = useAccountingStore();
void Promise.resolve(accounting.ensure()).catch(() => undefined);
const beforeStart = computed(() => {
  const start = accounting.settings?.startDate;
  return !!start && !!props.periodEnd && props.periodEnd < start;
});

const decl = shallowRef<Declaration | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const fileOpen = ref(false);
const payOpen = ref(false);
const reposting = ref(false);
const uploading = ref(false);
const input = ref<HTMLInputElement | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    decl.value = await taxesApi.declaration(props.obligation, props.period, props.jurisdiction);
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos consultar la declaración');
  } finally {
    loading.value = false;
  }
}
watch(() => [props.obligation, props.period, props.jurisdiction] as const, load, { immediate: true });
/** ICA y ReteICA se presentan ante el municipio, no ante la DIAN. */
const municipal = computed(() => props.obligation === 'ICA' || props.obligation === 'RETEICA');
const settlementLabel = computed(() =>
  props.obligation === 'ICA'
    ? store.term('Gasto del ICA', 'Causación del ICA (5115 / 2412)')
    : props.obligation === 'SIMPLE_ANUAL'
      ? store.term('Cierre del SIMPLE del año', 'Cierre del SIMPLE (5405 / 1355 / 2404)')
      : store.term('Cierre del IVA', 'Nota de cierre (24080101 / 24080501)'),
);

const status = computed(() => decl.value?.status ?? 'PENDING');
const amountDue = computed(() => decl.value?.amountDue ?? props.draftAmountDue);
const canFile = computed(() => store.canManage && status.value === 'PENDING');
const canPay = computed(() => store.canManage && status.value === 'FILED' && (decl.value?.amountDue ?? 0) > 0);
/** El asiento no salió (mes cerrado, cuenta inactiva…): se puede reintentar. */
const missingVoucher = computed(() => {
  const d = decl.value;
  if (!d || d.status === 'PENDING') return false;
  if (settlesOnFile(d.obligation) && !d.settlementVoucher) return true;
  return d.status === 'PAID' && (d.paidAmount ?? 0) > 0 && !d.paymentVoucher;
});

function onDone(d: Declaration) {
  decl.value = { ...(decl.value ?? {}), ...d };
  emit('changed', d);
}

async function repost() {
  reposting.value = true;
  try {
    const d = await taxesApi.repost(props.obligation, props.period, props.jurisdiction);
    onDone(d);
    if (d.posting?.status === 'PENDING') toast.error('Aún no se pudo contabilizar', d.posting.reason ?? undefined);
    else toast.success('Contabilización al día');
  } catch (e) {
    toast.error('No se pudo reintentar', friendlyError(e));
  } finally {
    reposting.value = false;
  }
}

async function openAttachment(id: string) {
  try {
    const r = await taxesApi.attachment(props.obligation, props.period, id, props.jurisdiction);
    window.open(r.url, '_blank', 'noopener');
  } catch (e) {
    toast.error('No pudimos abrir el archivo', friendlyError(e));
  }
}

async function onPick(e: Event) {
  const el = e.target as HTMLInputElement;
  const f = el.files?.[0];
  el.value = '';
  if (!f) return;
  const err = attachmentError(f);
  if (err) return void toast.error('Archivo no válido', err);
  uploading.value = true;
  try {
    onDone(await taxesApi.attach(props.obligation, props.period, f, 'OTHER', props.jurisdiction));
    toast.success('Archivo adjuntado');
  } catch (e2) {
    toast.error('No se pudo adjuntar', friendlyError(e2));
  } finally {
    uploading.value = false;
  }
}

const KIND_LABEL = { FORM: 'Formulario', RECEIPT: 'Recibo de pago', OTHER: 'Otro' } as const;
</script>

<template>
  <Card data-testid="declaration-panel">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-semibold">Tu declaración</h2>
        <StatusBadge :status="status" />
      </div>
    </template>
    <div v-if="loading" class="space-y-2"><Skeleton class="h-5 w-2/3" /><Skeleton class="h-5 w-1/2" /></div>
    <p v-else-if="error" class="text-sm text-danger" role="alert">{{ error }} <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <div v-else class="space-y-4 text-sm">
      <p v-if="beforeStart && status === 'PENDING'" class="rounded-lg bg-muted/40 p-3" data-testid="decl-before-start">
        Este periodo es anterior a cuando empezaste a llevar la contabilidad en VendeYa, así que no lo calculamos aquí. Si lo debías declarar, revísalo con tu contador.
      </p>
      <p v-else-if="required === false && status === 'PENDING'" class="rounded-lg bg-success/5 p-3" data-testid="decl-not-required">No tuviste operaciones en este periodo: no tienes que presentar esta declaración.</p>

      <template v-if="status === 'PENDING' && required !== false && !beforeStart">
        <p>
          <template v-if="dueDate">{{ dueText(daysLeft, dueDate) }} ({{ accountingDay(dueDate) }}).</template>
          <template v-else-if="municipal">La fecha de vencimiento de {{ jurisdictionName ?? 'esta ciudad' }} aún no está cargada. Revísala en la Secretaría de Hacienda del municipio.</template>
          <template v-else>La fecha de vencimiento aún no está cargada. Revísala en el calendario de la DIAN.</template>
        </p>
        <ol class="list-decimal space-y-1 pl-5 text-fg-muted">
          <li>Revisa el borrador con tu contador.</li>
          <li v-if="municipal">Preséntala en el portal o la ventanilla de la Secretaría de Hacienda de {{ jurisdictionName ?? 'tu municipio' }}.</li>
          <li v-else>
            Preséntala en el
            <a :href="DIAN_PORTAL_URL" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">portal de la DIAN <ExternalLink class="h-3 w-3" aria-hidden="true" /><span class="sr-only">(se abre en otra pestaña)</span></a>.
          </li>
          <li>Vuelve aquí y registra el número del formulario.</li>
        </ol>
        <p v-if="!ended" class="text-xs text-warning">El periodo aún no termina: podrás registrar la presentación cuando termine.</p>
      </template>

      <dl v-if="decl && status !== 'PENDING'" class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <div><dt class="text-xs text-fg-muted">Formulario</dt><dd class="font-medium tabular-nums" data-testid="decl-form-number">{{ decl.formNumber }}</dd></div>
        <div><dt class="text-xs text-fg-muted">Presentada el</dt><dd>{{ accountingDay(decl.filedAt) }}</dd></div>
        <div><dt class="text-xs text-fg-muted">{{ (decl.saldoAFavor ?? 0) > 0 && !(decl.amountDue ?? 0) ? 'Saldo a favor' : 'Valor a pagar' }}</dt><dd class="tabular-nums">{{ formatCOP((decl.saldoAFavor ?? 0) > 0 && !(decl.amountDue ?? 0) ? decl.saldoAFavor ?? 0 : decl.amountDue ?? 0) }}</dd></div>
        <template v-if="status === 'PAID'">
          <div><dt class="text-xs text-fg-muted">Pagada el</dt><dd>{{ accountingDay(decl.paidAt) }}</dd></div>
          <div><dt class="text-xs text-fg-muted">Total pagado</dt><dd class="tabular-nums">{{ formatCOP(decl.paidAmount ?? 0) }}<span v-if="decl.interest" class="text-xs text-fg-muted"> (intereses {{ formatCOP(decl.interest) }})</span></dd></div>
        </template>
      </dl>

      <div v-if="decl?.settlementVoucher || decl?.paymentVoucher" class="rounded-lg bg-muted/40 p-3" data-testid="decl-vouchers">
        <p class="text-xs font-medium text-fg-muted">Movimientos contables creados automáticamente</p>
        <ul class="mt-1 space-y-0.5">
          <li v-if="decl.settlementVoucher">{{ settlementLabel }}: <TaxLink :to="decl.settlementVoucher.link ?? `/contabilidad/comprobantes/${decl.settlementVoucher.id}`">{{ decl.settlementVoucher.number }}</TaxLink></li>
          <li v-if="decl.paymentVoucher">{{ store.term('Pago', 'Egreso') }}: <TaxLink :to="decl.paymentVoucher.link ?? `/contabilidad/comprobantes/${decl.paymentVoucher.id}`">{{ decl.paymentVoucher.number }}</TaxLink></li>
        </ul>
      </div>
      <div v-if="missingVoucher" class="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 p-3">
        <span class="flex-1">El movimiento contable quedó pendiente (por ejemplo, el mes está cerrado).</span>
        <Button v-if="store.canManage" size="sm" variant="outline" :loading="reposting" @click="repost"><RefreshCw class="h-3.5 w-3.5" aria-hidden="true" /> Reintentar</Button>
      </div>

      <div v-if="decl?.attachments?.length">
        <p class="text-xs font-medium text-fg-muted">Archivos</p>
        <ul class="mt-1 space-y-1">
          <li v-for="a in decl.attachments" :key="a.id">
            <button type="button" class="inline-flex items-center gap-1 text-primary hover:underline" @click="openAttachment(a.id)">
              <FileText class="h-3.5 w-3.5" aria-hidden="true" /> {{ a.name }}
            </button>
            <span class="text-xs text-fg-muted"> · {{ KIND_LABEL[a.kind] ?? a.kind }}</span>
          </li>
        </ul>
      </div>

      <div v-if="store.canManage" class="flex flex-wrap gap-2" data-testid="decl-actions">
        <Button v-if="canFile && required !== false" :disabled="!ended" data-testid="decl-file" @click="fileOpen = true">Registrar presentación</Button>
        <Button v-if="canPay" data-testid="decl-pay" @click="payOpen = true">Registrar pago</Button>
        <template v-if="status !== 'PENDING'">
          <Button variant="outline" size="sm" :loading="uploading" @click="input?.click()"><Paperclip class="h-3.5 w-3.5" aria-hidden="true" /> Adjuntar archivo</Button>
          <input ref="input" type="file" class="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Adjuntar archivo a la declaración" @change="onPick" />
        </template>
      </div>
    </div>

    <FileDeclarationDialog
      v-model:open="fileOpen"
      :obligation="obligation"
      :period="period"
      :period-end="periodEnd"
      :draft-amount-due="draftAmountDue"
      :draft-saldo-a-favor="draftSaldoAFavor"
      :rete-iva-periods="reteIvaPeriods"
      :jurisdiction="jurisdiction"
      :jurisdiction-name="jurisdictionName"
      @filed="onDone"
    />
    <PayDeclarationDialog
      v-model:open="payOpen"
      :obligation="obligation"
      :period="period"
      :amount-due="amountDue"
      :filed-at="decl?.filedAt ?? todayISO()"
      :jurisdiction="jurisdiction"
      :jurisdiction-name="jurisdictionName"
      @paid="onDone"
    />
  </Card>
</template>
