<script setup lang="ts">
import { formatCOP, TAX_CODES, type PosPaymentInput } from '@vendeya/shared';
import { FileText, History, Minus, Percent, Plus, ScanBarcode, Search, ShieldCheck, ShoppingBag, ShoppingCart, Trash2, TriangleAlert, UserRound, WifiOff, X } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import CustomerPicker from '@/components/pos/CustomerPicker.vue';
import MoneyInput from '@/components/pos/MoneyInput.vue';
import OpenRegister from '@/components/pos/OpenRegister.vue';
import PaymentDialog from '@/components/pos/PaymentDialog.vue';
import ReceiptDialog from '@/components/pos/ReceiptDialog.vue';
import ShiftSalesPanel from '@/components/pos/ShiftSalesPanel.vue';
import SupervisorDialog from '@/components/pos/SupervisorDialog.vue';
import VariantPicker from '@/components/pos/VariantPicker.vue';
import { getMeta, setMeta } from '@/db';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { timeAgo } from '@/lib/text';
import { bagsTaxText, cartTotals, checkDiscount, clampBags, findExact, initials, MAX_PLASTIC_BAGS, saleUnitPrice, searchProducts } from '@/pos/logic';
import { checkAdd, isSoldOut, maxLineQty, PosStockError, remainingFor, stockText } from '@/pos/stock';
import type { CartLine, PosCustomer, PosProduct, PosSaleUnit } from '@/pos/types';
import { usePosStore } from '@/stores/pos';
import { toast } from '@/stores/toast';

const pos = usePosStore();
const CART_KEY = 'pos:cart';

// ───────── Catálogo y búsqueda ─────────
const query = ref('');
const categoryId = ref<string | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);
const products = computed(() => pos.catalog?.products ?? []);
const categories = computed(() => (pos.catalog?.categories ?? []).filter((c) => products.value.some((p) => p.categoryId === c.id)));

/** Un mosaico por producto (las variantes se eligen al tocarlo). */
const tiles = computed(() => {
  const found = searchProducts(products.value, query.value, categoryId.value, 400);
  const groups = new Map<string, PosProduct[]>();
  for (const p of found) groups.set(p.productId, [...(groups.get(p.productId) ?? []), p]);
  return [...groups.values()].slice(0, 120).map((variants) => {
    const prices = variants.map((v) => v.price);
    const stock = variants.every((v) => v.stock === null) ? null : variants.reduce((s, v) => s + (v.stock ?? 0), 0);
    const soldOut = variants.every((v) => isSoldOut(v, pos.stockRules));
    const onDemand = variants.every((v) => v.onDemand);
    return { id: variants[0]!.productId, name: variants[0]!.name, imageUrl: variants[0]!.imageUrl, variants, minPrice: Math.min(...prices), maxPrice: Math.max(...prices), stock, soldOut, onDemand };
  });
});
const brokenImages = ref(new Set<string>());

// ───────── Carrito ─────────
const lines = ref<CartLine[]>([]);
const globalDiscount = ref(0);
const customer = shallowRef<PosCustomer | null>(null);
const documentType = ref<'NONE' | 'POS' | 'INVOICE'>('POS');
const approval = ref<{ token: string; amount: number } | null>(null);
const editing = ref<string | null>(null);
const showGlobal = ref(false);
const globalPct = ref(0);
const mobileCart = ref(false);
/** Bolsas plásticas de la venta (solo si el comercio tiene el impuesto activado). No cambia el total. */
const plasticBags = ref(0);
const bagsText = computed(() => bagsTaxText(plasticBags.value, pos.bagRate));
function setBags(n: unknown) {
  plasticBags.value = clampBags(n);
}

const totalsResult = computed(() => {
  try {
    return { ok: true as const, t: cartTotals(lines.value, globalDiscount.value) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : 'Totales inválidos' };
  }
});
const totals = computed(() => (totalsResult.value.ok ? totalsResult.value.t : null));
const itemsCount = computed(() => lines.value.reduce((s, l) => s + l.quantity, 0));
const discount = computed(() =>
  totals.value
    ? checkDiscount(totals.value, { thresholdPct: pos.settings.discountSupervisorPct, online: isOnline.value, approval: approval.value })
    : null,
);

