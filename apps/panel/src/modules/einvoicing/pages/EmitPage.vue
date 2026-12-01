<script setup lang="ts">
import { formatCOP, formatDateTime, ORDER_STATUS_LABELS, taxCodeFromRate, type IdType, type InvoiceLineInput, type RetentionInput } from '@vendeya/shared';
import { CheckCircle2, Eye, FileCheck2, Keyboard, PencilLine, UserRound, X } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { customersApi, type CustomerListItem } from '@/modules/customers/api';
import { ordersApi, statusVariant, type Order } from '@/modules/orders/api';
import { toast } from '@/stores/toast';
import { createIdempotencyKeeper, docNumber, einvoicingApi, formatCents, PAYMENT_MEANS_LABELS, safeEstimate, type InvoicePreview, type InvoiceRequest, type PaymentMeans } from '../api';
import CustomerSearch from '../components/CustomerSearch.vue';
import EmissionProgress from '../components/EmissionProgress.vue';
import FiscalPartyForm from '../components/FiscalPartyForm.vue';
import InvoiceLinesTable from '../components/InvoiceLinesTable.vue';
import InvoiceSummaryPanel from '../components/InvoiceSummaryPanel.vue';
import ProductSearch from '../components/ProductSearch.vue';
import QuickCustomerForm from '../components/QuickCustomerForm.vue';
import ReadinessNotice from '../components/ReadinessNotice.vue';
import { draftFromParty, formatIdNumber, toFiscalParty, validateDraft, type FiscalDraft } from '../fiscal';
import { lineErrors, toDraftLine, type LineForm } from '../lines';
import { addCatalogLine, addFreeLine, estimateInvoice, resolveShortcut, summarize, summaryDiff, type CatalogOption, type InvoiceSummary } from '../manualInvoice';
import { useEInvoicingStore } from '../store';
import { useEDocTracker } from '../useEDocTracker';

const route = useRoute();
const router = useRouter();
const store = useEInvoicingStore();
void store.ensure();
const tracker = useEDocTracker();
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';

// ───────── Origen: pedidos o factura manual ─────────
const queryIds = (() => {
  const raw = route.query.orderIds ?? route.query.orderId;
  const list = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => (typeof v === 'string' ? v.split(',') : [])).map((s) => s.trim());
  return [...new Set(list.filter(Boolean))].slice(0, 50);
})();
const mode = computed<'orders' | 'manual'>(() => (queryIds.length ? 'orders' : 'manual'));
const orders = shallowRef<Order[]>([]);
const ordersLoading = ref(false);
const ordersError = ref<string | null>(null);

async function loadOrders() {
  if (!queryIds.length) return;
  ordersLoading.value = true;
  try {
    orders.value = await Promise.all(queryIds.map((id) => ordersApi.get(id)));
    const customers = new Set(orders.value.map((o) => o.customerId ?? ''));
    if (customers.size > 1) ordersError.value = 'Los pedidos seleccionados son de clientes distintos. Una factura solo puede tener un cliente.';
    const first = orders.value[0]?.customer;
    if (first) void selectCustomer({ id: first.id, name: first.name, phone: first.phone });
    else finalConsumer.value = true;
  } catch (e) {
    ordersError.value = toApiError(e).messages[0] ?? 'No pudimos cargar los pedidos.';
  } finally {
    ordersLoading.value = false;
  }
}
const invoicedOrders = computed(() => orders.value.filter((o) => o.invoiceId && o.invoiceStatus !== 'REJECTED'));

// ───────── Anuncios para lectores de pantalla ─────────
const liveMsg = ref('');
function announce(msg: string) {
  liveMsg.value = '';
  void nextTick(() => (liveMsg.value = msg));
}

// ───────── Líneas (factura manual) ─────────
const lines = ref<LineForm[]>([]);
const showLineErrors = ref(false);
const productSearch = ref<InstanceType<typeof ProductSearch> | null>(null);
const linesTable = ref<InstanceType<typeof InvoiceLinesTable> | null>(null);
const MAX_LINES = 100;

