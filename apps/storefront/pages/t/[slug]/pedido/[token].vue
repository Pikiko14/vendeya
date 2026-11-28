<script setup lang="ts">
import { money, dateTimeCO, timeCO } from '~/utils/format';
import { CheckCircle2, Copy, Upload, Loader2, Clock, XCircle, ImageUp, PackageCheck, Receipt } from 'lucide-vue-next';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, LIMITS, type OrderStatus } from '@vendeya/shared';
import type { OrderStatusData } from '~/types/api';

useSeoMeta({ title: 'Estado de tu pedido', robots: 'noindex, nofollow' });

const route = useRoute();
const { get, post } = useApi();
const { to } = useStoreLinks();
const { push } = useToast();
const token = computed(() => String(route.params.token ?? ''));
if (!/^[A-Za-z0-9_-]{20,40}$/.test(token.value)) throw createError({ statusCode: 404, statusMessage: 'Pedido no encontrado', fatal: true });

const { data: order, error, refresh } = await useAsyncData(() => `order:${token.value}`, () => get<OrderStatusData>(`/public/orders/${token.value}`));
if (error.value || !order.value) throw createError({ statusCode: 404, statusMessage: 'Pedido no encontrado', fatal: true });
const o = computed(() => order.value!);

const FINAL = ['DELIVERED', 'CANCELLED', 'RETURNED'];
const steps = computed<OrderStatus[]>(() => (o.value.deliveryType === 'PICKUP' ? ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'DELIVERED'] : ['PENDING', 'CONFIRMED', 'PREPARING', 'SHIPPED', 'DELIVERED']));
const stepIndex = computed(() => {
  const i = steps.value.indexOf(o.value.status as OrderStatus);
  if (i >= 0) return i;
  if (o.value.status === 'READY') return steps.value.indexOf('PREPARING') + 0.5;
  return -1;
});
const cancelled = computed(() => o.value.status === 'CANCELLED' || o.value.status === 'RETURNED');
const statusLabel = (s: string) => ORDER_STATUS_LABELS[s as OrderStatus] ?? s;
const stepLabel = (s: OrderStatus) => (s === 'READY' && o.value.deliveryType === 'PICKUP' ? 'Listo para recoger' : s === 'SHIPPED' ? 'En camino' : statusLabel(s));
const historyAt = (s: string) => o.value.history.find((h) => h.status === s)?.at;
const methodLabel = computed(() => (o.value.paymentMethod ? PAYMENT_METHOD_LABELS[o.value.paymentMethod] : ''));
const due = computed(() => Math.max(0, o.value.total - (o.value.paidTotal ?? 0)));
const needsPayment = computed(() => !cancelled.value && o.value.paymentMethod !== 'CASH_ON_DELIVERY' && o.value.paymentStatus !== 'PAID' && due.value > 0);
const reservationActive = computed(() => !!o.value.reservationExpiresAt && o.value.status === 'PENDING' && new Date(o.value.reservationExpiresAt).getTime() > Date.now());

// Actualización periódica mientras el pedido avanza.
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    if (!FINAL.includes(o.value.status) && document.visibilityState === 'visible') refresh();
  }, 20_000);
});
onBeforeUnmount(() => clearInterval(timer));

// ---------- WhatsApp ----------
const statusUrl = computed(() => (import.meta.client ? window.location.href.split('?')[0] : ''));
const waText = computed(() => {
  const items = o.value.items.map((i) => `• ${i.quantity} x ${i.productName}${i.variantTitle && i.variantTitle !== 'Única' ? ` (${i.variantTitle})` : ''}${i.saleUnitName && i.saleUnitName !== 'Unidad' ? ` · ${i.saleUnitName}` : ''} — ${money(i.total)}`);
  return [`¡Hola ${o.value.store.name}! Te escribo por mi pedido #${o.value.number}.`, '', ...items, '', `*Total: ${money(o.value.total)}*`, methodLabel.value ? `Pago: ${methodLabel.value}` : '', statusUrl.value ? `Ver pedido: ${statusUrl.value}` : '']
    .filter((x, i, a) => x !== '' || a[i - 1] !== '')
    .join('\n');
});
const wa = computed(() => waLink(o.value.store.whatsappPhone, waText.value));
const askWa = computed(() => route.query.wa === '1');

