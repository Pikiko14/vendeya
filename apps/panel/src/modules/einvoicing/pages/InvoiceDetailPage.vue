<script setup lang="ts">
import { DOCUMENT_TYPES, EDOC_STATUS_LABELS, formatDate, formatDateTime, ID_TYPES, TAX_CODES, type EDocStatus } from '@vendeya/shared';
import { Copy, FileCode2, FileDown, FileMinus2, FilePlus2, Lock, RefreshCw, Send } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Table from '@/components/ui/Table.vue';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { daneCityName, docNumber, edocVariant, einvoicingApi, formatCents, isPending, PAYMENT_MEANS_LABELS, type PartyView } from '../api';
import CreditNoteDialog from '../components/CreditNoteDialog.vue';
import DebitNoteDialog from '../components/DebitNoteDialog.vue';
import EDocTotals from '../components/EDocTotals.vue';
import EmissionProgress from '../components/EmissionProgress.vue';
import { formatIdNumber } from '../fiscal';
import { useEInvoicingStore } from '../store';
import { useEDocTracker } from '../useEDocTracker';

const route = useRoute();
const store = useEInvoicingStore();
const tracker = useEDocTracker();
const doc = tracker.doc;
const failed = ref(false);

async function load() {
  failed.value = false;
  try {
    tracker.track(await einvoicingApi.get(route.params.id as string));
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar el documento');
  }
}
watch(() => route.params.id, (v) => v && void load(), { immediate: true });