function onPick(o: CatalogOption) {
  if (lines.value.length >= MAX_LINES && !lines.value.some((l) => l.variantId === o.id)) return toast.error(`Máximo ${MAX_LINES} líneas por factura`);
  const r = addCatalogLine(lines.value, o);
  lines.value = r.lines;
  const qty = lines.value.find((l) => l.key === r.key)?.quantity;
  announce(r.incremented ? `${o.description}: cantidad ${qty}` : `Agregado ${o.description} por ${formatCents(o.priceCents)}`);
  productSearch.value?.focus();
}
function onFree(description = '') {
  if (lines.value.length >= MAX_LINES) return toast.error(`Máximo ${MAX_LINES} líneas por factura`);
  const r = addFreeLine(lines.value, description);
  lines.value = r.lines;
  announce('Línea libre agregada');
  void linesTable.value?.focusLine(r.key);
}
function onNotFound(q: string) {
  toast.info(`No encontramos «${q}» en el catálogo`, `Elige «Línea libre» o pulsa ${mod}+Enter para agregarla como texto.`);
}
function focusProductSearch() {
  productSearch.value?.focus();
}

// ───────── Cliente y datos fiscales ─────────
const customer = ref<{ id: string; name: string; phone?: string; email?: string | null } | null>(null);
const finalConsumer = ref(false);
const draft = ref<FiscalDraft>(draftFromParty(null));
const savedSnapshot = ref<string | null>(null);
const fiscalLoading = ref(false);
const fiscalErrors = ref<Record<string, string>>({});
const fiscalSaving = ref(false);
const fiscalOpen = ref(false);
const fiscalDirty = computed(() => JSON.stringify(toFiscalParty(draft.value)) !== savedSnapshot.value);
const fiscalReady = computed(() => finalConsumer.value || (!!customer.value && !!savedSnapshot.value && !fiscalDirty.value));
const quickCreate = ref<{ name: string } | null>(null);

async function selectCustomer(c: { id: string; name: string; phone?: string; email?: string | null }) {
  customer.value = c;
  finalConsumer.value = false;
  quickCreate.value = null;
  fiscalLoading.value = true;
  fiscalErrors.value = {};
  try {
    const party = await einvoicingApi.customerFiscal(c.id).catch(() => null);
    draft.value = draftFromParty(party, { name: c.name, email: c.email ?? '', phone: c.phone?.replace(/^57/, '') ?? '' });
    savedSnapshot.value = party ? JSON.stringify(toFiscalParty(draft.value)) : null;
    fiscalOpen.value = !party;
    announce(`Cliente ${c.name} seleccionado${party ? '' : '. Faltan sus datos de facturación'}`);
  } finally {
    fiscalLoading.value = false;
  }
}
const onSelectCustomer = (c: CustomerListItem) => void selectCustomer({ id: c.id, name: c.name, phone: c.phone });
const onCustomerCreated = (c: { id: string; name: string; phone: string; email: string | null }) => void selectCustomer(c);
function clearCustomer() {
  customer.value = null;
  savedSnapshot.value = null;
  fiscalOpen.value = false;
}
watch(finalConsumer, (on) => {
  if (on) quickCreate.value = null;
});

async function saveFiscal() {
  const r = validateDraft(draft.value);
  if (!r.ok) {
    fiscalErrors.value = r.errors;
    return toast.error('Revisa los datos de facturación del cliente');
  }
  fiscalErrors.value = {};
  fiscalSaving.value = true;
  try {
    await einvoicingApi.saveCustomerFiscal(customer.value!.id, r.data);
    savedSnapshot.value = JSON.stringify(toFiscalParty(draft.value));
    fiscalOpen.value = false;
    toast.success('Datos de facturación guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los datos de facturación');
  } finally {
    fiscalSaving.value = false;
  }
}

if (typeof route.query.customerId === 'string' && !queryIds.length) {
  void customersApi
    .get(route.query.customerId)
    .then((c) => selectCustomer({ id: c.id, name: c.name, phone: c.phone, email: c.email }))
    .catch(() => undefined);
}