// ---------- Copiar datos de pago ----------
async function copy(text?: string) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    push('Copiado');
  } catch {
    push('No se pudo copiar');
  }
}

// ---------- Comprobante ----------
const file = ref<File | null>(null);
const preview = ref<string | null>(null);
const uploading = ref(false);
const uploadError = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
function pick(e: Event) {
  uploadError.value = null;
  const f = (e.target as HTMLInputElement).files?.[0] ?? null;
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = null;
  file.value = null;
  if (!f) return;
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(f.type)) {
    uploadError.value = 'Sube una foto o captura (JPG, PNG o WebP).';
    return;
  }
  if (f.size > LIMITS.maxImageBytes) {
    uploadError.value = 'La imagen pesa más de 5 MB. Toma una captura de pantalla e intenta de nuevo.';
    return;
  }
  file.value = f;
  preview.value = URL.createObjectURL(f);
}
async function upload() {
  if (!file.value) return;
  uploading.value = true;
  uploadError.value = null;
  try {
    const fd = new FormData();
    fd.append('file', file.value);
    await post(`/public/orders/${token.value}/payment-proof`, fd);
    push('¡Comprobante enviado! La tienda lo revisará.');
    file.value = null;
    if (preview.value) URL.revokeObjectURL(preview.value);
    preview.value = null;
    if (fileInput.value) fileInput.value.value = '';
    await refresh();
  } catch (e) {
    uploadError.value = apiError(e, 'No pudimos subir el comprobante. Intenta de nuevo.').messages.join(' ');
  } finally {
    uploading.value = false;
  }
}
onBeforeUnmount(() => preview.value && URL.revokeObjectURL(preview.value));
</script>

