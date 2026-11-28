<script setup lang="ts">
import { money } from '~/utils/format';
import { bogotaLocalNow } from '~/utils/schedule';
import { AlertTriangle, Bike, Store, Loader2, Lock, ShoppingBag, CalendarClock, ChevronLeft } from 'lucide-vue-next';
import type { CreatedOrder, DeliveryInput, Quote, QuoteLine } from '~/types/api';

definePageMeta({ key: 'checkout' });
useSeoMeta({ title: 'Finalizar pedido', robots: 'noindex, nofollow' });

const store = useStoreInfo();
const s = computed(() => store.value!);
const slug = useStoreSlug();
const cart = useCart();
const { post } = useApi();
const { to } = useStoreLinks();
const track = useTrack();
const uid = 'co';

// ---------- Formulario ----------
const name = ref('');
const phone = ref('');
const deliveryType = ref<'DELIVERY' | 'PICKUP'>(s.value.zones.length ? 'DELIVERY' : 'PICKUP');
const zoneId = ref(s.value.zones.length === 1 ? s.value.zones[0]!.id : '');
const neighborhood = ref('');
const address = ref('');
const locationId = ref(s.value.locations.length === 1 ? s.value.locations[0]!.id : '');
const paymentMethod = ref(s.value.paymentMethods.find((m) => m.code !== 'ONLINE')?.code ?? '');
const notes = ref('');
const scheduledLocal = ref('');
const dataPolicy = ref(false);
const marketing = ref(false);
const policyOpen = ref(false);
const errors = ref<Record<string, string>>({});
const formError = ref<string[]>([]);
const submitting = ref<'order' | 'wa' | null>(null);

const zone = computed(() => s.value.zones.find((z) => z.id === zoneId.value) ?? null);
const neighborhoods = computed(() => zone.value?.neighborhoods ?? []);
watch(zoneId, () => (neighborhood.value = ''));
const methods = computed(() => s.value.paymentMethods.filter((m) => m.code !== 'ONLINE'));
const storeClosed = computed(() => s.value.locations.length > 0 && !s.value.locations.some((l) => l.openNow));
const openState = computed(() => storeOpenState(s.value.locations));

// ---------- Cotización con entrega (fuente única de precios y totales) ----------
const delivery = computed<DeliveryInput>(() => {
  if (deliveryType.value === 'PICKUP') return { type: 'PICKUP', ...(locationId.value ? { locationId: locationId.value } : {}) };
  return {
    type: 'DELIVERY',
    ...(zoneId.value ? { zoneId: zoneId.value } : {}),
    ...(neighborhood.value ? { neighborhood: neighborhood.value } : {}),
    ...(address.value.trim() ? { address: address.value.trim().slice(0, 200) } : {}),
  };
});
const quote = ref<Quote | null>(null);
const quoting = ref(false);
const quoteError = ref<string | null>(null);
let qSeq = 0;
let qTimer: ReturnType<typeof setTimeout> | undefined;
async function requote() {
  const my = ++qSeq;
  if (!cart.lines.value.length) {
    quote.value = null;
    return;
  }
  quoting.value = true;
  try {
    // Sin zona elegida aún se cotiza sin entrega (evita el aviso "fuera de zona" prematuro).
    const d = delivery.value.type === 'DELIVERY' && !delivery.value.zoneId && s.value.zones.length ? undefined : delivery.value;
    const q = await cart.fetchQuote(d);
    if (my === qSeq) {
      quote.value = q;
      quoteError.value = null;
    }
  } catch (e) {
    if (my === qSeq) quoteError.value = apiError(e, 'No pudimos calcular el total.').messages.join(' ');
  } finally {
    if (my === qSeq) quoting.value = false;
  }
}
watch([() => cart.lines.value, deliveryType, zoneId, neighborhood, locationId], () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(requote, 200);
}, { deep: true });

const needsSchedule = computed(() => s.value.closedBehavior === 'SCHEDULED' && (storeClosed.value || !!quote.value?.scheduled));
const closedNoOrders = computed(() => s.value.closedBehavior === 'CLOSED' && storeClosed.value);
const blockingLines = computed(() => (quote.value?.lines ?? []).filter((l) => !l.available));
const lineLabel = (l: QuoteLine) => `${l.productName}${l.variantTitle && l.variantTitle !== 'Única' ? ` (${l.variantTitle})` : ''}${l.saleUnitName && l.saleUnitName !== 'Unidad' ? ` · ${l.saleUnitName}` : ''}`;