// ───────── Condiciones ─────────
const paymentMeans = ref<PaymentMeans>('CASH');
const paymentOptions = (Object.keys(PAYMENT_MEANS_LABELS) as PaymentMeans[]).map((k) => ({ value: k, label: PAYMENT_MEANS_LABELS[k] }));
const dueDate = ref('');
const notes = ref('');
const withRetentions = ref(false);
const ret = reactive({ retefuente: null as number | null, reteiva: null as number | null, reteica: null as number | null });
watch(withRetentions, (on) => {
  if (!on || ret.retefuente !== null || ret.reteiva !== null || ret.reteica !== null) return;
  const d = store.settings?.retentionDefaults;
  ret.retefuente = d ? d.retefuenteBp / 100 : 2.5;
  ret.reteiva = d ? d.reteivaBp / 100 : 15;
  ret.reteica = d ? d.reteicaPerMilThousandths / 1000 : null;
});
const retentions = computed<RetentionInput | undefined>(() => {
  if (!withRetentions.value || finalConsumer.value) return undefined;
  const r: RetentionInput = {};
  if (ret.retefuente) r.retefuenteBp = Math.round(ret.retefuente * 100);
  if (ret.reteiva) r.reteivaBp = Math.round(ret.reteiva * 100);
  if (ret.reteica) r.reteicaPerMilThousandths = Math.round(ret.reteica * 1000);
  return Object.keys(r).length ? r : undefined;
});

// ───────── Cuerpo, estimado local y vista previa del servidor ─────────
function request(): InvoiceRequest {
  const body: InvoiceRequest = { paymentMeans: paymentMeans.value };
  if (mode.value === 'orders') body.orderIds = queryIds;
  else body.lines = lines.value.map(toDraftLine);
  if (finalConsumer.value) body.finalConsumer = true;
  else if (customer.value) body.customerId = customer.value.id;
  if (retentions.value) body.retentions = retentions.value;
  if (paymentMeans.value === 'CREDIT' && dueDate.value) body.dueDate = dueDate.value;
  if (notes.value.trim()) body.notes = notes.value.trim();
  return body;
}
const signature = computed(() => JSON.stringify(request()));

/** Estimado instantáneo con el motor compartido (`computeInvoice`), el mismo del servidor. */
const manualEstimate = computed(() => (mode.value === 'manual' ? estimateInvoice(lines.value, retentions.value) : null));
const estimate = computed<InvoiceSummary | null>(() => {
  if (mode.value === 'manual') return manualEstimate.value ? summarize(manualEstimate.value.totals) : null;
  const input: InvoiceLineInput[] = orders.value.flatMap((o) => [
    ...o.items.map((it) => ({ description: it.productName, quantity: it.quantity, unitPriceGross: Math.round(it.unitPrice * 100), taxCode: taxCodeFromRate(it.taxRate) })),
    ...(o.deliveryCost ? [{ description: 'Domicilio', quantity: 1, unitPriceGross: Math.round(o.deliveryCost * 100), taxCode: 'EXCLUIDO' as const }] : []),
  ]);
  const t = safeEstimate(input, retentions.value);
  return t ? summarize(t) : null;
});

const preview = shallowRef<InvoicePreview | null>(null);
const previewSig = ref<string | null>(null);
const previewing = ref(false);
const previewFresh = computed(() => !!preview.value && previewSig.value === signature.value);
const serverSummary = computed(() => (previewFresh.value && preview.value ? summarize(preview.value) : null));
const diffs = computed(() => (serverSummary.value && estimate.value ? summaryDiff(estimate.value, serverSummary.value) : []));
const shownSummary = computed(() => serverSummary.value ?? estimate.value);
const issues = ref<string[]>([]);

