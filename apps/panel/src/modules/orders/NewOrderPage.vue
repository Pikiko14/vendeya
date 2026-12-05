<script setup lang="ts">
import { formatCOP, PAYMENT_METHOD_LABELS, type OrderChannel, type PaymentMethodCode } from '@vendeya/shared';
import { AlertTriangle, Minus, Plus, Search, Store, Trash2, Truck, UserPlus, X } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { idempotencyKey } from '@/lib/download';
import { notifyError } from '@/lib/notify';
import type { DeliveryZone, PaymentMethod } from '@/lib/types';
import { cn, debounce } from '@/lib/utils';
import { customersApi, type CustomerListItem } from '@/modules/customers/api';
import { productsApi, type SaleUnit } from '@/modules/products/api';
import { merchantApi, zonesApi } from '@/modules/settings/api';
import { useLocationsStore } from '@/stores/locations';
import { useDraftsStore } from '@/stores/drafts';
import { chatApi } from '@/modules/chat/api';
import { toast } from '@/stores/toast';
import { CHANNEL_LABELS, ordersApi, type Quote } from './api';
import { DEFAULT_TERMS, defaultValidDay, quotesApi, todayBogota } from './quotes';

const route = useRoute();
const router = useRouter();
const locations = useLocationsStore();
/** Misma pantalla para pedidos y cotizaciones (/pedidos/cotizaciones/nueva). */
const isQuote = computed(() => route.name === 'quote-new');
const validUntil = ref(defaultValidDay());
const terms = ref(DEFAULT_TERMS);

interface Line {
  key: string;
  variantId: string;
  productId: string;
  label: string;
  sku: string;
  quantity: number;
  saleUnitId: string;
  units: SaleUnit[];
}

const channel = ref<OrderChannel>((route.query.channel as OrderChannel) || 'COUNTER');
const conversationId = typeof route.query.conversationId === 'string' ? route.query.conversationId : undefined;
const lines = ref<Line[]>([]);
const delivery = reactive<{ type: 'PICKUP' | 'DELIVERY'; zoneId: string; address: string; neighborhood: string; locationId: string; scheduledFor: string }>({
  type: 'PICKUP',
  zoneId: '',
  address: '',
  neighborhood: '',
  locationId: '',
  scheduledFor: '',
});
const paymentMethod = ref<PaymentMethodCode | ''>('');
const notes = ref('');
const confirmNow = ref(true);
const zones = ref<DeliveryZone[]>([]);
const methods = ref<PaymentMethod[]>([]);
const quote = ref<Quote | null>(null);
const quoting = ref(false);
const saving = ref(false);
const key = idempotencyKey();

// Cliente
const customer = ref<{ id?: string; name: string; phone: string; email?: string } | null>(null);
const customerQuery = ref('');
const customerResults = ref<CustomerListItem[]>([]);
const newCustomer = ref(false);
const searchCustomers = debounce(async () => {
  const q = customerQuery.value.trim();
  if (q.length < 2) return (customerResults.value = []);
  customerResults.value = (await customersApi.list({ q, pageSize: 6 }).catch(() => ({ items: [] as CustomerListItem[] }))).items;
}, 250);
watch(customerQuery, searchCustomers);

onMounted(async () => {
  await locations.ensure();
  delivery.locationId = locations.list.find((l) => l.sellsToPublic)?.id ?? locations.list[0]?.id ?? '';
  const [z, m] = await Promise.allSettled([zonesApi.list(), merchantApi.get()]);
  if (z.status === 'fulfilled') zones.value = z.value.filter((x) => x.active);
  if (m.status === 'fulfilled') methods.value = m.value.paymentMethods.filter((x) => x.enabled);
  paymentMethod.value = methods.value.find((x) => x.code === 'CASH_ON_DELIVERY')?.code ?? methods.value[0]?.code ?? '';
  await applyOrderDraft();
  if (await applyChatDraft()) return;
  if (typeof route.query.customerId === 'string') {
    try {
      const c = await customersApi.get(route.query.customerId);
      customer.value = { id: c.id, name: c.name, phone: c.phone };
    } catch {
      /* cliente no disponible */
    }
  } else if (typeof route.query.name === 'string' || typeof route.query.phone === 'string') {
    customer.value = { name: String(route.query.name ?? ''), phone: String(route.query.phone ?? '') };
    newCustomer.value = true;
  }
});