const isInvoice = computed(() => doc.value?.type === 'INVOICE');
const accepted = computed(() => doc.value?.status === 'ACCEPTED');
const canNotes = computed(() => store.canEmit && isInvoice.value && accepted.value);
const statusLabel = (s: EDocStatus | string) => EDOC_STATUS_LABELS[s as EDocStatus] ?? s;
const qrUrl = computed(() => doc.value?.qrData?.match(/https?:\/\/\S+/)?.[0] ?? null);
const idTypeLabel = (p?: PartyView | null) => (p?.idType ? ID_TYPES[p.idType]?.label : '');

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copiado`);
  } catch {
    toast.error('No se pudo copiar', 'Selecciona el texto y cópialo manualmente.');
  }
}

const busy = ref<string | null>(null);
async function download(kind: 'pdf' | 'xml') {
  busy.value = kind;
  const win = window.open('', '_blank');
  try {
    const r = kind === 'pdf' ? await einvoicingApi.pdf(doc.value!.id) : await einvoicingApi.xml(doc.value!.id);
    if (win) win.location.href = r.url;
    else window.location.assign(r.url);
  } catch (e) {
    win?.close();
    notifyError(e, kind === 'pdf' ? 'No se pudo generar el PDF' : 'No se pudo descargar el XML');
  } finally {
    busy.value = null;
  }
}

async function retry() {
  busy.value = 'retry';
  try {
    tracker.track(await einvoicingApi.retry(doc.value!.id));
    toast.info('Reenviamos el documento a la DIAN');
  } catch (e) {
    notifyError(e, 'No se pudo reintentar');
  } finally {
    busy.value = null;
  }
}

// Envío al cliente
const sendOpen = ref(false);
const send = ref({ email: '', chat: false });
function openSend() {
  send.value = { email: doc.value?.customer?.email ?? '', chat: false };
  sendOpen.value = true;
}
async function doSend() {
  if (!send.value.email.trim() && !send.value.chat) return toast.error('Escribe un correo o elige WhatsApp');
  busy.value = 'send';
  try {
    await einvoicingApi.send(doc.value!.id, { ...(send.value.email.trim() ? { email: send.value.email.trim() } : {}), ...(send.value.chat ? { chat: true } : {}) });
    sendOpen.value = false;
    toast.success('Factura enviada al cliente');
  } catch (e) {
    notifyError(e, 'No se pudo enviar la factura');
  } finally {
    busy.value = null;
  }
}

const creditOpen = ref(false);
const debitOpen = ref(false);
function onNote() {
  void load();
}
</script>

<template>
  <div>
    <PageHeader :title="doc ? `${DOCUMENT_TYPES[doc.type]?.label ?? 'Documento'} ${docNumber(doc)}` : 'Documento electrónico'" :back="{ name: 'einvoicing' }" back-label="Facturas">
      <template v-if="doc" #actions>
        <Badge :variant="edocVariant(doc.status)" dot class="px-3 py-1 text-sm">{{ statusLabel(doc.status) }}</Badge>
      </template>
    </PageHeader>

    <Alert v-if="failed && !doc" variant="danger" title="No pudimos cargar el documento">
      <Button variant="link" size="sm" @click="load">Reintentar</Button>
    </Alert>
    <div v-else-if="!doc" class="grid gap-4 lg:grid-cols-3"><Skeleton class="h-64 lg:col-span-2" /><Skeleton class="h-64" /></div>
    <div v-else class="space-y-6">
      <Card v-if="isPending(doc.status) || doc.status === 'REJECTED' || doc.status === 'ACCEPTED'">
        <EmissionProgress :status="doc.status" />
        <p v-if="isPending(doc.status)" class="mt-3 text-sm text-fg-muted" aria-live="polite">Estamos esperando la respuesta de la DIAN. Esta página se actualiza sola.</p>
        <Alert v-if="doc.status === 'REJECTED'" variant="danger" class="mt-4" :title="`La DIAN rechazó el documento${doc.errorCode ? ` (${doc.errorCode})` : ''}`">
          <p>{{ doc.errorMessage ?? 'Revisa los datos fiscales del cliente y la resolución de numeración.' }}</p>
          <Button v-if="store.canEmit" size="sm" class="mt-3" :loading="busy === 'retry'" @click="retry"><RefreshCw class="h-4 w-4" /> Reintentar</Button>
        </Alert>
      </Card>

      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" :loading="busy === 'pdf'" @click="download('pdf')"><FileDown class="h-4 w-4" /> Descargar PDF</Button>
        <Button variant="outline" size="sm" :loading="busy === 'xml'" @click="download('xml')"><FileCode2 class="h-4 w-4" /> XML</Button>
        <Button v-if="store.canEmit && accepted" variant="outline" size="sm" @click="openSend"><Send class="h-4 w-4" /> Enviar por correo o WhatsApp</Button>
        <Button v-if="canNotes" variant="outline" size="sm" @click="creditOpen = true"><FileMinus2 class="h-4 w-4" /> Nota crédito</Button>
        <Button v-if="canNotes" variant="outline" size="sm" @click="debitOpen = true"><FilePlus2 class="h-4 w-4" /> Nota débito</Button>
      </div>

      <div class="grid items-start gap-6 lg:grid-cols-3">
        <div class="min-w-0 space-y-6 lg:col-span-2">
          <div class="grid gap-4 sm:grid-cols-2">
            <Card v-for="side in [{ t: 'Vendedor', p: doc.seller }, { t: 'Cliente', p: doc.customer }]" :key="side.t" :title="side.t">
              <div v-if="side.p" class="space-y-1 text-sm">
                <p class="font-medium">{{ side.p.name ?? '—' }}</p>
                <p v-if="side.p.tradeName" class="text-fg-muted">{{ side.p.tradeName }}</p>
                <p class="text-fg-muted">{{ idTypeLabel(side.p) }} {{ formatIdNumber(side.p) }}</p>
                <p v-if="side.p.email" class="text-fg-muted">{{ side.p.email }}</p>
                <p v-if="side.p.address" class="text-fg-muted">{{ side.p.address }}{{ side.p.cityCode ? ` · ${daneCityName(side.p.cityCode) ?? side.p.cityCode}` : '' }}</p>
              </div>
              <p v-else class="text-sm text-fg-muted">Consumidor final</p>
            </Card>
          </div>

          <Card title="Detalle" :padded="false">
            <Table caption="Líneas del documento" class="mt-4">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Descripción</th>
                  <th class="text-right">Cant.</th>
                  <th class="hidden text-right sm:table-cell">Precio unit.</th>
                  <th class="hidden md:table-cell">Impuesto</th>
                  <th class="text-right">Base</th>
                  <th class="text-right">Impuesto</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="l in doc.lines" :key="l.lineNumber">
                  <td class="text-fg-muted">{{ l.lineNumber }}</td>
                  <td>
                    <p class="font-medium">{{ l.description }}</p>
                    <p v-if="l.discountGross" class="text-xs text-fg-muted">Descuento {{ formatCents(l.discountGross) }}</p>
                    <p v-if="l.creditedQuantity" class="text-xs text-warning">{{ l.creditedQuantity }} devuelta(s) con nota crédito</p>
                  </td>
                  <td class="text-right tabular-nums">{{ l.quantity }}</td>
                  <td class="hidden text-right tabular-nums sm:table-cell">{{ formatCents(l.unitPriceGross) }}</td>
                  <td class="hidden text-fg-muted md:table-cell">{{ TAX_CODES[l.taxCode]?.label ?? l.taxCode }}</td>
                  <td class="text-right tabular-nums">{{ formatCents(l.base) }}</td>
                  <td class="text-right tabular-nums">{{ formatCents(l.tax) }}</td>
                </tr>
              </tbody>
            </Table>
            <div class="border-t border-border px-5 py-4">
              <EDocTotals
                :line-extension="doc.lineExtension"
                :tax-subtotals="doc.taxSubtotals ?? []"
                :tax-total="doc.taxTotal"
                :payable="doc.payable"
                :withholdings="doc.withholdings ?? []"
                :withholding-total="doc.withholdingTotal"
                :net-after-withholdings="doc.netAfterWithholdings"
              />
            </div>
          </Card>

          <Card v-if="doc.relatedNotes?.length || doc.reference" title="Documentos relacionados" :padded="false">
            <ul class="mt-4 divide-y divide-border border-t border-border">
              <li v-if="doc.reference">
                <RouterLink :to="{ name: 'einvoice', params: { id: doc.reference.id } }" class="flex items-center gap-3 px-5 py-3 hover:bg-muted/40">
                  <span class="flex-1 text-sm">Factura de referencia <span class="font-semibold">{{ docNumber(doc.reference) }}</span></span>
                  <Badge :variant="edocVariant(doc.reference.status)">{{ statusLabel(doc.reference.status) }}</Badge>
                </RouterLink>
              </li>
              <li v-for="n in doc.relatedNotes ?? []" :key="n.id">
                <RouterLink :to="{ name: 'einvoice', params: { id: n.id } }" class="flex items-center gap-3 px-5 py-3 hover:bg-muted/40">
                  <span class="flex-1 text-sm">{{ DOCUMENT_TYPES[n.type]?.label ?? n.type }} <span class="font-semibold">{{ docNumber(n) }}</span> · {{ formatDate(n.issuedAt ?? n.createdAt) }}</span>
                  <Badge :variant="edocVariant(n.status)">{{ statusLabel(n.status) }}</Badge>
                  <span class="w-28 text-right text-sm font-medium tabular-nums">{{ n.type === 'CREDIT_NOTE' ? '−' : '+' }}{{ formatCents(n.payable) }}</span>
                </RouterLink>
              </li>
            </ul>
            <p v-if="doc.balance !== undefined && doc.balance !== null" class="border-t border-border px-5 py-3 text-sm">
              Saldo vigente de la factura: <span class="font-semibold tabular-nums">{{ formatCents(doc.balance) }}</span>
            </p>
          </Card>
        </div>

        <div class="min-w-0 space-y-6">
          <Card title="Datos DIAN">
            <dl class="space-y-3 text-sm">
              <div>
                <dt class="text-xs text-fg-muted">{{ doc.type === 'INVOICE' ? 'CUFE' : 'CUDE' }}</dt>
                <dd v-if="doc.cufe" class="flex items-start gap-1">
                  <code class="min-w-0 flex-1 break-all rounded bg-muted/50 p-1.5 text-[11px]">{{ doc.cufe }}</code>
                  <Button variant="ghost" size="icon-sm" aria-label="Copiar CUFE" @click="copy(doc.cufe, 'CUFE')"><Copy class="h-4 w-4" /></Button>
                </dd>
                <dd v-else class="text-fg-muted">Se asigna al enviar a la DIAN.</dd>
              </div>
              <div v-if="doc.qrData">
                <dt class="text-xs text-fg-muted">Código QR (contenido)</dt>
                <dd>
                  <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/50 p-1.5 text-[11px]">{{ doc.qrData }}</pre>
                  <div class="mt-1 flex gap-2">
                    <Button variant="ghost" size="sm" @click="copy(doc.qrData, 'Contenido del QR')"><Copy class="h-4 w-4" /> Copiar</Button>
                    <Button v-if="qrUrl" variant="link" size="sm" :href="qrUrl" target="_blank" rel="noopener noreferrer">Consultar en la DIAN</Button>
                  </div>
                </dd>
              </div>
              <div class="flex justify-between"><dt class="text-fg-muted">Emisión</dt><dd>{{ formatDateTime(doc.issuedAt ?? doc.createdAt) }}</dd></div>
              <div v-if="doc.dueDate" class="flex justify-between"><dt class="text-fg-muted">Vencimiento</dt><dd>{{ formatDate(doc.dueDate) }}</dd></div>
              <div v-if="doc.paymentMeans" class="flex justify-between"><dt class="text-fg-muted">Forma de pago</dt><dd>{{ PAYMENT_MEANS_LABELS[doc.paymentMeans] ?? doc.paymentMeans }}</dd></div>
              <div v-if="doc.environment" class="flex justify-between"><dt class="text-fg-muted">Ambiente</dt><dd>{{ doc.environment === 'PRODUCCION' ? 'Producción' : 'Habilitación (pruebas)' }}</dd></div>
              <div v-if="doc.orderIds?.length" class="flex justify-between gap-2">
                <dt class="text-fg-muted">Pedidos</dt>
                <dd class="flex flex-wrap justify-end gap-1">
                  <RouterLink v-for="(o, i) in doc.orderIds" :key="o" :to="{ name: 'order', params: { id: o } }" class="text-primary hover:underline">Pedido {{ i + 1 }}</RouterLink>
                </dd>
              </div>
            </dl>
            <p v-if="doc.notes || doc.description" class="mt-3 rounded-lg bg-muted/50 p-2 text-sm">{{ doc.description ?? doc.notes }}</p>
            <p class="mt-3 flex items-center gap-1.5 text-xs text-fg-muted"><Lock class="h-3.5 w-3.5" aria-hidden="true" /> Los documentos emitidos no se editan; se corrigen con notas crédito o débito.</p>
          </Card>

          <Card title="Historial">
            <p v-if="!doc.events?.length" class="text-sm text-fg-muted">Sin eventos todavía.</p>
            <ol v-else class="relative space-y-4 border-l border-border pl-5">
              <li v-for="(ev, i) in doc.events" :key="ev.id ?? i" class="relative">
                <span
                  :class="['absolute -left-[27px] top-0.5 h-3 w-3 rounded-full border-2', ev.status === 'REJECTED' ? 'border-danger bg-danger' : ev.status === 'ACCEPTED' ? 'border-success bg-success' : 'border-primary bg-primary']"
                  aria-hidden="true"
                />
                <p class="text-sm font-medium">{{ ev.status ? statusLabel(ev.status) : (ev.type ?? 'Evento') }}</p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(ev.createdAt) }}</p>
                <p v-if="ev.message" class="text-xs text-fg-muted">{{ ev.message }}</p>
              </li>
            </ol>
          </Card>
        </div>
      </div>
    </div>

    <Dialog v-model:open="sendOpen" title="Enviar factura al cliente" description="Enviamos el PDF y el XML (formato DIAN) al cliente." size="sm">
      <div class="space-y-4">
        <FormField label="Correo" for="send-email" optional><Input id="send-email" v-model="send.email" type="email" maxlength="200" data-autofocus /></FormField>
        <Switch id="send-chat" v-model="send.chat" label="Enviar también por WhatsApp" description="Usa el número del cliente y tu canal de WhatsApp conectado." />
      </div>
      <template #footer>
        <Button variant="outline" @click="sendOpen = false">Cancelar</Button>
        <Button :loading="busy === 'send'" @click="doSend"><Send class="h-4 w-4" /> Enviar</Button>
      </template>
    </Dialog>
    <CreditNoteDialog v-if="doc && canNotes" v-model:open="creditOpen" :invoice="doc" @created="onNote" />
    <DebitNoteDialog v-if="doc && canNotes" v-model:open="debitOpen" :invoice="doc" @created="onNote" />
  </div>
</template>
