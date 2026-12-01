<script setup lang="ts">
import { EDOC_STATUS_LABELS, formatCOP, formatDateTime, ORDER_STATUS_LABELS, ORDER_TRANSITIONS, PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type OrderStatus, type PaymentMethodCode } from '@vendeya/shared';
import { Check, ExternalLink, FileCheck2, FileText, MapPin, MessageCircle, Phone, Plus, Repeat, Sparkles, Store, Truck, User, X } from 'lucide-vue-next';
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
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { openFile } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { useRealtime } from '@/stores/realtime';
import { toast } from '@/stores/toast';
import { aiApi, type ReceiptResult } from '@/modules/ai/api';
import { edocVariant } from '@/modules/einvoicing/api';
import { useEInvoicingStore } from '@/modules/einvoicing/store';
import { CHANNEL_LABELS, ordersApi, PAYMENT_ROW_LABELS, PAYMENT_STATUS_LABELS, statusVariant, type Order, type OrderPayment } from './api';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const locations = useLocationsStore();
void locations.ensure();
const order = ref<Order | null>(null);
const busy = ref(false);
const canSell = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const canMove = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT', 'WAREHOUSE'));
const einv = useEInvoicingStore();
const canInvoice = computed(() => einv.canEmit && !!order.value && !order.value.invoiceId && order.value.status !== 'CANCELLED' && order.value.status !== 'DRAFT');

async function load() {
  try {
    order.value = await ordersApi.get(route.params.id as string);
  } catch (e) {
    notifyError(e, 'No pudimos cargar el pedido');
  }
}
onMounted(load);
watch(() => route.params.id, (v) => v && load());
useRealtime('order.status', (p) => p.orderId === order.value?.id && void load());
useRealtime('payment.created', (p) => p.orderId === order.value?.id && void load());

const next = computed(() => (order.value ? ORDER_TRANSITIONS[order.value.status] : []));
const ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  PENDING: 'Marcar pendiente',
  CONFIRMED: 'Confirmar pedido',
  PREPARING: 'Empezar preparación',
  READY: 'Marcar listo',
  SHIPPED: 'Despachar',
  DELIVERED: 'Marcar entregado',
  CANCELLED: 'Cancelar',
  RETURNED: 'Registrar devolución',
};

const transitionTo = ref<OrderStatus | null>(null);
const note = ref('');
async function move(to: OrderStatus) {
  if (to === 'CANCELLED' || to === 'RETURNED') {
    transitionTo.value = to;
    note.value = '';
    return;
  }
  await doMove(to);
}
async function doMove(to: OrderStatus, n?: string) {
  busy.value = true;
  try {
    order.value = await ordersApi.transition(order.value!.id, to, n?.trim() || undefined);
    transitionTo.value = null;
    toast.success(`Pedido ${ORDER_STATUS_LABELS[to].toLowerCase()}`);
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo cambiar el estado');
  } finally {
    busy.value = false;
  }
}

// Pagos
const payOpen = ref(false);
const pay = ref<{ method: PaymentMethodCode; amount: number | null; reference: string; proof: File | null }>({ method: 'NEQUI', amount: null, reference: '', proof: null });
function openPay() {
  pay.value = { method: (order.value?.paymentMethod as PaymentMethodCode) ?? 'NEQUI', amount: order.value?.balance || order.value?.total || null, reference: '', proof: null };
  payOpen.value = true;
}
async function savePayment() {
  if (!pay.value.amount || pay.value.amount < 1) return toast.error('Escribe el valor del pago');
  if (pay.value.proof && pay.value.proof.size > 5 * 1024 * 1024) return toast.error('El comprobante supera 5 MB');
  busy.value = true;
  try {
    await ordersApi.addPayment(order.value!.id, { method: pay.value.method, amount: Number(pay.value.amount), reference: pay.value.reference.trim() || undefined }, pay.value.proof);
    payOpen.value = false;
    toast.success('Pago registrado', 'Confírmalo cuando verifiques que llegó.');
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo registrar el pago');
  } finally {
    busy.value = false;
  }
}
async function decidePayment(p: OrderPayment, ok: boolean) {
  if (!ok && !(await confirm({ title: '¿Rechazar este pago?', description: 'Úsalo si el dinero no llegó o el comprobante no es válido.', confirmLabel: 'Rechazar', danger: true }))) return;
  try {
    await (ok ? ordersApi.confirmPayment(p.id) : ordersApi.rejectPayment(p.id));
    toast.success(ok ? 'Pago confirmado' : 'Pago rechazado');
    await load();
  } catch (e) {
    notifyError(e);
  }
}
const proof = ref<{ url: string } | null>(null);
async function viewProof(p: OrderPayment) {
  try {
    proof.value = await ordersApi.proofUrl(p.id);
  } catch (e) {
    notifyError(e, 'No se pudo abrir el comprobante');
  }
}