/** Borrador de IA (pedido desde texto): agrega la primera variante activa de cada producto. */
const aiDraft = ref(false);
async function applyOrderDraft() {
  const d = useDraftsStore().takeOrder();
  if (!d?.items.length) return;
  aiDraft.value = true;
  for (const it of d.items) {
    const p = await productsApi.get(it.productId).catch(() => null);
    const v = p?.variants.find((x) => x.active !== false);
    if (!p || !v) continue;
    unitCache.set(p.id, p.saleUnits);
    lines.value.push({
      key: `${v.id}-${Date.now()}-${Math.random()}`,
      variantId: v.id,
      productId: p.id,
      label: `${p.name}${v.title !== 'Única' ? ` · ${v.title}` : ''}`,
      sku: v.sku,
      quantity: it.quantity,
      saleUnitId: p.saleUnits.find((u) => u.isDefault)?.id ?? '',
      units: p.saleUnits,
    });
  }
  if (d.items.some((i) => i.note)) notes.value = d.items.filter((i) => i.note).map((i) => i.note).join(' · ').slice(0, 300);
}

/** Pedido armado desde el chat: carrito del bot / productos que nombró el cliente (auto) o IA. */
const chatDraft = ref<{ mode: 'auto' | 'ai'; source: string; count: number; warnings: string[] } | null>(null);
const chatDraftLoading = ref(false);
async function applyChatDraft(): Promise<boolean> {
  const mode = route.query.draft === 'ai' ? 'ai' : route.query.draft === 'auto' ? 'auto' : null;
  if (!mode || !conversationId) return false;
  chatDraftLoading.value = true;
  try {
    const d = await chatApi.orderDraft(conversationId, mode);
    for (const it of d.items) {
      const p = await productsApi.get(it.productId).catch(() => null);
      const v = p?.variants.find((x) => x.id === it.variantId);
      if (!p || !v) continue;
      unitCache.set(p.id, p.saleUnits);
      lines.value.push({
        key: `${v.id}-${Date.now()}-${Math.random()}`,
        variantId: v.id,
        productId: p.id,
        label: it.label,
        sku: v.sku,
        quantity: it.quantity,
        saleUnitId: it.saleUnitId ?? p.saleUnits.find((u) => u.isDefault)?.id ?? '',
        units: p.saleUnits,
      });
    }
    if (d.customer.customerId) customer.value = { id: d.customer.customerId, name: d.customer.name, phone: d.customer.phone };
    else if (d.customer.name || d.customer.phone) {
      customer.value = { name: d.customer.name, phone: d.customer.phone };
      newCustomer.value = true;
    }
    if (d.delivery.type) delivery.type = d.delivery.type;
    if (d.delivery.address) delivery.address = d.delivery.address;
    if (d.delivery.neighborhood) delivery.neighborhood = d.delivery.neighborhood;
    if (d.paymentMethod && methods.value.some((m) => m.code === d.paymentMethod)) paymentMethod.value = d.paymentMethod as PaymentMethodCode;
    if (d.notes) notes.value = d.notes;
    chatDraft.value = { mode: d.mode, source: d.source, count: lines.value.length, warnings: d.warnings };
    return true;
  } catch (e) {
    notifyError(e, mode === 'ai' ? 'No se pudo armar el pedido con IA' : 'No se pudo armar el pedido desde el chat');
    return false;
  } finally {
    chatDraftLoading.value = false;
  }
}
const CHAT_SOURCE: Record<string, string> = {
  BOT_CART: 'con el carrito que el cliente armó con el bot',
  MESSAGES: 'con los productos que el cliente nombró en el chat',
  LAST_PRODUCT: 'con el último producto que el cliente vio y confirmó',
  AI: 'con IA leyendo la conversación',
  NONE: '',
};

