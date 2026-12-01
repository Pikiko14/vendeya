<script setup lang="ts">
import { formatCOP, formatDateTime, ORDER_STATUS_LABELS, taxCodeFromRate, type IdType, type InvoiceLineInput, type RetentionInput } from '@vendeya/shared';
import { CheckCircle2, Eye, FileCheck2, Search, UserRound, X } from 'lucide-vue-next';
import { computed, reactive, ref, shallowRef, watch } from 'vue';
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
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { debounce } from '@/lib/utils';
import { customersApi, type CustomerListItem } from '@/modules/customers/api';
import { ordersApi, statusVariant, type Order } from '@/modules/orders/api';
import { toast } from '@/stores/toast';
import { createIdempotencyKeeper, docNumber, einvoicingApi, formatCents, PAYMENT_MEANS_LABELS, safeEstimate, type InvoicePreview, type InvoiceRequest, type PaymentMeans } from '../api';
import EDocTotals from '../components/EDocTotals.vue';
import EmissionProgress from '../components/EmissionProgress.vue';
import FiscalPartyForm from '../components/FiscalPartyForm.vue';
import LinesEditor from '../components/LinesEditor.vue';
import { draftFromParty, formatIdNumber, toFiscalParty, validateDraft, type FiscalDraft } from '../fiscal';
import { blankLine, lineErrors, toDraftLine, type LineForm } from '../lines';
import { useEInvoicingStore } from '../store';
import { useEDocTracker } from '../useEDocTracker';

const route = useRoute();
const router = useRouter();
const store = useEInvoicingStore();
void store.ensure();
const tracker = useEDocTracker();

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
    if (first) selectCustomer({ id: first.id, name: first.name, phone: first.phone });
    else finalConsumer.value = true;
  } catch (e) {
    ordersError.value = toApiError(e).messages[0] ?? 'No pudimos cargar los pedidos.';
  } finally {
    ordersLoading.value = false;
  }
}
const invoicedOrders = computed(() => orders.value.filter((o) => o.invoiceId && o.invoiceStatus !== 'REJECTED'));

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

async function selectCustomer(c: { id: string; name: string; phone?: string; email?: string | null }) {
  customer.value = c;
  finalConsumer.value = false;
  search.value = '';
  results.value = [];
  fiscalLoading.value = true;
  fiscalErrors.value = {};
  try {
    const party = await einvoicingApi.customerFiscal(c.id).catch(() => null);
    draft.value = draftFromParty(party, { name: c.name, email: c.email ?? '', phone: c.phone?.replace(/^57/, '') ?? '' });
    savedSnapshot.value = party ? JSON.stringify(toFiscalParty(draft.value)) : null;
    fiscalOpen.value = !party;
  } finally {
    fiscalLoading.value = false;
  }
}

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

// Búsqueda de clientes (factura manual)
const search = ref('');
const results = ref<CustomerListItem[]>([]);
const searching = ref(false);
const runSearch = debounce(async (q: string) => {
  if (q.trim().length < 2) return (results.value = []);
  searching.value = true;
  try {
    results.value = (await customersApi.list({ q: q.trim(), pageSize: 6 })).items;
  } catch {
    results.value = [];
  } finally {
    searching.value = false;
  }
}, 300);
watch(search, (q) => runSearch(q));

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
  if (!withRetentions.value) return undefined;
  const r: RetentionInput = {};
  if (ret.retefuente) r.retefuenteBp = Math.round(ret.retefuente * 100);
  if (ret.reteiva) r.reteivaBp = Math.round(ret.reteiva * 100);
  if (ret.reteica) r.reteicaPerMilThousandths = Math.round(ret.reteica * 1000);
  return Object.keys(r).length ? r : undefined;
});

const lines = ref<LineForm[]>([blankLine()]);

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

const estimate = computed(() => {
  let input: InvoiceLineInput[];
  if (mode.value === 'orders') {
    input = orders.value.flatMap((o) => [
      ...o.items.map((it) => ({ description: it.productName, quantity: it.quantity, unitPriceGross: Math.round(it.unitPrice * 100), taxCode: taxCodeFromRate(it.taxRate) })),
      ...(o.deliveryCost ? [{ description: 'Domicilio', quantity: 1, unitPriceGross: Math.round(o.deliveryCost * 100), taxCode: 'EXCLUIDO' as const }] : []),
    ]);
  } else input = lines.value.filter((l) => l.unitPrice !== null).map(toDraftLine);
  return safeEstimate(input, retentions.value);
});