function validate(): string[] {
  const errs: string[] = [];
  if (mode.value === 'orders') {
    if (ordersError.value) errs.push(ordersError.value);
    if (invoicedOrders.value.length) errs.push('Algunos pedidos ya tienen factura.');
  } else errs.push(...lineErrors(lines.value));
  if (!finalConsumer.value && !customer.value) errs.push('Elige un cliente o activa «Consumidor final».');
  if (!finalConsumer.value && customer.value && !fiscalReady.value) errs.push('Guarda los datos de facturación del cliente.');
  if (paymentMeans.value === 'CREDIT' && !dueDate.value) errs.push('Indica la fecha de vencimiento del crédito.');
  return errs;
}
// Al corregir, los avisos se actualizan solos.
watch(signature, () => {
  if (issues.value.length) issues.value = validate();
});

async function runPreview() {
  issues.value = validate();
  if (issues.value.length) {
    showLineErrors.value = true;
    announce(`Antes de continuar: ${issues.value[0]}`);
    return;
  }
  previewing.value = true;
  try {
    const sig = signature.value;
    preview.value = await einvoicingApi.preview(request());
    previewSig.value = sig;
    announce(`Vista previa lista. Total a pagar ${formatCents(preview.value.payable)}${diffs.value.length ? '. Hay diferencias con el estimado' : ''}`);
  } catch (e) {
    notifyError(e, 'No pudimos calcular la factura');
  } finally {
    previewing.value = false;
  }
}

// ───────── Emisión (idempotente) ─────────
const keeper = createIdempotencyKeeper();
const emitting = ref(false);
const emitFailed = ref(false);
const notReady = computed(() => !!store.settings && !store.settings.ready);
async function emitInvoice() {
  if (!previewFresh.value) return;
  const body = request();
  const key = keeper.keyFor(body);
  emitting.value = true;
  emitFailed.value = false;
  try {
    const doc = await einvoicingApi.create(body, key);
    keeper.done();
    tracker.track(doc);
    toast.success(`Factura ${docNumber(doc)} en camino a la DIAN`);
  } catch (e) {
    emitFailed.value = true;
    notifyError(e, 'No se pudo emitir la factura');
  } finally {
    emitting.value = false;
  }
}
const created = tracker.doc;

/** Botón principal: primero la vista previa del servidor; con ella al día, emitir. */
async function primaryAction(viaKeyboard = false) {
  if (previewing.value || emitting.value) return;
  if (!previewFresh.value) return runPreview();
  if (viaKeyboard) {
    const ok = await confirm({
      title: '¿Emitir la factura?',
      description: `Se enviará a la DIAN por ${formatCents(preview.value!.payable)}${preview.value!.customer ? ` a nombre de ${preview.value!.customer.name}` : ''}. Después no se puede editar.`,
      confirmLabel: 'Emitir factura',
    });
    if (!ok) return;
  }
  await emitInvoice();
}

// ───────── Atajos de teclado ─────────
const showShortcuts = ref(false);
function onKey(e: KeyboardEvent) {
  if (created.value) return;
  const action = resolveShortcut(e);
  if (!action) return;
  if (action === 'escape') {
    if (showShortcuts.value) showShortcuts.value = false;
    return;
  }
  if (document.querySelector('[role="dialog"]')) return;
  if (action === 'focus-search' || action === 'add-line') {
    if (mode.value !== 'manual') return;
    e.preventDefault();
    e.stopPropagation(); // "/" no abre la búsqueda global en esta pantalla
    if (action === 'focus-search') focusProductSearch();
    else onFree('');
  } else if (action === 'emit') {
    e.preventDefault();
    e.stopPropagation();
    void primaryAction(true);
  }
}
onMounted(() => window.addEventListener('keydown', onKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));

const summaryCard = ref<HTMLElement | null>(null);
function showSummary() {
  summaryCard.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  summaryCard.value?.focus({ preventScroll: true });
}

void loadOrders();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const lineCount = computed(() => lines.value.length);
</script>