const unitCache = new Map<string, SaleUnit[]>();
async function add(v: PickedVariant) {
  const existing = lines.value.find((l) => l.variantId === v.variantId && (!v.saleUnit || l.saleUnitId === v.saleUnit.id));
  if (existing) {
    existing.quantity++;
    return;
  }
  let units = unitCache.get(v.productId);
  if (!units) {
    units = (await productsApi.get(v.productId).catch(() => null))?.saleUnits ?? [];
    unitCache.set(v.productId, units);
  }
  const def = v.saleUnit?.id ?? units.find((u) => u.isDefault)?.id ?? '';
  lines.value.push({ key: `${v.variantId}-${Date.now()}`, variantId: v.variantId, productId: v.productId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}`, sku: v.sku, quantity: 1, saleUnitId: def, units });
}

const deliveryPayload = computed(() =>
  delivery.type === 'DELIVERY'
    ? {
        type: 'DELIVERY' as const,
        zoneId: delivery.zoneId || undefined,
        address: delivery.address.trim() || undefined,
        neighborhood: delivery.neighborhood.trim() || undefined,
        scheduledFor: delivery.scheduledFor ? `${delivery.scheduledFor}:00-05:00` : undefined,
      }
    : { type: 'PICKUP' as const, locationId: delivery.locationId || undefined, scheduledFor: delivery.scheduledFor ? `${delivery.scheduledFor}:00-05:00` : undefined },
);
const itemsPayload = computed(() => lines.value.filter((l) => l.quantity >= 1).map((l) => ({ variantId: l.variantId, quantity: Number(l.quantity), ...(l.saleUnitId ? { saleUnitId: l.saleUnitId } : {}) })));

const requote = debounce(async () => {
  if (!itemsPayload.value.length) return (quote.value = null);
  quoting.value = true;
  try {
    quote.value = await ordersApi.quote({ items: itemsPayload.value, delivery: deliveryPayload.value, customerId: customer.value?.id });
  } catch (e) {
    notifyError(e, 'No pudimos calcular el total');
  } finally {
    quoting.value = false;
  }
}, 350);
// Con el cliente cambia la lista de precios (mayorista, etc.): se recalcula.
watch([itemsPayload, deliveryPayload, () => customer.value?.id], requote, { deep: true });

const isCounter = computed(() => channel.value === 'COUNTER');
watch(channel, (c) => {
  if (c === 'COUNTER') delivery.type = 'PICKUP';
});

async function submitQuote() {
  if (!itemsPayload.value.length) return toast.error('Agrega al menos un producto');
  if (!customer.value) return toast.error('Elige o crea el cliente', 'La cotización va a nombre de un cliente.');
  if (!customer.value.id && (customer.value.name.trim().length < 2 || !/^\+?[0-9 ()-]{7,20}$/.test(customer.value.phone)))
    return toast.error('Escribe nombre y celular válidos del cliente');
  const email = customer.value.email?.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast.error('El correo del cliente no es válido');
  if (delivery.type === 'DELIVERY' && !delivery.address.trim()) return toast.error('Escribe la dirección de entrega');
  if (!validUntil.value) return toast.error('Elige hasta cuándo es válida la cotización');
  saving.value = true;
  try {
    const { scheduledFor: _s, ...del } = deliveryPayload.value;
    const q = await quotesApi.create({
      items: itemsPayload.value,
      ...(customer.value.id ? { customerId: customer.value.id } : { customer: { name: customer.value.name.trim(), phone: customer.value.phone.trim(), ...(email ? { email } : {}) } }),
      delivery: del,
      validUntil: validUntil.value,
      notes: notes.value.trim() || undefined,
      terms: terms.value.trim() || undefined,
      conversationId,
    });
    toast.success(`Cotización No. ${q.number} creada`, 'Ahora puedes descargarla o enviarla al cliente.');
    await router.replace({ name: 'quote', params: { id: q.id } });
  } catch (e) {
    notifyError(e, 'No se pudo crear la cotización');
  } finally {
    saving.value = false;
  }
}

async function submit() {
  if (isQuote.value) return submitQuote();
  if (!itemsPayload.value.length) return toast.error('Agrega al menos un producto');
  if (!customer.value && !isCounter.value) return toast.error('Elige o crea el cliente');
  if (customer.value && !customer.value.id && (customer.value.name.trim().length < 2 || !/^\+?[0-9 ()-]{7,20}$/.test(customer.value.phone)))
    return toast.error('Escribe nombre y celular válidos del cliente');
  if (delivery.type === 'DELIVERY' && !delivery.address.trim()) return toast.error('Escribe la dirección de entrega');
  if (quote.value?.issues.length) {
    toast.error('Revisa el pedido', quote.value.issues[0]);
    return;
  }
  saving.value = true;
  try {
    const o = await ordersApi.create(
      {
        items: itemsPayload.value,
        ...(customer.value?.id ? { customerId: customer.value.id } : customer.value ? { customer: { name: customer.value.name.trim(), phone: customer.value.phone.trim() } } : {}),
        delivery: deliveryPayload.value,
        channel: channel.value,
        paymentMethod: paymentMethod.value || undefined,
        notes: notes.value.trim() || undefined,
        conversationId,
        confirmNow: isCounter.value ? confirmNow.value : undefined,
      },
      key,
    );
    toast.success(`Pedido #${o.number} creado`);
    await router.replace({ name: 'order', params: { id: o.id } });
  } catch (e) {
    notifyError(e, 'No se pudo crear el pedido');
  } finally {
    saving.value = false;
  }
}