onMounted(() => {
  track('CHECKOUT');
  if (cart.ready.value) requote();
});
watch(() => cart.ready.value, (r) => r && requote());

// ---------- Validación ----------
function validate(): boolean {
  const e: Record<string, string> = {};
  const n = name.value.trim();
  if (n.length < 2) e.name = 'Escribe tu nombre (mínimo 2 letras)';
  else if (n.length > 80) e.name = 'El nombre es muy largo';
  const ph = checkColombianMobile(phone.value);
  if (!ph.ok) e.phone = ph.error!;
  if (deliveryType.value === 'DELIVERY') {
    if (s.value.zones.length && !zoneId.value) e.zone = 'Elige la zona de entrega';
    if (neighborhoods.value.length && !neighborhood.value) e.neighborhood = 'Elige tu barrio';
    if (address.value.trim().length < 5) e.address = 'Escribe la dirección completa (calle, número, apto)';
  } else if (s.value.locations.length > 1 && !locationId.value) e.location = 'Elige la sede donde recogerás';
  if (!paymentMethod.value) e.payment = 'Elige cómo vas a pagar';
  if (needsSchedule.value && scheduledLocal.value && !bogotaLocalToIso(scheduledLocal.value)) e.scheduled = 'Fecha u hora inválida';
  if (needsSchedule.value && scheduledLocal.value) {
    const iso = bogotaLocalToIso(scheduledLocal.value);
    if (iso && new Date(iso).getTime() < Date.now()) e.scheduled = 'Elige una fecha y hora futura';
  }
  if (!dataPolicy.value) e.dataPolicy = 'Debes autorizar el tratamiento de tus datos para hacer el pedido';
  errors.value = e;
  const first = Object.keys(e)[0];
  if (first) nextTick(() => document.getElementById(`${uid}-${first}`)?.focus());
  return !first;
}
const validatePhone = () => {
  if (!phone.value) return;
  const ph = checkColombianMobile(phone.value);
  errors.value = { ...errors.value, phone: ph.ok ? '' : ph.error! };
};

// ---------- Envío ----------
const turnstileEl = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileEl);
/** Una llave de idempotencia por intento de checkout; cambia si cambia el contenido del pedido. */
let idemKey: string | null = null;
let idemFor = '';

function buildMessage(order: CreatedOrder, q: Quote | null, statusUrl: string) {
  const lines = (q?.lines ?? []).map((l) => `• ${l.quantity} x ${lineLabel(l)} — ${money(l.total)}`);
  const method = s.value.paymentMethods.find((m) => m.code === paymentMethod.value)?.label ?? '';
  const entrega = deliveryType.value === 'PICKUP' ? `Recoger en ${s.value.locations.find((l) => l.id === locationId.value)?.name ?? 'tienda'}` : `Domicilio a ${[address.value.trim(), neighborhood.value, zone.value?.name].filter(Boolean).join(', ')}`;
  return [
    `¡Hola ${s.value.name}! Acabo de hacer el pedido #${order.number} 🛍️`,
    '',
    ...lines,
    '',
    q && q.deliveryCost ? `Domicilio: ${money(q.deliveryCost)}` : '',
    `*Total: ${money(order.total)}*`,
    `Entrega: ${entrega}`,
    `Pago: ${method}`,
    notes.value.trim() ? `Notas: ${notes.value.trim()}` : '',
    '',
    `Ver pedido: ${statusUrl}`,
  ]
    .filter((x, i, arr) => x !== '' || (arr[i - 1] ?? '') !== '')
    .join('\n');
}