const einvoicingReady = computed(() => pos.settings.einvoicingReady);
watch(
  einvoicingReady,
  (ready) => {
    if (!ready) documentType.value = 'NONE';
    else if (documentType.value === 'NONE') documentType.value = pos.settings.defaultDocument === 'INVOICE' ? 'POS' : pos.settings.defaultDocument;
  },
  { immediate: true },
);
const invoiceProblem = computed(() => {
  if (documentType.value !== 'INVOICE') return null;
  if (!isOnline.value) return 'La factura electrónica requiere conexión. Usa el documento POS.';
  if (!customer.value) return 'Elige un cliente con datos fiscales.';
  if (!customer.value.document && !customer.value.hasFiscalData) return 'El cliente no tiene datos fiscales (cédula o NIT).';
  return null;
});

/** Mensajes de existencias por línea (o por producto recién intentado). */
const stockMsg = ref<Record<string, string>>({});
const productById = computed(() => new Map(products.value.map((p) => [p.variantId, p])));

function addProduct(p: PosProduct, unit: PosSaleUnit | null): boolean {
  const key = `${p.variantId}:${unit?.id ?? ''}`;
  const check = checkAdd(p, unit, 1, lines.value, pos.stockRules);
  if (!check.ok) {
    stockMsg.value = { ...stockMsg.value, [key]: check.message! };
    toast.warning('Sin existencias suficientes', check.message!);
    return false;
  }
  const { [key]: _drop, ...rest } = stockMsg.value;
  stockMsg.value = check.warning ? { ...rest, [key]: check.warning } : rest;
  if (check.warning) toast.warning('Venta sin stock', check.warning);
  const existing = lines.value.find((l) => l.key === key);
  if (existing) existing.quantity = Math.min(100_000, existing.quantity + 1);
  else
    lines.value.push({
      key,
      productId: p.productId,
      variantId: p.variantId,
      ...(unit ? { saleUnitId: unit.id } : {}),
      factor: unit?.factor ?? 1,
      name: p.name,
      variantTitle: p.variantTitle,
      unitName: unit ? `${unit.name} ×${unit.factor}` : null,
      sku: p.sku,
      unitPrice: saleUnitPrice(p, unit),
      quantity: 1,
      discount: 0,
      taxCode: p.taxCode,
    });
  return true;
}

/** Texto de existencias de una línea en su unidad de venta ("1 Caja (24) · quedan 30 und."). */
function lineStock(l: CartLine): string {
  const p = productById.value.get(l.variantId);
  if (!p) return '';
  const remaining = remainingFor(p, lines.value);
  if (remaining !== null && remaining <= 0 && !pos.stockRules.allowOversell) return 'Llevas todas las unidades disponibles';
  return stockText(p, remaining, l.factor > 1 ? { name: l.unitName?.replace(/ ×\d+$/, '') ?? 'und.', factor: l.factor, qty: l.quantity } : null);
}
function lineMax(l: CartLine): number {
  const p = productById.value.get(l.variantId);
  return (p && maxLineQty(p, l, lines.value, pos.stockRules)) ?? 100_000;
}

const picker = shallowRef<{ title: string; variants: PosProduct[] } | null>(null);
function onTile(t: (typeof tiles.value)[number]) {
  if (t.soldOut) {
    toast.warning('Agotado', `${t.name} no tiene existencias en esta sede.`);
    return;
  }
  if (t.variants.length === 1 && !t.variants[0]!.saleUnits.length) addProduct(t.variants[0]!, null);
  else picker.value = { title: t.name, variants: t.variants };
}