const channelOptions = (['COUNTER', 'CHAT', 'WHATSAPP', 'PRESALE'] as OrderChannel[]).map((c) => ({ value: c, label: CHANNEL_LABELS[c] }));
const zoneOptions = computed(() => [{ value: '', label: 'Según el barrio' }, ...zones.value.map((z) => ({ value: z.id, label: `${z.name} · ${z.cost ? formatCOP(z.cost) : 'gratis'}` }))]);
const methodOptions = computed(() => methods.value.map((m) => ({ value: m.code as PaymentMethodCode | '', label: PAYMENT_METHOD_LABELS[m.code] })));
const lineQuote = (l: Line) => quote.value?.lines.find((q) => q.variantId === l.variantId && (q.saleUnitId ?? '') === (l.saleUnitId ?? ''));
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader
      v-if="isQuote"
      title="Nueva cotización"
      description="Arma la cotización para tu cliente. Los precios, el IVA y los totales los calcula VendeYa con tus precios de hoy."
      :back="{ name: 'quotes' }"
      back-label="Cotizaciones"
    />
    <PageHeader v-else title="Nuevo pedido" description="Venta de mostrador, por chat, WhatsApp o preventa. Los precios y totales siempre los calcula el servidor." :back="{ name: 'orders' }" back-label="Pedidos" />
    <Alert v-if="chatDraftLoading" variant="info" class="mb-4">{{ route.query.draft === 'ai' ? 'La IA está leyendo la conversación…' : 'Armando el pedido con la conversación…' }}</Alert>
    <Alert v-else-if="chatDraft" :variant="chatDraft.count ? 'success' : 'warning'" class="mb-4" :title="chatDraft.count ? `Pedido armado ${CHAT_SOURCE[chatDraft.source] ?? ''}` : 'No encontré productos en el chat'">
      <template v-if="chatDraft.count">Revisa productos, cantidades, cliente y entrega antes de crearlo.</template>
      <ul v-if="chatDraft.warnings.length" class="mt-1 list-disc pl-5">
        <li v-for="w in chatDraft.warnings" :key="w">{{ w }}</li>
      </ul>
    </Alert>
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div class="min-w-0 space-y-6">
        <Alert v-if="aiDraft" variant="warning" title="Borrador generado por IA">Revisa productos, variantes y cantidades antes de crear el pedido.</Alert>
        <Card title="Productos">
          <VariantPicker autofocus @pick="add" />
          <ul v-if="lines.length" class="mt-4 divide-y divide-border rounded-xl border border-border">
            <li v-for="(l, i) in lines" :key="l.key" class="flex flex-wrap items-center gap-3 p-3">
              <div class="min-w-[12rem] flex-1">
                <p class="truncate text-sm font-medium text-fg">{{ l.label }}</p>
                <p class="text-xs text-fg-muted">
                  {{ l.sku }}
                  <template v-if="lineQuote(l)"> · {{ formatCOP(lineQuote(l)!.unitPrice) }} c/u</template>
                </p>
                <p v-if="lineQuote(l)?.issue" class="mt-0.5 flex items-center gap-1 text-xs text-danger"><AlertTriangle class="h-3 w-3" aria-hidden="true" />{{ lineQuote(l)!.issue }}</p>
              </div>
              <Select
                v-if="l.units.length"
                v-model="l.saleUnitId"
                :options="l.units.map((u) => ({ value: u.id ?? '', label: `${u.name}${u.factor > 1 ? ` x${u.factor}` : ''}` }))"
                :aria-label="`Unidad de venta de ${l.label}`"
                class="w-36"
              />
              <div class="flex items-center rounded-lg border border-border">
                <button type="button" class="p-2 text-fg-muted hover:text-fg" :aria-label="`Restar uno a ${l.label}`" @click="l.quantity > 1 ? l.quantity-- : lines.splice(i, 1)"><Minus class="h-3.5 w-3.5" /></button>
                <input v-model.number="l.quantity" type="number" min="1" class="w-12 bg-transparent text-center text-sm tabular-nums focus:outline-none" :aria-label="`Cantidad de ${l.label}`" />
                <button type="button" class="p-2 text-fg-muted hover:text-fg" :aria-label="`Sumar uno a ${l.label}`" @click="l.quantity++"><Plus class="h-3.5 w-3.5" /></button>
              </div>
              <span class="w-24 text-right text-sm font-medium tabular-nums">{{ lineQuote(l) ? formatCOP(lineQuote(l)!.total) : '—' }}</span>
              <Button variant="ghost" size="icon-sm" :aria-label="`Quitar ${l.label}`" @click="lines.splice(i, 1)"><Trash2 class="h-4 w-4" /></Button>
            </li>
          </ul>
          <p v-else class="mt-4 rounded-xl border border-dashed border-border p-8 text-center text-sm text-fg-muted">Busca por nombre, SKU o escanea el código de barras.</p>
        </Card>

        <Card title="Cliente">
          <template v-if="customer && (customer.id || !newCustomer)">
            <div class="flex items-center justify-between rounded-xl border border-border p-3">
              <div>
                <p class="text-sm font-medium text-fg">{{ customer.name }}</p>
                <p class="text-xs text-fg-muted">{{ customer.phone }}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Quitar cliente" @click="customer = null"><X class="h-4 w-4" /></Button>
            </div>
          </template>
          <div v-else-if="newCustomer && customer" class="grid gap-3 sm:grid-cols-2">
            <FormField label="Nombre" for="nc-name"><Input id="nc-name" v-model="customer.name" maxlength="80" /></FormField>
            <FormField label="Celular" for="nc-phone"><Input id="nc-phone" v-model="customer.phone" type="tel" inputmode="tel" placeholder="300 123 4567" /></FormField>
            <FormField v-if="isQuote" label="Correo" for="nc-email" optional hint="Para enviarle la cotización en PDF." class="sm:col-span-2"><Input id="nc-email" v-model="customer.email" type="email" inputmode="email" maxlength="120" placeholder="cliente@correo.com" /></FormField>
            <p class="text-xs text-fg-muted sm:col-span-2">Registraremos que el cliente autorizó el tratamiento de sus datos para gestionar el pedido (Ley 1581).</p>
            <Button variant="ghost" size="sm" class="w-fit" @click="(newCustomer = false), (customer = null)">Buscar cliente existente</Button>
          </div>
          <div v-else class="relative">
            <Input v-model="customerQuery" placeholder="Buscar por nombre o celular" aria-label="Buscar cliente">
              <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
            </Input>
            <ul v-if="customerResults.length" class="mt-2 divide-y divide-border rounded-xl border border-border">
              <li v-for="c in customerResults" :key="c.id">
                <button type="button" class="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted/50" @click="(customer = { id: c.id, name: c.name, phone: c.phone }), (customerQuery = '')">
                  <span><span class="font-medium">{{ c.name }}</span> <span class="text-fg-muted">· {{ c.phone }}</span></span>
                  <span class="text-xs text-fg-muted">{{ c.ordersCount }} pedido(s)</span>
                </button>
              </li>
            </ul>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" @click="(newCustomer = true), (customer = { name: '', phone: customerQuery.replace(/[^\d+ ]/g, '') })"><UserPlus class="h-4 w-4" /> Cliente nuevo</Button>
              <span v-if="isCounter && !isQuote" class="text-xs text-fg-muted">Opcional en mostrador.</span>
            </div>
          </div>
        </Card>

        <Card title="Entrega">
          <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de entrega">
            <button
              v-for="t in [
                { v: 'PICKUP', l: 'Recoge en tienda', i: Store },
                { v: 'DELIVERY', l: 'Domicilio', i: Truck },
              ] as const"
              :key="t.v"
              type="button"
              role="radio"
              :aria-checked="delivery.type === t.v"
              :class="cn('flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium', delivery.type === t.v ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary' : 'border-border text-fg-muted')"
              @click="delivery.type = t.v"
            >
              <component :is="t.i" class="h-4 w-4" aria-hidden="true" />{{ t.l }}
            </button>
          </div>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <FormField v-if="delivery.type === 'PICKUP'" label="Sede" for="d-loc"><Select id="d-loc" v-model="delivery.locationId" :options="locations.options" /></FormField>
            <template v-else>
              <FormField label="Dirección" for="d-addr" class="sm:col-span-2"><Input id="d-addr" v-model="delivery.address" maxlength="200" placeholder="Calle 10 # 43A-15, apto 301" /></FormField>
              <FormField label="Barrio" for="d-neigh"><Input id="d-neigh" v-model="delivery.neighborhood" maxlength="80" /></FormField>
              <FormField label="Zona de entrega" for="d-zone"><Select id="d-zone" v-model="delivery.zoneId" :options="zoneOptions" /></FormField>
            </template>
            <FormField v-if="!isQuote" label="Programar para" for="d-when" optional hint="Hora de Colombia."><Input id="d-when" v-model="delivery.scheduledFor" type="datetime-local" /></FormField>
          </div>
        </Card>
      </div>

      <div class="min-w-0 space-y-4 lg:sticky lg:top-20">
        <Card title="Resumen">
          <div class="space-y-4">
            <template v-if="isQuote">
              <FormField label="Válida hasta" for="q-valid" hint="Por defecto, 15 días. Después de esa fecha la cotización queda vencida.">
                <Input id="q-valid" v-model="validUntil" type="date" :min="todayBogota()" />
              </FormField>
              <FormField label="Notas para el cliente" for="o-notes" optional><Textarea id="o-notes" v-model="notes" :rows="2" maxlength="1000" placeholder="Ej.: Precio especial por volumen." /></FormField>
              <FormField label="Condiciones" for="q-terms" optional hint="Aparecen al final del PDF. Ej.: forma de pago, tiempo de entrega."><Textarea id="q-terms" v-model="terms" :rows="3" maxlength="2000" /></FormField>
            </template>
            <template v-else>
              <FormField label="Canal" for="o-ch"><Select id="o-ch" v-model="channel" :options="channelOptions" /></FormField>
              <FormField label="Método de pago" for="o-pm"><Select id="o-pm" v-model="paymentMethod" :options="methodOptions" placeholder="Sin definir" /></FormField>
              <FormField label="Notas" for="o-notes" optional><Textarea id="o-notes" v-model="notes" :rows="2" maxlength="300" /></FormField>
              <Checkbox v-if="isCounter" v-model="confirmNow">Confirmar y descontar inventario ya (venta de mostrador)</Checkbox>
            </template>
          </div>
          <dl class="mt-5 space-y-1.5 border-t border-border pt-4 text-sm" :class="quoting ? 'opacity-60' : ''" aria-live="polite">
            <div class="flex justify-between"><dt class="text-fg-muted">Subtotal</dt><dd class="tabular-nums">{{ formatCOP(quote?.subtotal ?? 0) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fg-muted">Domicilio</dt><dd class="tabular-nums">{{ quote?.deliveryCost ? formatCOP(quote.deliveryCost) : delivery.type === 'DELIVERY' ? 'Según zona' : '—' }}</dd></div>
            <div v-if="quote?.taxTotal" class="flex justify-between text-xs"><dt class="text-fg-muted">IVA incluido</dt><dd class="tabular-nums text-fg-muted">{{ formatCOP(quote.taxTotal) }}</dd></div>
            <div class="flex justify-between border-t border-border pt-2 text-lg font-semibold"><dt>Total</dt><dd class="tabular-nums">{{ formatCOP(quote?.total ?? 0) }}</dd></div>
          </dl>
          <Alert v-if="quote?.issues.length" :variant="isQuote ? 'info' : 'warning'" class="mt-3" :title="isQuote ? 'Puedes cotizar igual' : undefined">
            <p v-if="isQuote" class="mb-1">La disponibilidad se revisa de nuevo cuando conviertas la cotización en pedido.</p>
            <ul class="list-disc pl-4">
              <li v-for="i in quote.issues" :key="i">{{ i }}</li>
            </ul>
          </Alert>
          <template #footer>
            <Button block size="lg" :loading="saving" :disabled="!lines.length" @click="submit">{{ isQuote ? 'Crear cotización' : 'Crear pedido' }}</Button>
          </template>
        </Card>
      </div>
    </div>
  </div>
</template>