async function submit(viaWhatsApp: boolean) {
  formError.value = [];
  if (submitting.value) return;
  if (!validate()) {
    formError.value = ['Revisa los campos marcados.'];
    return;
  }
  if (closedNoOrders.value) {
    formError.value = ['La tienda está cerrada y no recibe pedidos en este momento.'];
    return;
  }
  if (blockingLines.value.length) {
    formError.value = ['Revisa tu pedido:', ...blockingLines.value.map((l) => l.issue ?? `${lineLabel(l)} no está disponible`)];
    return;
  }
  if (quote.value?.issues.length) {
    formError.value = ['Revisa tu pedido:', ...quote.value.issues];
    return;
  }
  const ph = checkColombianMobile(phone.value);
  const scheduledFor = needsSchedule.value && scheduledLocal.value ? bogotaLocalToIso(scheduledLocal.value) : null;
  const body = {
    items: toApiItems(cart.lines.value),
    customer: { name: name.value.trim(), phone: ph.normalized! },
    delivery: {
      ...delivery.value,
      ...(scheduledFor ? { scheduledFor } : {}),
    },
    paymentMethod: paymentMethod.value,
    ...(notes.value.trim() ? { notes: notes.value.trim().slice(0, 300) } : {}),
    consents: { dataPolicy: true as const, marketing: marketing.value },
  };
  const fingerprint = JSON.stringify(body);
  if (!idemKey || idemFor !== fingerprint) {
    idemKey = crypto.randomUUID();
    idemFor = fingerprint;
  }

  submitting.value = viaWhatsApp ? 'wa' : 'order';
  // La ventana se abre en el gesto del usuario (si no, el navegador la bloquea) y luego se redirige a wa.me.
  const popup = viaWhatsApp ? window.open('about:blank', '_blank') : null;
  try {
    const captchaToken = await turnstile.getToken();
    const order = await post<CreatedOrder>(`/public/stores/${slug.value}/orders`, { ...body, captchaToken }, { 'Idempotency-Key': idemKey });
    const snapshot = quote.value;
    const statusPath = to(`/pedido/${order.token}`);
    let waOpened = false;
    if (viaWhatsApp) {
      const url = waLink(s.value.whatsappPhone, buildMessage(order, snapshot, `${window.location.origin}${statusPath}`));
      if (url && popup && !popup.closed) {
        popup.opener = null;
        popup.location.href = url;
        waOpened = true;
      } else popup?.close();
    }
    cart.clear();
    idemKey = null;
    await navigateTo(`${statusPath}${viaWhatsApp && !waOpened ? '?wa=1' : ''}`);
  } catch (e) {
    popup?.close();
    if (e instanceof Error && !(e as { data?: unknown }).data && !('statusCode' in e)) {
      formError.value = [e.message];
    } else {
      const info = apiError(e, 'No pudimos crear tu pedido. Intenta de nuevo.');
      if (info.code === 'ORDER_NOT_AVAILABLE') {
        formError.value = ['No pudimos crear el pedido:', ...info.messages];
        idemKey = null;
        requote();
      } else if (info.code === 'CAPTCHA_FAILED') formError.value = info.messages;
      else if (info.code === 'TOO_MANY_PENDING') formError.value = [...info.messages, 'Si ya tienes pedidos pendientes, escríbenos por WhatsApp.'];
      else formError.value = info.messages;
      if (info.status >= 400 && info.status < 500) idemKey = null;
    }
    nextTick(() => document.getElementById(`${uid}-errors`)?.focus());
  } finally {
    submitting.value = null;
  }
}
</script>