<template>
  <div>
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ liveMsg }}</p>
    <PageHeader
      :title="mode === 'orders' ? (queryIds.length > 1 ? `Facturar ${queryIds.length} pedidos` : 'Facturar pedido') : 'Factura manual'"
      :description="mode === 'orders' ? 'Confirma el cliente, revisa la vista previa calculada por el servidor y emite.' : 'Agrega productos del catálogo o líneas libres; el total se calcula al instante y el servidor lo confirma antes de emitir.'"
      :back="mode === 'orders' ? (queryIds.length === 1 ? { name: 'order', params: { id: queryIds[0] } } : { name: 'orders' }) : { name: 'einvoicing' }"
      :back-label="mode === 'orders' ? 'Pedidos' : 'Facturas'"
    >
      <template v-if="!created" #actions>
        <div class="relative hidden md:block">
          <Button variant="ghost" size="sm" :aria-expanded="showShortcuts" aria-controls="emit-shortcuts" @click="showShortcuts = !showShortcuts"><Keyboard class="h-4 w-4" /> Atajos</Button>
          <div v-show="showShortcuts" id="emit-shortcuts" class="absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border border-border bg-surface p-3 text-sm shadow-pop">
            <p class="mb-2 font-medium">Atajos de teclado</p>
            <dl class="space-y-1.5">
              <div v-if="mode === 'manual'" class="flex justify-between gap-3"><dt>Buscar producto</dt><dd><span class="kbd">/</span></dd></div>
              <div v-if="mode === 'manual'" class="flex justify-between gap-3"><dt>Agregar línea libre</dt><dd class="flex gap-1"><span class="kbd">Alt</span><span class="kbd">N</span></dd></div>
              <div v-if="mode === 'manual'" class="flex justify-between gap-3"><dt>Línea libre desde el buscador</dt><dd class="flex gap-1"><span class="kbd">{{ mod }}</span><span class="kbd">Enter</span></dd></div>
              <div class="flex justify-between gap-3"><dt>Vista previa y luego emitir</dt><dd class="flex gap-1"><span class="kbd">{{ mod }}</span><span class="kbd">Enter</span></dd></div>
              <div class="flex justify-between gap-3"><dt>Cerrar listas y ventanas</dt><dd><span class="kbd">Esc</span></dd></div>
            </dl>
            <p class="mt-2 text-xs text-fg-muted">«/» no actúa mientras escribes en un campo.</p>
          </div>
        </div>
      </template>
    </PageHeader>

    <!-- Resultado de la emisión -->
    <Card v-if="created" class="mb-6">
      <div class="flex flex-wrap items-center gap-3">
        <CheckCircle2 v-if="created.status === 'ACCEPTED'" class="h-6 w-6 text-success" aria-hidden="true" />
        <FileCheck2 v-else class="h-6 w-6 text-primary" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="font-semibold">Factura {{ docNumber(created) }} · {{ formatCents(created.payable) }}</p>
          <p class="text-sm text-fg-muted" aria-live="polite">
            {{ created.status === 'ACCEPTED' ? 'La DIAN aceptó la factura.' : created.status === 'REJECTED' ? 'La DIAN rechazó la factura. Revisa el detalle.' : 'Enviando a la DIAN…' }}
          </p>
        </div>
        <Button :to="{ name: 'einvoice', params: { id: created.id } }"><Eye class="h-4 w-4" /> Ver factura</Button>
      </div>
      <EmissionProgress :status="created.status" class="mt-4" />
      <Alert v-if="created.status === 'REJECTED' && created.errorMessage" variant="danger" class="mt-4">{{ created.errorMessage }}</Alert>
    </Card>

    <template v-else>
      <ReadinessNotice v-if="store.settings && !store.settings.ready" :issues="store.settings.readinessIssues" class="mb-4" />

      <!-- 1. Líneas (manual): todo el ancho para que la tabla respire -->
      <Card v-if="mode === 'manual'" :padded="false" class="mb-6">
        <template #header>
          <div class="min-w-0">
            <h2 class="text-[15px] font-semibold text-fg">1. Productos o servicios</h2>
            <p class="mt-0.5 text-sm text-fg-muted">Precios en pesos con el impuesto incluido, como en tus pedidos.</p>
          </div>
        </template>
        <div class="flex flex-col gap-2 px-4 pb-4 pt-4 sm:flex-row sm:px-5">
          <ProductSearch ref="productSearch" class="min-w-0 flex-1" @pick="onPick" @free="onFree" @not-found="onNotFound" />
          <Button variant="outline" class="h-10 shrink-0" :disabled="lineCount >= MAX_LINES" @click="onFree('')">
            <PencilLine class="h-4 w-4" /> Línea libre <span class="kbd ml-1 hidden sm:inline-flex">Alt+N</span>
          </Button>
        </div>
        <div class="border-t border-border">
          <InvoiceLinesTable v-if="lineCount" ref="linesTable" v-model="lines" :show-errors="showLineErrors" :max="MAX_LINES" @removed="(d) => announce(`Se quitó ${d}`)" />
          <p v-else class="px-5 pb-6 pt-3 text-center text-sm text-fg-muted">
            Aún no hay líneas. Busca un producto (<span class="kbd">/</span>), escanea su código de barras o agrega una línea libre.
          </p>
        </div>
        <div v-if="lineCount" class="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-5 py-2.5 text-sm">
          <span class="text-fg-muted">{{ lineCount }} línea{{ lineCount === 1 ? '' : 's' }}<template v-if="manualEstimate?.skipped"> · {{ manualEstimate.skipped }} incompleta{{ manualEstimate.skipped === 1 ? '' : 's' }}</template></span>
          <span v-if="estimate">Total estimado <strong class="tabular-nums">{{ formatCents(estimate.payable) }}</strong></span>
        </div>
      </Card>

      <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div class="min-w-0 space-y-6">
          <!-- 1. Pedidos -->
          <Card v-if="mode === 'orders'" title="1. Pedidos a facturar" :padded="false">
            <div v-if="ordersLoading" class="space-y-2 p-5"><Skeleton v-for="i in queryIds.length" :key="i" class="h-10" /></div>
            <ul v-else class="mt-4 divide-y divide-border border-t border-border">
              <li v-for="o in orders" :key="o.id" class="flex flex-wrap items-center gap-3 px-5 py-3">
                <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="font-semibold hover:underline">#{{ o.number }}</RouterLink>
                <span class="flex-1 text-sm text-fg-muted">{{ formatDateTime(o.createdAt) }} · {{ o.items.length }} ítem(s)</span>
                <Badge :variant="statusVariant(o.status)">{{ ORDER_STATUS_LABELS[o.status] }}</Badge>
                <span class="w-24 text-right text-sm font-medium tabular-nums">{{ formatCOP(o.total) }}</span>
                <p v-if="o.invoiceId && o.invoiceStatus !== 'REJECTED'" class="w-full text-xs text-warning">
                  Ya tiene factura. <RouterLink :to="{ name: 'einvoice', params: { id: o.invoiceId } }" class="font-medium underline">Ver factura</RouterLink>
                </p>
              </li>
            </ul>
            <Alert v-if="ordersError" variant="danger" class="m-5">{{ ordersError }}</Alert>
          </Card>

          <!-- 2. Cliente -->
          <Card title="2. Cliente">
            <Switch id="fc" v-model="finalConsumer" label="Consumidor final" description="Para personas que no piden factura a su nombre (identificación 222222222222). Desactiva la selección de cliente." />
            <div class="mt-4 space-y-4">
              <div v-if="customer && !finalConsumer" class="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                <UserRound class="h-5 w-5 text-fg-muted" aria-hidden="true" />
                <div class="min-w-0 flex-1">
                  <p class="font-medium">{{ customer.name }}</p>
                  <p class="text-xs text-fg-muted">
                    <template v-if="fiscalLoading">Consultando datos de facturación…</template>
                    <template v-else-if="savedSnapshot">{{ draft.name }} · {{ formatIdNumber({ idType: draft.idType, idNumber: draft.idNumber }) }} · {{ draft.email }}</template>
                    <template v-else>Sin datos de facturación: complétalos abajo.</template>
                  </p>
                </div>
                <Badge v-if="fiscalReady" variant="success">Datos listos</Badge>
                <Badge v-else-if="!fiscalLoading" variant="warning">Faltan datos</Badge>
                <Button v-if="!fiscalOpen && !fiscalLoading" variant="outline" size="sm" @click="fiscalOpen = true">Editar datos</Button>
                <Button v-if="mode === 'manual'" variant="ghost" size="icon-sm" aria-label="Cambiar cliente" @click="clearCustomer"><X class="h-4 w-4" /></Button>
              </div>
              <template v-else-if="mode === 'manual'">
                <CustomerSearch v-if="!quickCreate" :disabled="finalConsumer" @select="onSelectCustomer" @create="(q) => (quickCreate = { name: q })" />
                <QuickCustomerForm v-else :initial-name="quickCreate.name" @created="onCustomerCreated" @cancel="quickCreate = null" />
                <p v-if="finalConsumer" class="text-xs text-fg-muted">La factura saldrá a nombre de «Consumidor final». Desactiva el interruptor para elegir o crear un cliente.</p>
              </template>
              <p v-else-if="!finalConsumer" class="text-sm text-fg-muted">El pedido no tiene cliente: factúralo a consumidor final.</p>

              <div v-if="customer && !finalConsumer && fiscalOpen && !fiscalLoading" class="rounded-lg border border-dashed border-border p-4">
                <p class="mb-3 text-sm font-medium">Datos de facturación de {{ customer.name }}</p>
                <FiscalPartyForm v-model="draft" :errors="fiscalErrors" mode="customer" />
                <div class="mt-4 flex justify-end gap-2">
                  <Button v-if="savedSnapshot" variant="ghost" @click="fiscalOpen = false">Cancelar</Button>
                  <Button :loading="fiscalSaving" @click="saveFiscal">Guardar datos de facturación</Button>
                </div>
              </div>
            </div>
          </Card>

          <!-- 3. Condiciones -->
          <Card title="3. Pago y retenciones">
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Forma de pago" for="pm"><Select id="pm" v-model="paymentMeans" :options="paymentOptions" /></FormField>
              <FormField v-if="paymentMeans === 'CREDIT'" label="Fecha de vencimiento" for="due" required><Input id="due" v-model="dueDate" type="date" :min="today" /></FormField>
              <FormField label="Observaciones" for="notes" optional class="sm:col-span-2"><Textarea id="notes" v-model="notes" :rows="2" maxlength="500" /></FormField>
            </div>
            <div class="mt-4 border-t border-border pt-4">
              <Switch id="ret" v-model="withRetentions" :disabled="finalConsumer" label="Mi cliente es empresa y me practica retenciones" description="Informativas: no cambian el total; muestran cuánto recibirás neto." />
              <div v-if="withRetentions && !finalConsumer" class="mt-4 grid gap-4 sm:grid-cols-3">
                <FormField label="Retención en la fuente" for="rf"><Input id="rf" v-model="ret.retefuente" type="number" min="0" max="100" step="0.01" suffix="%" /></FormField>
                <FormField label="ReteIVA (sobre el IVA)" for="ri"><Input id="ri" v-model="ret.reteiva" type="number" min="0" max="100" step="0.01" suffix="%" /></FormField>
                <FormField label="ReteICA" for="rc"><Input id="rc" v-model="ret.reteica" type="number" min="0" max="100" step="0.01" suffix="‰" /></FormField>
              </div>
            </div>
          </Card>
        </div>

        <!-- 4. Resumen, vista previa y emisión -->
        <div class="min-w-0 space-y-4 xl:sticky xl:top-20">
          <section ref="summaryCard" tabindex="-1" aria-labelledby="summary-title" class="rounded-xl border border-border bg-surface shadow-card focus:outline-none">
            <header class="px-5 pt-5">
              <h2 id="summary-title" class="text-[15px] font-semibold text-fg">{{ serverSummary ? 'Vista previa (servidor)' : 'Resumen' }}</h2>
              <p class="mt-0.5 text-sm text-fg-muted">{{ serverSummary ? 'Así se enviará a la DIAN.' : 'Se actualiza mientras editas.' }}</p>
            </header>
            <div class="p-5">
              <p v-if="serverSummary && preview?.customer" class="mb-3 text-sm">
                <span class="text-fg-muted">Cliente:</span> <span class="font-medium">{{ preview.customer.name }}</span>
                <span v-if="preview.customer.idNumber" class="text-fg-muted"> · {{ formatIdNumber({ idType: preview.customer.idType as IdType, idNumber: preview.customer.idNumber, dv: preview.customer.dv }) }}</span>
              </p>
              <InvoiceSummaryPanel
                :summary="shownSummary"
                :source="serverSummary ? 'server' : 'estimate'"
                :diffs="diffs"
                :skipped="mode === 'manual' ? manualEstimate?.skipped : 0"
                :manual="mode === 'manual'"
                @add-product="focusProductSearch"
                @free-line="onFree('')"
              />
              <Alert v-if="serverSummary && preview?.warnings?.length" variant="warning" class="mt-3">
                <ul class="list-disc pl-4"><li v-for="w in preview.warnings" :key="w">{{ w }}</li></ul>
              </Alert>
              <Alert v-if="issues.length" variant="danger" class="mt-4" title="Antes de continuar">
                <ul class="list-disc pl-4"><li v-for="i in issues" :key="i">{{ i }}</li></ul>
              </Alert>
              <Alert v-if="emitFailed" variant="warning" class="mt-4">Si se cortó la conexión, vuelve a intentarlo: usamos la misma clave, así que no se duplicará la factura.</Alert>
            </div>
            <footer class="flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-border bg-muted/40 px-5 py-3">
              <Button v-if="!previewFresh" :loading="previewing" block @click="primaryAction()">
                <Eye class="h-4 w-4" /> Ver vista previa <span class="kbd ml-1 hidden border-primary-fg/30 bg-transparent text-primary-fg/80 sm:inline-flex">{{ mod }}+Enter</span>
              </Button>
              <template v-else>
                <Button variant="ghost" :disabled="emitting" @click="preview = null">Editar</Button>
                <Button :loading="emitting" :disabled="notReady" @click="emitInvoice"><FileCheck2 class="h-4 w-4" /> {{ emitFailed ? 'Reintentar emisión' : 'Emitir factura' }}</Button>
              </template>
              <p v-if="previewFresh && notReady" class="w-full text-right text-xs text-warning">Completa la habilitación para poder emitir.</p>
            </footer>
          </section>
          <p class="text-xs text-fg-muted">Al emitir, la factura queda numerada y no se puede editar. Para corregirla usa una nota crédito o débito.</p>
        </div>
      </div>

      <!-- Barra fija con el total (celular y pantallas medianas) -->
      <div class="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-6 md:bottom-3 xl:hidden">
        <div class="flex items-center gap-3 rounded-xl border border-border bg-surface/95 px-4 py-2.5 shadow-pop backdrop-blur-md">
          <button type="button" class="min-w-0 flex-1 text-left" aria-label="Ver el detalle del resumen" @click="showSummary">
            <span class="block text-xs text-fg-muted">{{ serverSummary ? 'Total a pagar (servidor)' : shownSummary ? 'Total estimado · ver detalle' : 'Sin líneas todavía' }}</span>
            <span class="block text-lg font-semibold tabular-nums">{{ shownSummary ? formatCents(shownSummary.payable) : '—' }}</span>
          </button>
          <Button v-if="!previewFresh" :loading="previewing" @click="primaryAction()"><Eye class="h-4 w-4" /> Vista previa</Button>
          <Button v-else :loading="emitting" :disabled="notReady" @click="emitInvoice"><FileCheck2 class="h-4 w-4" /> Emitir</Button>
        </div>
      </div>
    </template>
    <div v-if="created" class="flex flex-wrap gap-2">
      <Button variant="outline" :to="{ name: 'orders' }">Volver a pedidos</Button>
      <Button variant="ghost" @click="router.push({ name: 'einvoicing' })">Ir a facturas</Button>
    </div>
  </div>
</template>