function setQty(l: CartLine, q: number) {
  if (q <= 0) return removeLine(l);
  const wanted = Math.min(100_000, Math.round(q));
  const p = productById.value.get(l.variantId);
  const others = lines.value.filter((x) => x.variantId === l.variantId && x.key !== l.key).reduce((s, x) => s + x.quantity * x.factor, 0);
  const check = p ? checkAdd(p, { factor: l.factor }, wanted, lines.value.filter((x) => x.key !== l.key), pos.stockRules) : null;
  const { [l.key]: _drop, ...rest } = stockMsg.value;
  if (check && !check.ok) {
    // Se ajusta al máximo disponible (en la unidad de la línea) con un mensaje junto a la línea.
    const max = Math.max(0, Math.floor(((check.available ?? 0) - others) / l.factor));
    stockMsg.value = { ...rest, [l.key]: check.message! };
    if (max <= 0) return removeLine(l, check.message!);
    l.quantity = max;
  } else {
    stockMsg.value = check?.warning ? { ...rest, [l.key]: check.warning } : rest;
    l.quantity = wanted;
  }
  if (l.discount > l.unitPrice * l.quantity) l.discount = l.unitPrice * l.quantity;
}
function removeLine(l: CartLine, keepMsg?: string) {
  lines.value = lines.value.filter((x) => x.key !== l.key);
  if (!keepMsg) {
    const { [l.key]: _drop, ...rest } = stockMsg.value;
    stockMsg.value = rest;
  } else toast.warning('Sin existencias', keepMsg);
}
function setLineDiscountPct(l: CartLine, pct: number) {
  l.discount = Math.round((l.unitPrice * l.quantity * Math.min(100, Math.max(0, pct))) / 100);
}
function applyGlobalPct() {
  const base = totals.value ? totals.value.subtotal - totals.value.lineDiscounts : 0;
  globalDiscount.value = Math.round((base * Math.min(100, Math.max(0, globalPct.value))) / 100);
}
function clearCart() {
  lines.value = [];
  globalDiscount.value = 0;
  globalPct.value = 0;
  customer.value = null;
  approval.value = null;
  editing.value = null;
  showGlobal.value = false;
  stockMsg.value = {};
  plasticBags.value = 0;
  if (einvoicingReady.value && documentType.value === 'INVOICE') documentType.value = 'POS';
}

// Carrito persistido: una recarga o un corte de luz no pierde la venta en curso.
let restoring = true;
onMounted(async () => {
  const saved = await getMeta<{ sessionClientId: string; lines: CartLine[]; globalDiscount: number; customer: PosCustomer | null; plasticBags?: number }>(CART_KEY);
  if (saved && saved.sessionClientId === pos.session?.clientId) {
    lines.value = saved.lines.map((l) => ({ ...l, factor: l.factor ?? 1 }));
    globalDiscount.value = saved.globalDiscount;
    customer.value = saved.customer;
    plasticBags.value = clampBags(saved.plasticBags ?? 0);
  }
  restoring = false;
});
watch(
  [lines, globalDiscount, customer, plasticBags],
  () => {
    if (restoring || !pos.session) return;
    void setMeta(
      CART_KEY,
      JSON.parse(JSON.stringify({ sessionClientId: pos.session.clientId, lines: lines.value, globalDiscount: globalDiscount.value, customer: customer.value, plasticBags: plasticBags.value })),
    );
  },
  { deep: true },
);

// ───────── Lector de código de barras ─────────
function handleCode(raw: string): boolean {
  const p = findExact(products.value, raw);
  if (!p) return false;
  if (!addProduct(p, null)) return true;
  if (navigator.vibrate) navigator.vibrate(40);
  return true;
}

function onSearchEnter() {
  const q = query.value.trim();
  if (!q) return;
  if (handleCode(q)) {
    query.value = '';
    return;
  }
  const only = tiles.value.length === 1 ? tiles.value[0]! : null;
  if (only) {
    onTile(only);
    query.value = '';
  } else if (!tiles.value.length) toast.warning('Producto no encontrado', `No hay productos con «${q}».`);
}

// Lectores USB/Bluetooth escriben muy rápido y terminan con Enter: se capturan fuera de los campos.
let buffer = '';
let lastKeyAt = 0;
const shiftOpen = ref(false);
function closeShift() {
  shiftOpen.value = false;
  void nextTick(() => searchEl.value?.focus());
}