<template>
  <div class="wrap max-w-5xl py-d3">
    <NuxtLink :to="to('')" class="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ChevronLeft class="h-4 w-4" aria-hidden="true" />Seguir comprando</NuxtLink>
    <h1 class="mt-2 text-3xl font-bold">Finalizar pedido</h1>

    <div v-if="cart.ready.value && !cart.lines.value.length" class="mt-d3 flex flex-col items-center gap-3 rounded-theme-lg border border-dashed border-line px-6 py-16 text-center">
      <ShoppingBag class="h-10 w-10 text-muted" aria-hidden="true" />
      <p class="text-lg font-semibold">Tu carrito está vacío</p>
      <NuxtLink :to="to('')" class="btn-primary">Ver productos</NuxtLink>
    </div>

    <form v-else class="mt-d3 grid gap-d3 lg:grid-cols-[1fr_380px]" novalidate @submit.prevent="submit(false)">
      <div class="space-y-d3">
        <div v-if="closedNoOrders" class="flex gap-2 rounded-theme border border-danger/30 bg-danger/5 p-3 text-sm text-danger" role="alert">
          <AlertTriangle class="h-5 w-5 shrink-0" aria-hidden="true" /> La tienda está cerrada y no recibe pedidos ahora. {{ openState?.text }}
        </div>

        <!-- Datos -->
        <fieldset class="panel space-y-4">
          <legend class="float-left mb-2 w-full text-lg font-bold">1. Tus datos</legend>
          <div class="clear-both grid gap-4 sm:grid-cols-2">
            <div>
              <label :for="`${uid}-name`" class="label">Nombre</label>
              <input :id="`${uid}-name`" v-model="name" class="input" autocomplete="name" maxlength="80" required :aria-invalid="!!errors.name" :aria-describedby="errors.name ? `${uid}-name-err` : undefined" />
              <p v-if="errors.name" :id="`${uid}-name-err`" class="field-error">{{ errors.name }}</p>
            </div>
            <div>
              <label :for="`${uid}-phone`" class="label">Celular (WhatsApp)</label>
              <input
                :id="`${uid}-phone`"
                v-model="phone"
                class="input"
                type="tel"
                inputmode="tel"
                autocomplete="tel-national"
                placeholder="300 123 4567"
                maxlength="20"
                required
                :aria-invalid="!!errors.phone"
                :aria-describedby="errors.phone ? `${uid}-phone-err` : `${uid}-phone-hint`"
                @blur="validatePhone"
              />
              <p v-if="errors.phone" :id="`${uid}-phone-err`" class="field-error">{{ errors.phone }}</p>
              <p v-else :id="`${uid}-phone-hint`" class="mt-1 text-xs text-muted">Te avisaremos el estado del pedido por aquí.</p>
            </div>
          </div>
        </fieldset>

        <!-- Entrega -->
        <fieldset class="panel space-y-4">
          <legend class="float-left mb-2 w-full text-lg font-bold">2. Entrega</legend>
          <div class="clear-both grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de entrega">
            <label v-if="s.zones.length" class="flex cursor-pointer items-center gap-3 rounded-theme border-2 p-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary" :class="deliveryType === 'DELIVERY' ? 'border-primary bg-primary-soft' : 'border-line'">
              <input v-model="deliveryType" type="radio" value="DELIVERY" class="sr-only" name="dtype" />
              <Bike class="h-5 w-5 text-primary-text" aria-hidden="true" />
              <span><span class="block font-semibold">Domicilio</span><span class="block text-xs text-muted">A tu dirección</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-3 rounded-theme border-2 p-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary" :class="deliveryType === 'PICKUP' ? 'border-primary bg-primary-soft' : 'border-line'">
              <input v-model="deliveryType" type="radio" value="PICKUP" class="sr-only" name="dtype" />
              <Store class="h-5 w-5 text-primary-text" aria-hidden="true" />
              <span><span class="block font-semibold">Recoger</span><span class="block text-xs text-muted">En la tienda, sin costo</span></span>
            </label>
          </div>

          <template v-if="deliveryType === 'DELIVERY'">
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label :for="`${uid}-zone`" class="label">Zona</label>
                <select :id="`${uid}-zone`" v-model="zoneId" class="input" :aria-invalid="!!errors.zone">
                  <option value="" disabled>Elige tu zona</option>
                  <option v-for="z in s.zones" :key="z.id" :value="z.id">{{ z.name }} — {{ z.cost > 0 ? money(z.cost) : 'gratis' }}</option>
                </select>
                <p v-if="errors.zone" class="field-error">{{ errors.zone }}</p>
                <p v-else-if="zone" class="mt-1 text-xs text-muted">
                  <template v-if="zone.minOrder">Pedido mínimo {{ money(zone.minOrder) }}. </template><template v-if="zone.etaMinutes">Llega en ~{{ zone.etaMinutes }} min.</template>
                </p>
              </div>
              <div v-if="neighborhoods.length">
                <label :for="`${uid}-neighborhood`" class="label">Barrio</label>
                <select :id="`${uid}-neighborhood`" v-model="neighborhood" class="input" :aria-invalid="!!errors.neighborhood">
                  <option value="" disabled>Elige tu barrio</option>
                  <option v-for="n in neighborhoods" :key="n" :value="n">{{ n }}</option>
                </select>
                <p v-if="errors.neighborhood" class="field-error">{{ errors.neighborhood }}</p>
              </div>
              <div v-else-if="zone">
                <label :for="`${uid}-neighborhood`" class="label">Barrio</label>
                <input :id="`${uid}-neighborhood`" v-model="neighborhood" class="input" maxlength="80" autocomplete="address-level3" />
              </div>
            </div>
            <div>
              <label :for="`${uid}-address`" class="label">Dirección</label>
              <input :id="`${uid}-address`" v-model="address" class="input" maxlength="200" autocomplete="street-address" placeholder="Cra. 13 # 57-20, apto 301" :aria-invalid="!!errors.address" />
              <p v-if="errors.address" class="field-error">{{ errors.address }}</p>
            </div>
            <div v-if="quote?.pickupOnly && (zoneId || !s.zones.length)" class="flex gap-2 rounded-theme bg-amber-100 p-3 text-sm text-amber-900" role="status">
              <AlertTriangle class="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Tu dirección está fuera de nuestras zonas de entrega. <button type="button" class="font-semibold underline" @click="deliveryType = 'PICKUP'">Recoger en tienda</button></span>
            </div>
          </template>
          <template v-else>
            <div v-if="s.locations.length > 1">
              <label :for="`${uid}-location`" class="label">Sede</label>
              <select :id="`${uid}-location`" v-model="locationId" class="input" :aria-invalid="!!errors.location">
                <option value="" disabled>Elige la sede</option>
                <option v-for="l in s.locations" :key="l.id" :value="l.id">{{ l.name }}{{ l.address ? ` — ${l.address}` : '' }}</option>
              </select>
              <p v-if="errors.location" class="field-error">{{ errors.location }}</p>
            </div>
            <p v-else-if="s.locations[0]" class="text-sm text-muted">Recoges en <strong class="text-ink">{{ s.locations[0].name }}</strong>{{ s.locations[0].address ? `, ${s.locations[0].address}` : '' }}.</p>
          </template>

          <div v-if="needsSchedule" class="rounded-theme border border-line bg-surface p-3">
            <p class="flex items-center gap-2 text-sm font-semibold"><CalendarClock class="h-4 w-4 text-primary-text" aria-hidden="true" /> La tienda está cerrada ahora — programa tu pedido</p>
            <p class="mb-2 mt-0.5 text-xs text-muted">{{ openState?.text }}. Si no eliges hora, lo preparamos apenas abramos.</p>
            <label :for="`${uid}-scheduled`" class="label">Fecha y hora (hora de Colombia)</label>
            <input :id="`${uid}-scheduled`" v-model="scheduledLocal" type="datetime-local" class="input" :min="bogotaLocalNow(30)" :aria-invalid="!!errors.scheduled" />
            <p v-if="errors.scheduled" class="field-error">{{ errors.scheduled }}</p>
          </div>
        </fieldset>

        <!-- Pago -->
        <fieldset class="panel space-y-3">
          <legend class="float-left mb-2 w-full text-lg font-bold">3. Pago</legend>
          <div class="clear-both grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Medio de pago">
            <label
              v-for="(m, i) in methods"
              :id="i === 0 ? `${uid}-payment` : undefined"
              :key="m.code"
              class="flex cursor-pointer items-center gap-3 rounded-theme border-2 p-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary"
              :class="paymentMethod === m.code ? 'border-primary bg-primary-soft' : 'border-line'"
              :tabindex="-1"
            >
              <input v-model="paymentMethod" type="radio" :value="m.code" class="h-4 w-4 accent-[rgb(var(--c-primary))]" name="payment" />
              <span class="font-semibold">{{ m.label }}</span>
            </label>
          </div>
          <p v-if="errors.payment" class="field-error">{{ errors.payment }}</p>
          <p class="text-xs text-muted">Los datos para pagar (llave, cuenta) aparecen al confirmar el pedido.</p>
          <div>
            <label :for="`${uid}-notes`" class="label">Notas <span class="font-normal text-muted">(opcional)</span></label>
            <textarea :id="`${uid}-notes`" v-model="notes" class="input min-h-[84px]" maxlength="300" rows="3" placeholder="Ej.: timbre dañado, llamar al llegar" />
          </div>
        </fieldset>

        <!-- Consentimientos (separados) -->
        <fieldset class="panel space-y-3">
          <legend class="sr-only">Autorizaciones</legend>
          <div>
            <label class="flex items-start gap-3">
              <input :id="`${uid}-dataPolicy`" v-model="dataPolicy" type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" required :aria-invalid="!!errors.dataPolicy" :aria-describedby="errors.dataPolicy ? `${uid}-dp-err` : undefined" />
              <span class="text-sm">
                Autorizo el tratamiento de mis datos personales conforme a la
                <button type="button" class="font-semibold text-primary-text underline" @click="policyOpen = true">Política de tratamiento de datos</button>
                (Ley 1581 de 2012). <span class="text-muted">(Obligatorio)</span>
              </span>
            </label>
            <p v-if="errors.dataPolicy" :id="`${uid}-dp-err`" class="field-error ml-8">{{ errors.dataPolicy }}</p>
          </div>
          <label class="flex items-start gap-3">
            <input v-model="marketing" type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" />
            <span class="text-sm">Quiero recibir ofertas y novedades de {{ s.name }} por WhatsApp. <span class="text-muted">(Opcional, puedes cancelarlo cuando quieras)</span></span>
          </label>
        </fieldset>
      </div>

      <!-- Resumen -->
      <aside class="lg:sticky lg:top-20 lg:self-start" aria-labelledby="sum-title">
        <div class="panel">
          <h2 id="sum-title" class="mb-3 text-lg font-bold">Resumen</h2>
          <ul class="space-y-2 text-sm">
            <template v-if="quote">
              <li v-for="l in quote.lines" :key="`${l.variantId}|${l.saleUnitId}`" class="flex justify-between gap-3">
                <span class="min-w-0"><span class="font-semibold tabular-nums">{{ l.quantity }} ×</span> {{ lineLabel(l) }}
                  <span v-if="l.issue" class="block text-xs font-medium text-danger">{{ l.issue }}</span>
                </span>
                <span class="shrink-0 tabular-nums">{{ money(l.total) }}</span>
              </li>
            </template>
            <template v-else>
              <li v-for="n in Math.max(1, cart.lines.value.length)" :key="n" class="flex justify-between gap-3" aria-hidden="true"><span class="skeleton h-4 w-2/3" /><span class="skeleton h-4 w-16" /></li>
            </template>
          </ul>
          <dl class="mt-4 space-y-1.5 border-t border-line pt-3 text-sm" aria-live="polite">
            <div class="flex justify-between"><dt class="text-muted">Subtotal</dt><dd class="tabular-nums">{{ quote ? money(quote.subtotal) : '—' }}</dd></div>
            <div class="flex justify-between">
              <dt class="text-muted">Domicilio</dt>
              <dd class="tabular-nums">{{ deliveryType === 'PICKUP' ? 'Gratis' : quote && zoneId ? (quote.deliveryCost ? money(quote.deliveryCost) : 'Gratis') : 'Elige zona' }}</dd>
            </div>
            <div class="flex items-baseline justify-between pt-1 text-base">
              <dt class="font-bold">Total</dt>
              <dd class="text-2xl font-bold tabular-nums">
                <Loader2 v-if="quoting" class="mr-1 inline h-4 w-4 animate-spin text-muted" aria-label="Actualizando" />{{ quote ? money(quote.total) : '—' }}
              </dd>
            </div>
            <p v-if="quote?.taxTotal" class="text-xs text-muted">Incluye IVA por {{ money(quote.taxTotal) }}</p>
          </dl>
          <ul v-if="quote?.issues.length" class="mt-3 space-y-1 text-sm text-danger" role="alert">
            <li v-for="(i, n) in quote.issues" :key="n" class="flex gap-1.5"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{{ i }}</li>
          </ul>
          <p v-if="quoteError" class="mt-3 text-sm text-danger" role="alert">{{ quoteError }}</p>

          <div v-if="formError.length" :id="`${uid}-errors`" tabindex="-1" class="mt-3 rounded-theme border border-danger/30 bg-danger/5 p-3 text-sm text-danger" role="alert">
            <p v-for="(m, i) in formError" :key="i" :class="i === 0 && 'font-semibold'">{{ m }}</p>
          </div>

          <div ref="turnstileEl" class="mt-3 empty:hidden" />

          <button type="submit" class="btn-primary mt-4 w-full text-base" :disabled="!!submitting || !quote || closedNoOrders">
            <Loader2 v-if="submitting === 'order'" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Lock v-else class="h-4 w-4" aria-hidden="true" />
            Confirmar pedido{{ quote ? ` · ${money(quote.total)}` : '' }}
          </button>
          <button
            v-if="s.features.whatsappOrder && s.whatsappPhone"
            type="button"
            class="btn-whatsapp mt-2 w-full"
            :disabled="!!submitting || !quote || closedNoOrders"
            @click="submit(true)"
          >
            <Loader2 v-if="submitting === 'wa'" class="h-4 w-4 animate-spin" aria-hidden="true" />
            Enviar pedido por WhatsApp
          </button>
          <p class="mt-3 text-center text-xs text-muted">Precios confirmados por la tienda al crear el pedido. Reservamos tus productos por un tiempo limitado.</p>
        </div>
      </aside>
    </form>
    <DataPolicyModal :open="policyOpen" :store-name="s.name" show-accept @close="policyOpen = false" @accept="dataPolicy = true; policyOpen = false" />
  </div>
</template>
