<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { Ban, Check, Copy, CopyPlus, Download, ExternalLink, Mail, MessageCircle, Receipt, Store, Truck, User, X } from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { downloadFile } from '@/lib/download';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { QUOTE_STATUS_LABELS, quoteActions, quoteStatusVariant, quotesApi, type PriceChange, type QuoteShare, type SalesQuote, type WhatsappResult } from './quotes';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const canSell = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const quote = ref<SalesQuote | null>(null);
const busy = ref<string | null>(null);

async function load() {
  try {
    quote.value = await quotesApi.get(route.params.id as string);
  } catch (e) {
    notifyError(e, 'No pudimos cargar la cotización');
  }
}
onMounted(load);
watch(
  () => route.params.id,
  (v) => {
    waResult.value = null;
    if (v) void load();
  },
);

const actions = computed(() => (quote.value ? quoteActions(quote.value.status) : null));

async function run<T>(key: string, fn: () => Promise<T>, errorTitle: string): Promise<T | undefined> {
  busy.value = key;
  try {
    return await fn();
  } catch (e) {
    notifyError(e, errorTitle);
    return undefined;
  } finally {
    busy.value = null;
  }
}

async function downloadPdf() {
  await run('pdf', () => downloadFile(`/quotes/${quote.value!.id}/pdf`, `cotizacion-${quote.value!.number}.pdf`), 'No se pudo generar el PDF');
}

// ── Correo ──
const emailOpen = ref(false);
const email = ref('');
const emailMessage = ref('');
function openEmail() {
  email.value = quote.value?.customer?.email ?? '';
  emailMessage.value = '';
  emailOpen.value = true;
}
async function sendEmail() {
  const to = email.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return toast.error('Escribe un correo válido');
  const r = await run('email', () => quotesApi.sendEmail(quote.value!.id, { email: to, message: emailMessage.value.trim() || undefined }), 'No se pudo enviar el correo');
  if (!r) return;
  quote.value = r.quote;
  emailOpen.value = false;
  toast.success('Cotización enviada', `Le llegará a ${r.to} con el PDF adjunto.`);
}

// ── WhatsApp ──
const waResult = ref<Extract<WhatsappResult, { sent: false }> | null>(null);
async function sendWhatsapp() {
  const r = await run('wa', () => quotesApi.sendWhatsapp(quote.value!.id), 'No se pudo enviar por WhatsApp');
  if (!r) return;
  quote.value = r.quote;
  if (r.sent) {
    waResult.value = null;
    toast.success('Cotización enviada por WhatsApp', 'Quedó en la conversación del cliente en el Chat Center.');
  } else waResult.value = r;
}

// ── Compartir ──
async function copyText(share?: QuoteShare) {
  const s = share ?? (await run('share', () => quotesApi.share(quote.value!.id), 'No se pudo crear el enlace'));
  if (!s) return;
  try {
    await navigator.clipboard.writeText(s.text);
    toast.success('Texto y enlace copiados', 'Pégalos en WhatsApp, Messenger o donde quieras.');
  } catch {
    toast.error('No pudimos copiar automáticamente', s.link);
  }
}
async function openWhatsappWeb(share?: QuoteShare) {
  const s = share ?? (await run('share', () => quotesApi.share(quote.value!.id), 'No se pudo crear el enlace'));
  if (s) window.open(s.waLink, '_blank', 'noopener');
}

// ── Estados ──
async function setStatus(status: 'ACCEPTED' | 'REJECTED') {
  const r = await run(status, () => quotesApi.setStatus(quote.value!.id, status), 'No se pudo cambiar el estado');
  if (!r) return;
  quote.value = r;
  toast.success(status === 'ACCEPTED' ? '¡El cliente aceptó!' : 'Marcada como rechazada', status === 'ACCEPTED' ? 'Ahora conviértela en pedido para apartar los productos.' : undefined);
}
async function voidQuote() {
  if (!(await confirm({ title: `¿Anular la cotización No. ${quote.value?.number}?`, description: 'Ya no se podrá enviar ni convertir en pedido. Puedes duplicarla si la necesitas de nuevo.', confirmLabel: 'Anular', danger: true }))) return;
  const r = await run('void', () => quotesApi.void(quote.value!.id), 'No se pudo anular');
  if (r) {
    quote.value = r;
    toast.success('Cotización anulada');
  }
}
async function duplicate() {
  const r = await run('dup', () => quotesApi.duplicate(quote.value!.id), 'No se pudo duplicar');
  if (!r) return;
  toast.success(`Cotización No. ${r.number} creada`, 'Con los mismos productos, precios de hoy y vigencia nueva.');
  await router.push({ name: 'quote', params: { id: r.id } });
}