function onKeydown(e: KeyboardEvent) {
  if (document.querySelector('[data-pos-modal]') || shiftOpen.value) return;
  if (e.key === 'F4') {
    e.preventDefault();
    shiftOpen.value = true;
    return;
  }
  if (e.key === 'F2') {
    e.preventDefault();
    searchEl.value?.focus();
    return;
  }
  if (e.key === 'F9') {
    e.preventDefault();
    startCheckout();
    return;
  }
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  const now = Date.now();
  if (now - lastKeyAt > 60) buffer = '';
  lastKeyAt = now;
  if (e.key === 'Enter') {
    if (buffer.length >= 3) {
      e.preventDefault();
      const code = buffer;
      buffer = '';
      if (!handleCode(code)) toast.warning('Código no encontrado', code);
    }
    return;
  }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buffer += e.key;
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  void nextTick(() => searchEl.value?.focus());
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

// ───────── Cobro ─────────
const customerOpen = ref(false);
const supervisorOpen = ref(false);
const paymentOpen = ref(false);
const paying = ref(false);
const receiptFor = ref<string | null>(null);

function startCheckout() {
  if (!lines.value.length || !totals.value) return;
  if (!totalsResult.value.ok) return toast.error('Revisa el carrito', totalsResult.value.message);
  if (totals.value.total <= 0) return toast.error('El total debe ser mayor a cero');
  if (invoiceProblem.value) return toast.error('Factura electrónica', invoiceProblem.value);
  const d = discount.value!;
  if (d.blocked) return toast.error('Descuento bloqueado sin conexión', d.message ?? undefined);
  if (d.requiresApproval && !d.approved) {
    supervisorOpen.value = true;
    return;
  }
  paymentOpen.value = true;
}

function onApproved(token: string) {
  approval.value = { token, amount: discount.value?.discountTotal ?? 0 };
  supervisorOpen.value = false;
  paymentOpen.value = true;
}

async function pay(payments: PosPaymentInput[]) {
  paying.value = true;
  try {
    const sale = await pos.checkout({
      lines: lines.value,
      globalDiscount: globalDiscount.value,
      payments,
      customer: customer.value,
      document: documentType.value,
      ...(discount.value?.requiresApproval && approval.value ? { supervisorApproval: approval.value.token } : {}),
      ...(pos.bagsEnabled && plasticBags.value ? { plasticBags: plasticBags.value } : {}),
    });
    paymentOpen.value = false;
    mobileCart.value = false;
    clearCart();
    receiptFor.value = sale.clientId;
  } catch (e) {
    if (e instanceof PosStockError) {
      // El carrito se conserva; la existencia local ya quedó con lo que informó el servidor.
      paymentOpen.value = false;
      const d = e.details;
      const line = d ? lines.value.find((l) => l.variantId === d.variantId) : null;
      if (line) stockMsg.value = { ...stockMsg.value, [line.key]: e.message };
      toast.error('No hay stock suficiente', d ? `${d.name}: disponible ${d.available} und. en la sede (pediste ${d.requested}). Ajusta la cantidad.` : e.message);
    } else toast.error('No se pudo registrar la venta', e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
  } finally {
    paying.value = false;
  }
}

function closeReceipt() {
  receiptFor.value = null;
  void nextTick(() => searchEl.value?.focus());
}
</script>

<template>
  <OpenRegister v-if="!pos.session" />
  <div v-else class="flex min-h-0 min-w-0 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_400px]">
    <!-- Catálogo -->
    <section class="flex min-h-0 flex-1 flex-col">
      <div class="space-y-2 border-b border-border bg-surface p-3">
        <div class="flex gap-2">
        <form class="relative min-w-0 flex-1" @submit.prevent="onSearchEnter">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" />
          <input
            ref="searchEl"
            v-model="query"
            class="input pl-11 pr-24"
            placeholder="Buscar o escanear código (F2)"
            autocomplete="off"
            enterkeyhint="search"
            aria-label="Buscar producto o escanear código de barras"
            data-testid="pos-search"
          />
          <span class="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1 text-xs text-fg-muted"><ScanBarcode class="h-4 w-4" /> Enter</span>
        </form>
        <button class="btn-secondary shrink-0 px-3" title="Ventas del turno (F4)" aria-label="Ventas del turno (F4)" data-testid="open-shift" @click="shiftOpen = true">
          <History class="h-5 w-5" /> <span class="hidden md:inline">Ventas del turno</span>
          <kbd class="hidden rounded border border-border px-1 text-xs text-fg-muted md:inline">F4</kbd>
          <span v-if="pos.pendingOps.some((o) => o.kind === 'sale')" class="rounded-full bg-accent px-1.5 text-xs text-white">{{ pos.pendingOps.filter((o) => o.kind === 'sale').length }}</span>
        </button>
        </div>
        <div class="scrollbar-none -mx-3 flex gap-2 overflow-x-auto px-3">
          <button class="chip min-h-11 shrink-0 px-3 text-sm" :class="!categoryId ? 'bg-primary text-primary-fg' : 'bg-muted text-fg'" @click="categoryId = null">Todo</button>
          <button v-for="c in categories" :key="c.id" class="chip min-h-11 shrink-0 px-3 text-sm" :class="categoryId === c.id ? 'bg-primary text-primary-fg' : 'bg-muted text-fg'" @click="categoryId = c.id">{{ c.name }}</button>
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-3">
        <div v-if="!pos.catalog" class="flex flex-col items-center py-16 text-center text-fg-muted">
          <WifiOff v-if="!isOnline" class="mb-2 h-8 w-8" />
          <p>{{ pos.catalogLoading ? 'Descargando catálogo de la sede…' : isOnline ? pos.catalogError || 'Sin catálogo' : 'Sin catálogo guardado. Conéctate para descargarlo.' }}</p>
          <button v-if="isOnline && !pos.catalogLoading" class="btn-secondary mt-3" @click="pos.refreshCatalog()">Reintentar</button>
        </div>
        <template v-else>
          <p class="mb-2 text-xs text-fg-muted">Catálogo {{ timeAgo(pos.catalog.savedAt) }} · {{ pos.catalog.products.length }} referencias</p>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            <button
              v-for="t in tiles"
              :key="t.id"
              class="card relative flex flex-col overflow-hidden text-left active:scale-[0.98]"
              :class="t.soldOut && 'cursor-not-allowed opacity-50'"
              :aria-disabled="t.soldOut"
              :data-product="t.name"
              @click="onTile(t)"
            >
              <span v-if="t.soldOut" class="absolute left-2 top-2 z-10 rounded-md bg-danger px-2 py-0.5 text-xs font-bold text-white">Agotado</span>
              <div class="flex aspect-[4/3] w-full items-center justify-center bg-muted">
                <img v-if="t.imageUrl && !brokenImages.has(t.id)" :src="t.imageUrl" alt="" loading="lazy" class="h-full w-full object-cover" @error="brokenImages = new Set([...brokenImages, t.id])" />
                <span v-else class="text-2xl font-bold text-fg-muted">{{ initials(t.name) }}</span>
              </div>
              <div class="flex flex-1 flex-col p-2">
                <p class="line-clamp-2 text-sm font-semibold leading-tight">{{ t.name }}</p>
                <p class="mt-auto pt-1 text-sm font-bold text-primary tabular-nums">{{ t.minPrice === t.maxPrice ? formatCOP(t.minPrice) : `${formatCOP(t.minPrice)} – ${formatCOP(t.maxPrice)}` }}</p>
                <p class="text-xs" :class="t.stock !== null && t.stock <= 0 && !t.onDemand ? 'text-danger' : 'text-fg-muted'" data-stock>
                  <template v-if="t.variants.length > 1">{{ t.variants.length }} variantes · </template>
                  <template v-if="t.onDemand">Bajo pedido</template>
                  <template v-else-if="t.stock !== null">{{ t.stock > 0 ? `Quedan ${t.stock} und.` : pos.stockRules.allowOversell ? 'Sin stock (se permite vender)' : 'Agotado' }}</template>
                </p>
              </div>
            </button>
          </div>
          <p v-if="!tiles.length" class="py-10 text-center text-fg-muted">Sin resultados</p>
        </template>
      </div>
      <!-- Barra inferior en pantallas pequeñas -->
      <button v-if="lines.length" class="flex items-center justify-between gap-2 border-t border-border bg-primary px-4 py-3 text-primary-fg lg:hidden" @click="mobileCart = true">
        <span class="flex items-center gap-2 font-semibold"><ShoppingCart class="h-5 w-5" /> {{ itemsCount }} artículos</span>
        <span class="text-lg font-bold tabular-nums">{{ formatCOP(totals?.total ?? 0) }}</span>
      </button>
    </section>

    <!-- Carrito -->
    <aside
      class="min-h-0 flex-col border-l border-border bg-surface"
      :class="mobileCart ? 'fixed inset-0 z-40 flex lg:static lg:z-auto' : 'hidden lg:flex'"
      aria-label="Carrito"
    >
      <div class="flex items-center gap-2 border-b border-border p-3">
        <button class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border px-3 text-left hover:bg-muted" data-testid="pos-customer" @click="customerOpen = true">
          <UserRound class="h-5 w-5 shrink-0 text-fg-muted" />
          <span class="min-w-0 flex-1 truncate text-sm">
            <template v-if="customer"><strong>{{ customer.name }}</strong><span v-if="customer.document" class="text-fg-muted"> · {{ customer.document }}</span></template>
            <span v-else class="text-fg-muted">Consumidor final (agregar cliente)</span>
          </span>
        </button>
        <button v-if="customer" class="flex h-11 w-11 items-center justify-center rounded-xl text-fg-muted hover:bg-muted" aria-label="Quitar cliente" @click="customer = null"><X class="h-5 w-5" /></button>
        <button class="flex h-11 w-11 items-center justify-center rounded-xl text-fg-muted hover:bg-muted lg:hidden" aria-label="Volver al catálogo" @click="mobileCart = false"><X class="h-5 w-5" /></button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <p v-if="!lines.length" class="p-8 text-center text-fg-muted">Escanea o toca un producto para empezar.</p>
        <div v-for="l in lines" :key="l.key" class="border-b border-border p-3" :data-line="l.name">
          <div class="flex items-start gap-2">
            <button class="min-w-0 flex-1 text-left" :aria-expanded="editing === l.key" @click="editing = editing === l.key ? null : l.key">
              <p class="truncate font-semibold">{{ l.name }}</p>
              <p class="truncate text-xs text-fg-muted">{{ [l.variantTitle, l.unitName, formatCOP(l.unitPrice)].filter(Boolean).join(' · ') }}</p>
              <p v-if="lineStock(l)" class="text-xs text-fg-muted" data-line-stock>{{ lineStock(l) }}</p>
              <p v-if="l.discount" class="text-xs font-medium text-success">Descuento −{{ formatCOP(l.discount) }}</p>
            </button>
            <div class="inline-flex items-center rounded-lg border border-border" role="group" :aria-label="`Cantidad de ${l.name}`">
              <button class="flex h-11 w-11 items-center justify-center" :aria-label="`Restar ${l.name}`" @click="setQty(l, l.quantity - 1)"><Minus class="h-4 w-4" /></button>
              <input
                :value="l.quantity"
                type="number"
                inputmode="numeric"
                class="h-11 w-12 border-x border-border bg-transparent text-center font-bold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                :aria-label="`Cantidad de ${l.name}`"
                @focus="($event.target as HTMLInputElement).select()"
                @change="setQty(l, Number(($event.target as HTMLInputElement).value))"
              />
              <button class="flex h-11 w-11 items-center justify-center disabled:opacity-40" :disabled="l.quantity >= lineMax(l)" :aria-label="`Sumar ${l.name}`" @click="setQty(l, l.quantity + 1)"><Plus class="h-4 w-4" /></button>
            </div>
            <p class="w-24 shrink-0 text-right font-bold tabular-nums">{{ formatCOP(l.unitPrice * l.quantity - l.discount) }}</p>
          </div>
          <p v-if="stockMsg[l.key]" class="mt-1 text-xs font-medium" :class="pos.stockRules.allowOversell ? 'text-warning' : 'text-danger'" role="alert" data-stock-msg>{{ stockMsg[l.key] }}</p>
          <div v-if="editing === l.key" class="mt-2 flex flex-wrap items-end gap-2 rounded-xl bg-muted p-2">
            <div class="min-w-32 flex-1">
              <label class="label" :for="`disc-${l.key}`">Descuento de la línea</label>
              <MoneyInput :id="`disc-${l.key}`" v-model="l.discount" />
            </div>
            <button v-for="p in [5, 10, 20]" :key="p" class="btn-secondary min-h-12 px-3 text-sm" @click="setLineDiscountPct(l, p)">{{ p }} %</button>
            <button class="btn-ghost min-h-12 px-3 text-danger" :aria-label="`Quitar ${l.name}`" @click="removeLine(l)"><Trash2 class="h-5 w-5" /></button>
            <p class="w-full text-xs text-fg-muted">{{ TAX_CODES[l.taxCode].label }}<template v-if="l.sku"> · {{ l.sku }}</template></p>
          </div>
        </div>
      </div>

      <div class="space-y-2 border-t border-border p-3">
        <div v-if="showGlobal" class="flex items-end gap-2 rounded-xl bg-muted p-2">
          <div class="flex-1">
            <label class="label" for="global-disc">Descuento global ($)</label>
            <MoneyInput id="global-disc" v-model="globalDiscount" />
          </div>
          <div class="w-20">
            <label class="label" for="global-pct">%</label>
            <input id="global-pct" v-model.number="globalPct" type="number" min="0" max="100" class="input px-2 text-center" @change="applyGlobalPct" />
          </div>
        </div>

        <div class="flex flex-wrap gap-1" role="radiogroup" aria-label="Documento">
          <template v-if="einvoicingReady">
            <button role="radio" :aria-checked="documentType === 'POS'" class="chip min-h-11 flex-1 justify-center px-2" :class="documentType === 'POS' ? 'bg-primary text-primary-fg' : 'bg-muted'" @click="documentType = 'POS'">
              <FileText class="h-3.5 w-3.5" /> Documento POS (consumidor final)
            </button>
            <button role="radio" :aria-checked="documentType === 'INVOICE'" class="chip min-h-11 flex-1 justify-center px-2" :class="documentType === 'INVOICE' ? 'bg-primary text-primary-fg' : 'bg-muted'" :disabled="!isOnline" aria-label="Factura electrónica" :title="isOnline ? '' : 'Requiere conexión'" @click="documentType = 'INVOICE'">
              <FileText class="h-3.5 w-3.5" /> Factura electrónica
            </button>
          </template>
          <p v-else class="text-xs text-fg-muted">Sin documento electrónico: la facturación electrónica no está habilitada en el comercio.</p>
        </div>
        <p v-if="invoiceProblem" class="text-xs font-medium text-warning">{{ invoiceProblem }}</p>

        <div v-if="pos.bagsEnabled" class="rounded-xl bg-muted p-2" data-testid="pos-bags">
          <div class="flex items-center gap-2">
            <ShoppingBag class="h-5 w-5 shrink-0 text-fg-muted" aria-hidden="true" />
            <label for="pos-bags-count" class="flex-1 text-sm font-medium">Bolsas plásticas</label>
            <div class="inline-flex items-center rounded-lg border border-border bg-surface" role="group" aria-label="Bolsas plásticas">
              <button class="flex h-11 w-11 items-center justify-center disabled:opacity-40" :disabled="plasticBags <= 0" aria-label="Restar una bolsa" data-testid="pos-bags-minus" @click="setBags(plasticBags - 1)"><Minus class="h-4 w-4" /></button>
              <input
                id="pos-bags-count"
                :value="plasticBags"
                type="number"
                inputmode="numeric"
                min="0"
                :max="MAX_PLASTIC_BAGS"
                class="h-11 w-12 border-x border-border bg-transparent text-center font-bold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                data-testid="pos-bags-input"
                @focus="($event.target as HTMLInputElement).select()"
                @change="setBags(($event.target as HTMLInputElement).value)"
              />
              <button class="flex h-11 w-11 items-center justify-center disabled:opacity-40" :disabled="plasticBags >= MAX_PLASTIC_BAGS" aria-label="Sumar una bolsa" data-testid="pos-bags-plus" @click="setBags(plasticBags + 1)"><Plus class="h-4 w-4" /></button>
            </div>
          </div>
          <p v-if="plasticBags" class="mt-1 text-xs text-fg-muted" aria-live="polite" data-testid="pos-bags-text">{{ bagsText }}. No cambia el total: para cobrarla, agrega el producto «Bolsa plástica».</p>
        </div>

        <dl v-if="totals" class="space-y-0.5 text-sm">
          <div class="flex justify-between"><dt class="text-fg-muted">Subtotal</dt><dd class="tabular-nums">{{ formatCOP(totals.subtotal) }}</dd></div>
          <div v-if="totals.lineDiscounts" class="flex justify-between text-success"><dt>Descuentos de línea</dt><dd class="tabular-nums">−{{ formatCOP(totals.lineDiscounts) }}</dd></div>
          <div v-if="totals.globalDiscount" class="flex justify-between text-success"><dt>Descuento global</dt><dd class="tabular-nums">−{{ formatCOP(totals.globalDiscount) }}</dd></div>
          <div class="flex items-baseline justify-between pt-1"><dt class="text-lg font-bold">Total</dt><dd class="text-3xl font-extrabold tabular-nums" data-testid="cart-total">{{ formatCOP(totals.total) }}</dd></div>
        </dl>
        <p v-else-if="!totalsResult.ok" class="text-sm font-medium text-danger">{{ totalsResult.message }}</p>

        <p v-if="discount?.message" class="flex items-start gap-1.5 rounded-lg p-2 text-xs font-medium" :class="discount.blocked ? 'bg-danger/10 text-danger' : 'bg-warning/15 text-warning'" data-testid="discount-warning">
          <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0" /> {{ discount.message }}
        </p>
        <p v-else-if="discount?.approved" class="flex items-center gap-1.5 text-xs font-medium text-success"><ShieldCheck class="h-4 w-4" /> Descuento aprobado por supervisor</p>

        <div class="grid grid-cols-[auto_auto_1fr] gap-2">
          <button class="btn-secondary px-3" :class="showGlobal && 'border-primary text-primary'" aria-label="Descuento global" title="Descuento global" @click="showGlobal = !showGlobal"><Percent class="h-5 w-5" /></button>
          <button class="btn-secondary px-3" :disabled="!lines.length" aria-label="Vaciar carrito" title="Vaciar carrito" @click="clearCart"><Trash2 class="h-5 w-5" /></button>
          <button class="btn-primary text-lg" :disabled="!lines.length || !totals || !!discount?.blocked || paying" data-testid="pos-charge" @click="startCheckout">
            Cobrar {{ formatCOP(totals?.total ?? 0) }} <span class="hidden text-xs font-normal opacity-80 xl:inline">F9</span>
          </button>
        </div>
      </div>
    </aside>

    <VariantPicker v-if="picker" :title="picker.title" :variants="picker.variants" :lines="lines" @close="picker = null" @pick="(p, u) => { if (addProduct(p, u)) picker = null; }" />
    <CustomerPicker v-if="customerOpen" @close="customerOpen = false" @select="(c) => { customer = c; customerOpen = false; }" />
    <SupervisorDialog v-if="supervisorOpen && discount" action="discount" :amount="discount.discountTotal" @close="supervisorOpen = false" @approved="onApproved" />
    <PaymentDialog v-if="paymentOpen && totals" :total="totals.total" :busy="paying" @close="paymentOpen = false" @pay="pay" />
    <ReceiptDialog v-if="receiptFor" :client-id="receiptFor" new-sale @close="closeReceipt" />
    <ShiftSalesPanel v-if="shiftOpen" @close="closeShift" />
  </div>
</template>