const preview = shallowRef<InvoicePreview | null>(null);
const previewSig = ref<string | null>(null);
const previewing = ref(false);
const previewFresh = computed(() => !!preview.value && previewSig.value === signature.value);
const issues = ref<string[]>([]);

function validate(): string[] {
  const errs: string[] = [];
  if (mode.value === 'orders') {
    if (ordersError.value) errs.push(ordersError.value);
    if (invoicedOrders.value.length) errs.push('Algunos pedidos ya tienen factura.');
  } else errs.push(...lineErrors(lines.value));
  if (!finalConsumer.value && !customer.value) errs.push('Elige un cliente o marca «Consumidor final».');
  if (!finalConsumer.value && customer.value && !fiscalReady.value) errs.push('Guarda los datos de facturación del cliente.');
  if (paymentMeans.value === 'CREDIT' && !dueDate.value) errs.push('Indica la fecha de vencimiento del crédito.');
  return errs;
}

async function runPreview() {
  issues.value = validate();
  if (issues.value.length) return;
  previewing.value = true;
  try {
    const sig = signature.value;
    preview.value = await einvoicingApi.preview(request());
    previewSig.value = sig;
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

void loadOrders();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
</script>

<template>
  <div>
    <PageHeader
      :title="mode === 'orders' ? (queryIds.length > 1 ? `Facturar ${queryIds.length} pedidos` : 'Facturar pedido') : 'Factura manual'"
      description="Confirma el cliente, revisa la vista previa calculada por el servidor y emite. La DIAN valida la factura en segundos."
      :back="mode === 'orders' ? (queryIds.length === 1 ? { name: 'order', params: { id: queryIds[0] } } : { name: 'orders' }) : { name: 'einvoicing' }"
      :back-label="mode === 'orders' ? 'Pedidos' : 'Facturas'"
    />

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
      <Alert v-if="store.settings && !store.settings.ready" variant="warning" class="mb-4" title="La facturación aún no está lista">
        {{ store.settings.readinessIssues.join(' · ') || 'Completa la habilitación DIAN.' }}
        <RouterLink :to="{ name: 'einvoicing-enablement' }" class="ml-1 font-medium text-primary hover:underline">Ver habilitación</RouterLink>
      </Alert>

      <div class="grid items-start gap-6 lg:grid-cols-5">
        <div class="min-w-0 space-y-6 lg:col-span-3">
          <!-- 1. Pedidos o líneas -->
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
          <Card v-else title="1. Productos o servicios" description="Precios en pesos con el impuesto incluido, como en tus pedidos.">
            <LinesEditor v-model="lines" />
          </Card>

          <!-- 2. Cliente -->
          <Card title="2. Cliente">
            <Switch id="fc" v-model="finalConsumer" label="Consumidor final" description="Para ventas a personas que no piden factura a su nombre (identificación 222222222222)." />
            <div v-if="!finalConsumer" class="mt-4 space-y-4">
              <div v-if="customer" class="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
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
                <Button v-if="mode === 'manual'" variant="ghost" size="icon-sm" aria-label="Cambiar cliente" @click="(customer = null), (savedSnapshot = null)"><X class="h-4 w-4" /></Button>
              </div>
              <div v-else-if="mode === 'manual'" class="relative">
                <FormField label="Buscar cliente" for="cu-search" hint="Nombre, celular o documento. Si no existe, créalo en Clientes.">
                  <Input id="cu-search" v-model="search" type="search" autocomplete="off" placeholder="Escribe al menos 2 letras">
                    <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
                  </Input>
                </FormField>
                <ul v-if="results.length" class="mt-2 divide-y divide-border rounded-lg border border-border" aria-label="Clientes encontrados">
                  <li v-for="r in results" :key="r.id">
                    <button type="button" class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none" @click="selectCustomer({ id: r.id, name: r.name, phone: r.phone })">
                      <span class="flex-1 font-medium">{{ r.name }}</span><span class="text-xs text-fg-muted">{{ r.phone }}</span>
                    </button>
                  </li>
                </ul>
                <p v-else-if="search.trim().length >= 2 && !searching" class="mt-2 text-sm text-fg-muted">Sin resultados.</p>
              </div>
              <p v-else class="text-sm text-fg-muted">El pedido no tiene cliente: factúralo a consumidor final.</p>

              <div v-if="customer && fiscalOpen && !fiscalLoading" class="rounded-lg border border-dashed border-border p-4">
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

        <!-- 4. Vista previa y emisión -->
        <div class="min-w-0 space-y-6 lg:sticky lg:top-20 lg:col-span-2">
          <Card :title="previewFresh ? 'Vista previa (servidor)' : 'Resumen'" :description="previewFresh ? 'Así se enviará a la DIAN.' : 'Estimado mientras editas. Pide la vista previa para confirmar.'">
            <template v-if="previewFresh && preview">
              <p v-if="preview.customer" class="mb-3 text-sm">
                <span class="text-fg-muted">Cliente:</span> <span class="font-medium">{{ preview.customer.name }}</span>
                <span v-if="preview.customer.idNumber" class="text-fg-muted"> · {{ formatIdNumber({ idType: preview.customer.idType as IdType, idNumber: preview.customer.idNumber, dv: preview.customer.dv }) }}</span>
              </p>
              <ul class="mb-3 space-y-1 text-sm">
                <li v-for="l in preview.lines" :key="l.lineNumber" class="flex justify-between gap-3">
                  <span class="min-w-0 truncate">{{ l.quantity }} × {{ l.description }}</span><span class="tabular-nums">{{ formatCents(l.gross) }}</span>
                </li>
              </ul>
              <EDocTotals
                :line-extension="preview.lineExtension"
                :tax-subtotals="preview.taxSubtotals"
                :tax-total="preview.taxTotal"
                :payable="preview.payable"
                :withholdings="preview.withholdings"
                :withholding-total="preview.withholdingTotal"
                :net-after-withholdings="preview.netAfterWithholdings"
              />
              <Alert v-if="preview.warnings?.length" variant="warning" class="mt-3">
                <ul class="list-disc pl-4"><li v-for="w in preview.warnings" :key="w">{{ w }}</li></ul>
              </Alert>
            </template>
            <template v-else-if="estimate">
              <EDocTotals
                :line-extension="estimate.lineExtension"
                :tax-subtotals="estimate.taxSubtotals"
                :tax-total="estimate.taxTotal"
                :payable="estimate.payable"
                :withholdings="estimate.withholdings"
                :net-after-withholdings="estimate.netAfterWithholdings"
                estimate
              />
            </template>
            <p v-else class="text-sm text-fg-muted">Agrega productos para ver el total.</p>

            <Alert v-if="issues.length" variant="danger" class="mt-4" title="Antes de continuar">
              <ul class="list-disc pl-4"><li v-for="i in issues" :key="i">{{ i }}</li></ul>
            </Alert>
            <Alert v-if="emitFailed" variant="warning" class="mt-4">Si se cortó la conexión, vuelve a intentarlo: usamos la misma clave, así que no se duplicará la factura.</Alert>

            <template #footer>
              <Button v-if="!previewFresh" :loading="previewing" block @click="runPreview"><Eye class="h-4 w-4" /> Ver vista previa</Button>
              <template v-else>
                <Button variant="ghost" :disabled="emitting" @click="preview = null">Editar</Button>
                <Button :loading="emitting" @click="emitInvoice"><FileCheck2 class="h-4 w-4" /> {{ emitFailed ? 'Reintentar emisión' : 'Emitir factura' }}</Button>
              </template>
            </template>
          </Card>
          <p class="text-xs text-fg-muted">Al emitir, la factura queda numerada y no se puede editar. Para corregirla usa una nota crédito o débito.</p>
        </div>
      </div>
    </template>
    <div v-if="created" class="flex flex-wrap gap-2">
      <Button variant="outline" :to="{ name: 'orders' }">Volver a pedidos</Button>
      <Button variant="ghost" @click="router.push({ name: 'einvoicing' })">Ir a facturas</Button>
    </div>
  </div>
</template>