// ── Convertir en pedido ──
const priceChange = ref<{ message: string; changes: PriceChange[]; before: number; after: number } | null>(null);
async function convert(acceptNewPrices = false) {
  if (!acceptNewPrices && !(await confirm({ title: 'Convertir en pedido', description: 'Creamos un pedido pendiente con estos productos y apartamos el inventario. Lo confirmas desde el pedido.', confirmLabel: 'Crear pedido' }))) return;
  busy.value = 'convert';
  try {
    const r = await quotesApi.convert(quote.value!.id, acceptNewPrices);
    priceChange.value = null;
    toast.success(r.replayed ? `Esta cotización ya era el pedido #${r.order.number}` : `Pedido #${r.order.number} creado`);
    await router.push({ name: 'order', params: { id: r.order.id } });
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'QUOTE_PRICES_CHANGED' && err.details) {
      const d = err.details as { changes: PriceChange[]; before: number; after: number };
      priceChange.value = { message: err.messages[0] ?? '', changes: d.changes ?? [], before: d.before, after: d.after };
    } else notifyError(e, 'No se pudo crear el pedido');
  } finally {
    busy.value = null;
  }
}

const timeline = computed(() => {
  const q = quote.value;
  if (!q) return [];
  return [
    { at: q.createdAt, label: 'Creada' },
    { at: q.sentAt, label: q.sentVia === 'EMAIL' ? 'Enviada por correo' : q.sentVia === 'WHATSAPP' ? 'Enviada por WhatsApp' : 'Enviada' },
    { at: q.acceptedAt, label: 'El cliente aceptó' },
    { at: q.rejectedAt, label: 'El cliente rechazó' },
    { at: q.convertedAt, label: 'Convertida en pedido' },
    { at: q.voidedAt, label: 'Anulada' },
  ].filter((x): x is { at: string; label: string } => !!x.at);
});
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader :title="quote ? `Cotización No. ${quote.number}` : 'Cotización'" :back="{ name: 'quotes' }" back-label="Cotizaciones">
      <template v-if="quote" #actions>
        <Badge :variant="quoteStatusVariant(quote.status)" dot class="px-3 py-1 text-sm">{{ QUOTE_STATUS_LABELS[quote.status] }}</Badge>
        <Button variant="outline" size="sm" :loading="busy === 'pdf'" @click="downloadPdf"><Download class="h-4 w-4" /> Descargar PDF</Button>
        <Button v-if="canSell" variant="outline" size="sm" :loading="busy === 'dup'" @click="duplicate"><CopyPlus class="h-4 w-4" /> Duplicar</Button>
      </template>
    </PageHeader>

    <div v-if="!quote" class="grid gap-4 lg:grid-cols-3"><Skeleton class="h-64 lg:col-span-2" /><Skeleton class="h-64" /></div>
    <div v-else class="grid items-start gap-6 lg:grid-cols-3">
      <div class="min-w-0 space-y-6 lg:col-span-2">
        <Alert v-if="quote.order" variant="success" title="Esta cotización ya es un pedido">
          <RouterLink :to="{ name: 'order', params: { id: quote.order.id } }" class="font-medium underline">Ver el pedido #{{ quote.order.number }}</RouterLink>
        </Alert>
        <Alert v-else-if="quote.status === 'EXPIRED'" variant="warning" title="Esta cotización venció">
          Venció el {{ formatDate(quote.validUntil) }}. Duplícala para actualizar precios y darle una vigencia nueva.
        </Alert>
        <Alert v-else-if="quote.status === 'VOIDED'" variant="danger" title="Cotización anulada">No se puede enviar ni convertir. Si la necesitas, duplícala.</Alert>

        <Card v-if="canSell && actions && (actions.send || actions.convert)" title="¿Qué quieres hacer?">
          <div class="space-y-4">
            <div v-if="actions.send">
              <p class="mb-2 text-sm text-fg-muted">Enviar al cliente</p>
              <div class="grid gap-2 sm:grid-cols-3">
                <Button variant="outline" :loading="busy === 'wa'" @click="sendWhatsapp"><MessageCircle class="h-4 w-4" /> Por WhatsApp</Button>
                <Button variant="outline" @click="openEmail"><Mail class="h-4 w-4" /> Por correo</Button>
                <Button variant="ghost" :loading="busy === 'share'" @click="copyText()"><Copy class="h-4 w-4" /> Copiar enlace</Button>
              </div>
              <Alert v-if="waResult" variant="warning" class="mt-3" title="No se envió por WhatsApp">
                <p>{{ waResult.message }}</p>
                <div class="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" @click="openWhatsappWeb(waResult.share)"><ExternalLink class="h-4 w-4" /> Abrir en mi WhatsApp</Button>
                  <Button size="sm" variant="outline" @click="copyText(waResult.share)"><Copy class="h-4 w-4" /> Copiar texto y enlace</Button>
                  <Button size="sm" variant="outline" @click="openEmail"><Mail class="h-4 w-4" /> Enviar por correo</Button>
                  <Button v-if="waResult.conversationId" size="sm" variant="ghost" :to="{ name: 'chat-conversation', params: { id: waResult.conversationId } }"><MessageCircle class="h-4 w-4" /> Ir al chat</Button>
                </div>
              </Alert>
            </div>
            <div v-if="actions.convert || actions.accept || actions.reject" class="border-t border-border pt-4">
              <p class="mb-2 text-sm text-fg-muted">¿Qué respondió el cliente?</p>
              <div class="flex flex-wrap gap-2">
                <Button v-if="actions.convert" :loading="busy === 'convert'" @click="convert()"><Receipt class="h-4 w-4" /> Convertir en pedido</Button>
                <Button v-if="actions.accept && quote.status !== 'ACCEPTED'" variant="outline" :loading="busy === 'ACCEPTED'" @click="setStatus('ACCEPTED')"><Check class="h-4 w-4" /> Aceptó</Button>
                <Button v-if="actions.reject" variant="outline" :loading="busy === 'REJECTED'" @click="setStatus('REJECTED')"><X class="h-4 w-4" /> No la aceptó</Button>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Productos" :padded="false">
          <ul class="divide-y divide-border">
            <li v-for="i in quote.items" :key="i.id" class="flex items-start gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-fg">{{ i.productName }}<span v-if="i.variantTitle !== 'Única'" class="text-fg-muted"> · {{ i.variantTitle }}</span></p>
                <p class="text-xs text-fg-muted">{{ i.quantity }} × {{ i.saleUnitName }} a {{ formatCOP(i.unitPrice) }}{{ i.taxRate ? ` · IVA ${i.taxRate}%` : '' }}</p>
              </div>
              <span class="text-sm font-medium tabular-nums">{{ formatCOP(i.total) }}</span>
            </li>
          </ul>
          <dl class="space-y-1.5 border-t border-border p-4 text-sm">
            <div class="flex justify-between"><dt class="text-fg-muted">Subtotal</dt><dd class="tabular-nums">{{ formatCOP(quote.subtotal) }}</dd></div>
            <div v-if="quote.deliveryCost" class="flex justify-between"><dt class="text-fg-muted">Domicilio</dt><dd class="tabular-nums">{{ formatCOP(quote.deliveryCost) }}</dd></div>
            <div v-if="quote.taxTotal" class="flex justify-between text-xs"><dt class="text-fg-muted">IVA incluido</dt><dd class="tabular-nums text-fg-muted">{{ formatCOP(quote.taxTotal) }}</dd></div>
            <div class="flex justify-between border-t border-border pt-2 text-lg font-semibold"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(quote.total) }}</dd></div>
          </dl>
        </Card>

        <Card v-if="quote.notes || quote.terms" title="Notas y condiciones">
          <p v-if="quote.notes" class="whitespace-pre-line text-sm">{{ quote.notes }}</p>
          <p v-if="quote.terms" class="mt-2 whitespace-pre-line text-sm text-fg-muted">{{ quote.terms }}</p>
        </Card>
      </div>

      <div class="min-w-0 space-y-4">
        <Card title="Cliente">
          <div v-if="quote.customer" class="space-y-1 text-sm">
            <p class="flex items-center gap-2 font-medium"><User class="h-4 w-4 text-fg-muted" aria-hidden="true" />{{ quote.customer.name }}</p>
            <p class="text-fg-muted">{{ quote.customer.phone }}</p>
            <p v-if="quote.customer.email" class="text-fg-muted">{{ quote.customer.email }}</p>
            <RouterLink :to="{ name: 'customer', params: { id: quote.customer.id } }" class="text-xs text-primary hover:underline">Ver cliente</RouterLink>
          </div>
          <p class="mt-3 flex items-center gap-2 text-sm text-fg-muted">
            <component :is="quote.deliveryType === 'DELIVERY' ? Truck : Store" class="h-4 w-4" aria-hidden="true" />
            {{ quote.deliveryType === 'DELIVERY' ? `Domicilio: ${quote.address ?? ''}${quote.neighborhood ? `, ${quote.neighborhood}` : ''}` : 'Recoge en tienda' }}
          </p>
        </Card>
        <Card title="Vigencia">
          <p class="text-sm">Válida hasta el <span class="font-semibold">{{ formatDate(quote.validUntil) }}</span></p>
          <p class="mt-1 text-xs text-fg-muted">Después de esa fecha queda vencida sola y ya no se puede convertir en pedido.</p>
        </Card>
        <Card title="Historial">
          <ol class="space-y-2 text-sm">
            <li v-for="t in timeline" :key="t.label" class="flex justify-between gap-3"><span>{{ t.label }}</span><span class="text-xs text-fg-muted">{{ formatDateTime(t.at) }}</span></li>
          </ol>
        </Card>
        <Button v-if="canSell && actions?.void" variant="ghost" class="w-full text-danger" :loading="busy === 'void'" @click="voidQuote"><Ban class="h-4 w-4" /> Anular cotización</Button>
      </div>
    </div>

    <Dialog v-model:open="emailOpen" title="Enviar por correo" size="sm">
      <div class="space-y-4">
        <FormField label="Correo del cliente" for="q-email" :hint="quote?.customer && !quote.customer.email ? 'Lo guardaremos en el cliente para la próxima vez.' : undefined">
          <Input id="q-email" v-model="email" type="email" inputmode="email" maxlength="120" placeholder="cliente@correo.com" data-autofocus />
        </FormField>
        <FormField label="Mensaje" for="q-msg" optional hint="Si lo dejas vacío, enviamos un saludo corto.">
          <Textarea id="q-msg" v-model="emailMessage" :rows="3" maxlength="500" />
        </FormField>
        <p class="text-xs text-fg-muted">Va con tu logo y tus datos, y la cotización adjunta en PDF.</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="emailOpen = false">Cancelar</Button>
        <Button :loading="busy === 'email'" @click="sendEmail"><Mail class="h-4 w-4" /> Enviar</Button>
      </template>
    </Dialog>

    <Dialog :open="!!priceChange" title="Los precios cambiaron" size="sm" @update:open="!$event && (priceChange = null)">
      <template v-if="priceChange">
        <p class="text-sm">Desde que hiciste la cotización cambiaron algunos precios. El pedido se crea con los precios de hoy.</p>
        <ul class="mt-3 divide-y divide-border rounded-xl border border-border text-sm">
          <li v-for="c in priceChange.changes" :key="`${c.productName}-${c.saleUnitName}`" class="flex justify-between gap-3 px-3 py-2">
            <span>{{ c.productName }}<span v-if="c.variantTitle !== 'Única'" class="text-fg-muted"> · {{ c.variantTitle }}</span> ({{ c.saleUnitName }})</span>
            <span class="whitespace-nowrap tabular-nums"><s class="text-fg-muted">{{ formatCOP(c.before) }}</s> → {{ formatCOP(c.after) }}</span>
          </li>
        </ul>
        <p class="mt-3 text-sm">Total: <s class="text-fg-muted">{{ formatCOP(priceChange.before) }}</s> → <span class="font-semibold">{{ formatCOP(priceChange.after) }}</span></p>
        <p class="mt-2 text-xs text-fg-muted">Si prefieres mandarle al cliente los precios nuevos primero, duplica la cotización y envíala.</p>
      </template>
      <template #footer>
        <Button variant="outline" @click="priceChange = null">Volver</Button>
        <Button :loading="busy === 'convert'" @click="convert(true)">Crear pedido con precios de hoy</Button>
      </template>
    </Dialog>
  </div>
</template>