// Lectura de comprobante con IA (plan Distribuidor)
const reading = ref<string | null>(null);
const aiResult = ref<Record<string, ReceiptResult>>({});
async function readReceipt(p: OrderPayment) {
  reading.value = p.id;
  try {
    aiResult.value = { ...aiResult.value, [p.id]: await aiApi.receipt(p.id) };
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo leer el comprobante');
  } finally {
    reading.value = null;
  }
}

async function receipt() {
  try {
    await openFile(`/orders/${order.value!.id}/receipt.pdf`);
  } catch (e) {
    notifyError(e, 'No se pudo generar el recibo');
  }
}
async function repeat() {
  if (!(await confirm({ title: `¿Repetir el pedido #${order.value?.number}?`, description: 'Creamos un pedido nuevo con los mismos productos y precios actuales.', confirmLabel: 'Repetir' }))) return;
  try {
    const o = await ordersApi.repeat(order.value!.id);
    toast.success(`Pedido #${o.number} creado`);
    await router.push({ name: 'order', params: { id: o.id } });
  } catch (e) {
    notifyError(e, 'No se pudo repetir el pedido');
  }
}

const waLink = computed(() => {
  const phone = order.value?.customer?.phone?.replace(/\D/g, '');
  return phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Hola, te escribimos por tu pedido #${order.value?.number}`)}` : null;
});
const methodOptions = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const steps: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED'];
const reached = (s: OrderStatus) => order.value?.history.some((h) => h.toStatus === s) || order.value?.status === s;
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader :title="order ? `Pedido #${order.number}` : 'Pedido'" :back="{ name: 'orders' }" back-label="Pedidos">
      <template v-if="order" #actions>
        <Badge :variant="statusVariant(order.status)" dot class="px-3 py-1 text-sm">{{ ORDER_STATUS_LABELS[order.status] }}</Badge>
        <Button v-if="einv.enabled && order.invoiceId" variant="outline" size="sm" :to="{ name: 'einvoice', params: { id: order.invoiceId } }">
          <FileCheck2 class="h-4 w-4" /> Ver factura
          <Badge v-if="order.invoiceStatus" :variant="edocVariant(order.invoiceStatus)" class="ml-1">{{ EDOC_STATUS_LABELS[order.invoiceStatus] }}</Badge>
        </Button>
        <Button v-else-if="canInvoice" size="sm" :to="{ name: 'einvoice-new', query: { orderIds: order.id } }"><FileCheck2 class="h-4 w-4" /> Facturar</Button>
        <Button variant="outline" size="sm" @click="receipt"><FileText class="h-4 w-4" /> Recibo PDF</Button>
        <Button v-if="canSell" variant="outline" size="sm" @click="repeat"><Repeat class="h-4 w-4" /> Repetir</Button>
      </template>
    </PageHeader>

    <div v-if="!order" class="grid gap-4 lg:grid-cols-3"><Skeleton class="h-64 lg:col-span-2" /><Skeleton class="h-64" /></div>
    <div v-else class="grid items-start gap-6 lg:grid-cols-3">
      <div class="min-w-0 space-y-6 lg:col-span-2">
        <Card v-if="next.length && canMove" :padded="true">
          <div class="flex flex-wrap items-center gap-2">
            <p class="mr-auto text-sm text-fg-muted">Siguiente paso</p>
            <Button
              v-for="s in next"
              :key="s"
              :variant="s === 'CANCELLED' || s === 'RETURNED' ? 'outline' : 'primary'"
              size="sm"
              :loading="busy && transitionTo === null"
              :disabled="busy"
              @click="move(s)"
            >
              <X v-if="s === 'CANCELLED'" class="h-4 w-4" /><Check v-else-if="s !== 'RETURNED'" class="h-4 w-4" />{{ ACTION_LABELS[s] }}
            </Button>
          </div>
          <Alert v-if="order.status === 'PENDING' && order.reservationExpiresAt" variant="warning" class="mt-3">
            Productos reservados hasta {{ formatDateTime(order.reservationExpiresAt) }}. Si no se confirma, la reserva se libera sola.
          </Alert>
        </Card>

        <Card title="Productos" :padded="false">
          <ul class="mt-4 divide-y divide-border border-t border-border">
            <li v-for="it in order.items" :key="it.id" class="flex items-start gap-3 px-5 py-3">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold tabular-nums">{{ it.quantity }}</span>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-fg">{{ it.productName }}<span v-if="it.variantTitle !== 'Única'" class="text-fg-muted"> · {{ it.variantTitle }}</span></p>
                <p class="text-xs text-fg-muted">{{ it.saleUnitName }}{{ it.factor > 1 ? ` (x${it.factor})` : '' }} · {{ formatCOP(it.unitPrice) }} c/u{{ it.taxRate ? ` · IVA ${it.taxRate}% incl.` : '' }}</p>
              </div>
              <p class="text-sm font-medium tabular-nums">{{ formatCOP(it.total) }}</p>
            </li>
          </ul>
          <dl class="space-y-1.5 border-t border-border px-5 py-4 text-sm">
            <div class="flex justify-between"><dt class="text-fg-muted">Subtotal</dt><dd class="tabular-nums">{{ formatCOP(order.subtotal) }}</dd></div>
            <div v-if="order.discountTotal" class="flex justify-between"><dt class="text-fg-muted">Descuentos</dt><dd class="tabular-nums">−{{ formatCOP(order.discountTotal) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fg-muted">Domicilio</dt><dd class="tabular-nums">{{ order.deliveryCost ? formatCOP(order.deliveryCost) : 'Gratis' }}</dd></div>
            <div v-if="order.taxTotal" class="flex justify-between text-xs"><dt class="text-fg-muted">IVA incluido</dt><dd class="tabular-nums text-fg-muted">{{ formatCOP(order.taxTotal) }}</dd></div>
            <div class="flex justify-between border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(order.total) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fg-muted">Pagado</dt><dd class="tabular-nums text-success">{{ formatCOP(order.paidTotal) }}</dd></div>
            <div v-if="order.balance > 0" class="flex justify-between font-medium"><dt>Saldo</dt><dd class="tabular-nums text-danger">{{ formatCOP(order.balance) }}</dd></div>
          </dl>
        </Card>

        <Card title="Pagos" :padded="false">
          <template #actions>
            <Badge :variant="order.paymentStatus === 'PAID' ? 'success' : 'outline'">{{ PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus }}</Badge>
            <Button v-if="canSell && order.status !== 'CANCELLED'" size="sm" variant="outline" @click="openPay"><Plus class="h-4 w-4" /> Registrar pago</Button>
          </template>
          <p v-if="!order.payments.length" class="px-5 py-6 text-sm text-fg-muted">Aún no hay pagos. Método elegido: {{ order.paymentMethod ? PAYMENT_METHOD_LABELS[order.paymentMethod] : 'sin definir' }}.</p>
          <ul v-else class="mt-4 divide-y divide-border border-t border-border">
            <li v-for="p in order.payments" :key="p.id" class="flex flex-wrap items-center gap-3 px-5 py-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-fg">{{ formatCOP(p.amount) }} · {{ PAYMENT_METHOD_LABELS[p.method] }}</p>
                <p class="text-xs text-fg-muted">{{ formatDateTime(p.createdAt) }}{{ p.reference ? ` · ${p.reference}` : '' }}</p>
              </div>
              <Button v-if="p.proofKey" variant="ghost" size="sm" @click="viewProof(p)"><ExternalLink class="h-4 w-4" /> Comprobante</Button>
              <Button v-if="p.proofKey && auth.can('ai') && canSell" variant="ghost" size="sm" :loading="reading === p.id" @click="readReceipt(p)"><Sparkles class="h-4 w-4" /> Leer con IA</Button>
              <p v-if="aiResult[p.id]" :class="['w-full rounded-lg p-2 text-xs', aiResult[p.id]!.result === 'CONFIRMED' ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning']">
                IA: {{ aiResult[p.id]!.reason }}{{ aiResult[p.id]!.extracted.reference ? ` · ref. ${aiResult[p.id]!.extracted.reference}` : '' }}{{ aiResult[p.id]!.extracted.bank ? ` · ${aiResult[p.id]!.extracted.bank}` : '' }} (confianza {{ Math.round(aiResult[p.id]!.extracted.confidence * 100) }}%). {{ aiResult[p.id]!.result === 'CONFIRMED' ? 'Pago confirmado automáticamente.' : 'Quedó en revisión: confírmalo tú.' }}
              </p>
              <Badge :variant="p.status === 'CONFIRMED' ? 'success' : p.status === 'REJECTED' ? 'danger' : 'warning'">{{ PAYMENT_ROW_LABELS[p.status] }}</Badge>
              <template v-if="canSell && (p.status === 'PENDING' || p.status === 'REVIEW')">
                <Button size="sm" @click="decidePayment(p, true)"><Check class="h-4 w-4" /> Confirmar</Button>
                <Button size="sm" variant="ghost" @click="decidePayment(p, false)">Rechazar</Button>
              </template>
            </li>
          </ul>
        </Card>
      </div>

      <div class="min-w-0 space-y-6">
        <Card title="Cliente">
          <div v-if="order.customer" class="space-y-2 text-sm">
            <p class="flex items-center gap-2 font-medium"><User class="h-4 w-4 text-fg-muted" aria-hidden="true" />{{ order.customer.name }}</p>
            <p class="flex items-center gap-2 text-fg-muted"><Phone class="h-4 w-4" aria-hidden="true" />{{ order.customer.phone }}</p>
            <div class="flex flex-wrap gap-2 pt-2">
              <Button size="sm" variant="outline" :to="{ name: 'customer', params: { id: order.customer.id } }">Ver ficha</Button>
              <Button v-if="waLink" size="sm" variant="outline" :href="waLink" target="_blank"><MessageCircle class="h-4 w-4" /> WhatsApp</Button>
              <Button v-if="order.conversationId" size="sm" variant="outline" :to="{ name: 'chat-conversation', params: { id: order.conversationId } }">Ver chat</Button>
            </div>
          </div>
          <p v-else class="text-sm text-fg-muted">Venta sin cliente registrado.</p>
        </Card>
        <Card title="Entrega">
          <div class="space-y-2 text-sm">
            <p class="flex items-center gap-2 font-medium">
              <Truck v-if="order.deliveryType === 'DELIVERY'" class="h-4 w-4 text-fg-muted" aria-hidden="true" /><Store v-else class="h-4 w-4 text-fg-muted" aria-hidden="true" />
              {{ order.deliveryType === 'DELIVERY' ? 'Domicilio' : 'Recoge en tienda' }}
            </p>
            <p v-if="order.address" class="flex items-start gap-2 text-fg-muted"><MapPin class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{{ order.address }}{{ order.neighborhood ? `, ${order.neighborhood}` : '' }}</p>
            <p class="text-fg-muted">Sede: {{ locations.name(order.locationId) }}</p>
            <p v-if="order.scheduledFor" class="text-fg-muted">Programado: {{ formatDateTime(order.scheduledFor) }}</p>
            <p class="text-fg-muted">Canal: {{ CHANNEL_LABELS[order.channel] }}</p>
            <p v-if="order.notes" class="rounded-lg bg-muted/50 p-2 text-fg">“{{ order.notes }}”</p>
          </div>
        </Card>
        <Card title="Historial">
          <ol class="relative space-y-4 border-l border-border pl-5">
            <li v-for="s in steps.filter((x) => reached(x) || order!.status === 'CANCELLED' ? reached(x) : true)" :key="s" class="relative">
              <span :class="cn('absolute -left-[27px] top-0.5 h-3 w-3 rounded-full border-2', reached(s) ? 'border-primary bg-primary' : 'border-border bg-surface')" aria-hidden="true" />
              <p :class="cn('text-sm', reached(s) ? 'font-medium text-fg' : 'text-fg-muted')">{{ ORDER_STATUS_LABELS[s] }}</p>
              <p v-for="h in order.history.filter((x) => x.toStatus === s)" :key="h.id" class="text-xs text-fg-muted">{{ formatDateTime(h.createdAt) }}{{ h.note ? ` · ${h.note}` : '' }}</p>
            </li>
            <li v-for="h in order.history.filter((x) => x.toStatus === 'CANCELLED' || x.toStatus === 'RETURNED')" :key="h.id" class="relative">
              <span class="absolute -left-[27px] top-0.5 h-3 w-3 rounded-full border-2 border-danger bg-danger" aria-hidden="true" />
              <p class="text-sm font-medium text-danger">{{ ORDER_STATUS_LABELS[h.toStatus] }}</p>
              <p class="text-xs text-fg-muted">{{ formatDateTime(h.createdAt) }}{{ h.note ? ` · ${h.note}` : '' }}</p>
            </li>
          </ol>
        </Card>
      </div>
    </div>

    <Dialog :open="!!transitionTo" :title="transitionTo === 'CANCELLED' ? 'Cancelar pedido' : 'Registrar devolución'" size="sm" @update:open="!$event && (transitionTo = null)">
      <p class="mb-3 text-sm text-fg-muted">{{ transitionTo === 'CANCELLED' ? 'Liberaremos las reservas o reingresaremos el stock descontado.' : 'Reingresaremos los productos al inventario.' }}</p>
      <FormField label="Motivo" for="tr-note" optional><Textarea id="tr-note" v-model="note" :rows="2" maxlength="300" data-autofocus /></FormField>
      <template #footer>
        <Button variant="outline" @click="transitionTo = null">Volver</Button>
        <Button variant="danger" :loading="busy" @click="doMove(transitionTo!, note)">{{ transitionTo === 'CANCELLED' ? 'Cancelar pedido' : 'Registrar devolución' }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="payOpen" title="Registrar pago" size="sm">
      <div class="space-y-4">
        <FormField label="Método" for="pay-m"><Select id="pay-m" v-model="pay.method" :options="methodOptions" /></FormField>
        <FormField label="Valor" for="pay-a" :hint="pay.amount ? formatCOP(pay.amount) : undefined"><Input id="pay-a" v-model="pay.amount" type="number" min="1" prefix="$" /></FormField>
        <FormField label="Referencia" for="pay-r" optional><Input id="pay-r" v-model="pay.reference" maxlength="80" placeholder="N.º de transacción" /></FormField>
        <FormField label="Foto del comprobante" for="pay-p" optional hint="JPG, PNG o WebP hasta 5 MB. Se guarda en almacenamiento privado.">
          <input id="pay-p" type="file" accept="image/jpeg,image/png,image/webp" class="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-medium" @change="pay.proof = ($event.target as HTMLInputElement).files?.[0] ?? null" />
        </FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="payOpen = false">Cancelar</Button>
        <Button :loading="busy" @click="savePayment">Registrar pago</Button>
      </template>
    </Dialog>

    <Dialog :open="!!proof" title="Comprobante de pago" size="lg" @update:open="!$event && (proof = null)">
      <img v-if="proof" :src="proof.url" alt="Comprobante de pago" class="mx-auto max-h-[70vh] rounded-lg" />
      <p class="mt-2 text-center text-xs text-fg-muted">Enlace temporal (5 minutos).</p>
    </Dialog>
  </div>
</template>