<template>
  <div v-if="order" class="wrap max-w-3xl py-d3">
    <!-- Encabezado -->
    <div class="text-center">
      <span class="mx-auto flex h-16 w-16 items-center justify-center rounded-full" :class="cancelled ? 'bg-zinc-200 text-zinc-700' : 'bg-emerald-100 text-emerald-700'">
        <XCircle v-if="cancelled" class="h-8 w-8" aria-hidden="true" />
        <CheckCircle2 v-else class="h-8 w-8" aria-hidden="true" />
      </span>
      <h1 class="mt-3 text-3xl font-bold">
        {{ cancelled ? `Pedido #${o.number} ${statusLabel(o.status).toLowerCase()}` : o.status === 'PENDING' ? `¡Recibimos tu pedido${o.customerName ? `, ${o.customerName}` : ''}!` : `Pedido #${o.number}` }}
      </h1>
      <p class="mt-1 text-muted">Pedido <strong class="text-ink">#{{ o.number }}</strong> · {{ dateTimeCO(o.createdAt) }} · {{ o.store.name }}</p>
      <p v-if="reservationActive" class="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-100 px-4 py-2 text-sm text-amber-900">
        <Clock class="h-4 w-4" aria-hidden="true" />
        Reservamos tus productos hasta las {{ timeCO(o.reservationExpiresAt) }}
        <span class="hidden sm:inline">(<CountdownTimer :ends-at="o.reservationExpiresAt" prefix="quedan" compact />)</span>
      </p>
    </div>

    <!-- Enviar por WhatsApp (flujo plan Gratis cuando el navegador bloqueó la ventana) -->
    <div v-if="askWa && wa" class="mt-d3 rounded-theme-lg border-2 border-[#128c4b] bg-[#128c4b]/5 p-d2 text-center">
      <p class="font-semibold">Último paso: envía tu pedido por WhatsApp para que la tienda lo confirme.</p>
      <a :href="wa" target="_blank" rel="noopener noreferrer" class="btn-whatsapp mt-3">Abrir WhatsApp y enviar</a>
    </div>

    <!-- Progreso -->
    <section class="panel mt-d3" aria-labelledby="st-title">
      <h2 id="st-title" class="mb-4 flex items-center gap-2 text-lg font-bold"><PackageCheck class="h-5 w-5 text-primary-text" aria-hidden="true" /> Estado: {{ statusLabel(o.status) }}</h2>
      <ol v-if="!cancelled" class="relative grid gap-4 sm:grid-cols-5 sm:gap-2">
        <li v-for="(s, i) in steps" :key="s" class="flex items-center gap-3 sm:flex-col sm:text-center" :aria-current="i === Math.floor(stepIndex) ? 'step' : undefined">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold transition"
            :class="i <= stepIndex ? 'border-primary bg-primary text-on-primary' : 'border-line bg-bg text-muted'"
          >
            <CheckCircle2 v-if="i < stepIndex" class="h-5 w-5" aria-hidden="true" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span>
            <span class="block text-sm font-semibold" :class="i <= stepIndex ? 'text-ink' : 'text-muted'">{{ stepLabel(s) }}</span>
            <span v-if="historyAt(s)" class="block text-xs text-muted">{{ dateTimeCO(historyAt(s)) }}</span>
          </span>
        </li>
      </ol>
      <p v-else class="text-muted">Este pedido fue {{ statusLabel(o.status).toLowerCase() }}. Si tienes dudas, escríbenos por WhatsApp.</p>
    </section>

    <!-- Pago -->
    <section v-if="needsPayment" class="panel mt-d2" aria-labelledby="pay-title">
      <h2 id="pay-title" class="mb-1 text-lg font-bold">Paga con {{ methodLabel }}</h2>
      <p class="text-muted">Transfiere <strong class="text-ink tabular-nums">{{ money(due) }}</strong> y sube la foto del comprobante.</p>
      <dl v-if="o.paymentInstructions" class="mt-3 divide-y divide-line rounded-theme border border-line">
        <div v-if="o.paymentInstructions.accountName" class="flex items-center justify-between gap-3 px-3 py-2.5">
          <dt class="text-sm text-muted">Titular</dt>
          <dd class="font-semibold">{{ o.paymentInstructions.accountName }}</dd>
        </div>
        <div v-if="o.paymentInstructions.accountKey" class="flex items-center justify-between gap-3 px-3 py-2.5">
          <dt class="text-sm text-muted">{{ o.paymentMethod === 'BRE_B' ? 'Llave Bre-B' : o.paymentMethod === 'TRANSFER' ? 'Cuenta' : 'Número' }}</dt>
          <dd class="flex items-center gap-2 font-mono font-semibold">
            {{ o.paymentInstructions.accountKey }}
            <button type="button" class="icon-btn h-9 w-9" :aria-label="`Copiar ${o.paymentInstructions.accountKey}`" @click="copy(o.paymentInstructions.accountKey)"><Copy class="h-4 w-4" aria-hidden="true" /></button>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-3 px-3 py-2.5">
          <dt class="text-sm text-muted">Valor</dt>
          <dd class="flex items-center gap-2 font-semibold tabular-nums">
            {{ money(due) }}
            <button type="button" class="icon-btn h-9 w-9" aria-label="Copiar valor" @click="copy(String(due))"><Copy class="h-4 w-4" aria-hidden="true" /></button>
          </dd>
        </div>
      </dl>
      <p v-if="o.paymentInstructions?.instructions" class="mt-3 whitespace-pre-line rounded-theme bg-surface p-3 text-sm">{{ o.paymentInstructions.instructions }}</p>

      <div class="mt-d2 border-t border-line pt-d2">
        <div v-if="o.proofUploaded && !file" class="mb-3 flex items-center gap-2 rounded-theme bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
          <CheckCircle2 class="h-5 w-5 shrink-0" aria-hidden="true" /> Recibimos tu comprobante. La tienda confirmará el pago pronto.
        </div>
        <label for="proof" class="label flex items-center gap-2"><Receipt class="h-4 w-4 text-primary-text" aria-hidden="true" /> {{ o.proofUploaded ? '¿Necesitas enviar otro comprobante?' : 'Comprobante de pago' }}</label>
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label class="btn-outline cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
            <ImageUp class="h-4 w-4" aria-hidden="true" /> Elegir foto
            <input id="proof" ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp,image/heic" class="sr-only" @change="pick" />
          </label>
          <img v-if="preview" :src="preview" alt="Vista previa del comprobante" class="h-20 w-20 rounded-theme object-cover ring-1 ring-line" />
          <button v-if="file" type="button" class="btn-primary" :disabled="uploading" @click="upload">
            <Loader2 v-if="uploading" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Upload v-else class="h-4 w-4" aria-hidden="true" />
            Enviar comprobante
          </button>
        </div>
        <p class="mt-1 text-xs text-muted">JPG, PNG o WebP de máximo 5 MB.</p>
        <p v-if="uploadError" class="field-error" role="alert">{{ uploadError }}</p>
      </div>
    </section>
    <section v-else-if="o.paymentMethod === 'CASH_ON_DELIVERY' && !cancelled" class="panel mt-d2">
      <h2 class="text-lg font-bold">Pago contraentrega</h2>
      <p class="mt-1 text-muted">Paga <strong class="text-ink tabular-nums">{{ money(o.total) }}</strong> al recibir tu pedido. Ten el valor exacto si es posible.</p>
    </section>

    <!-- Detalle -->
    <section class="panel mt-d2" aria-labelledby="det-title">
      <h2 id="det-title" class="mb-3 text-lg font-bold">Tu pedido</h2>
      <ul class="space-y-2 text-sm">
        <li v-for="(i, n) in o.items" :key="n" class="flex justify-between gap-3">
          <span><span class="font-semibold tabular-nums">{{ i.quantity }} ×</span> {{ i.productName }}<span v-if="i.variantTitle && i.variantTitle !== 'Única'" class="text-muted"> ({{ i.variantTitle }})</span><span v-if="i.saleUnitName && i.saleUnitName !== 'Unidad'" class="text-muted"> · {{ i.saleUnitName }}</span></span>
          <span class="shrink-0 tabular-nums">{{ money(i.total) }}</span>
        </li>
      </ul>
      <dl class="mt-3 space-y-1 border-t border-line pt-3 text-sm">
        <div class="flex justify-between"><dt class="text-muted">Subtotal</dt><dd class="tabular-nums">{{ money(o.subtotal) }}</dd></div>
        <div class="flex justify-between"><dt class="text-muted">{{ o.deliveryType === 'PICKUP' ? 'Recoge en tienda' : 'Domicilio' }}</dt><dd class="tabular-nums">{{ o.deliveryCost ? money(o.deliveryCost) : 'Gratis' }}</dd></div>
        <div class="flex justify-between text-base font-bold"><dt>Total</dt><dd class="tabular-nums">{{ money(o.total) }}</dd></div>
        <div v-if="o.paidTotal > 0" class="flex justify-between text-emerald-700"><dt>Pagado</dt><dd class="tabular-nums">{{ money(o.paidTotal) }}</dd></div>
      </dl>
    </section>

    <div class="mt-d3 flex flex-col gap-2 sm:flex-row sm:justify-center">
      <a v-if="wa" :href="wa" target="_blank" rel="noopener noreferrer" class="btn-whatsapp">Escribir a {{ o.store.name }} por WhatsApp</a>
      <NuxtLink :to="to('')" class="btn-outline">Volver a la tienda</NuxtLink>
    </div>
    <p class="mt-4 text-center text-xs text-muted">Guarda este enlace para consultar tu pedido. Esta página se actualiza sola.</p>
  </div>
</template>
