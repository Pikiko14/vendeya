<script setup lang="ts">
import { lineKey, MAX_QTY } from '~/utils/cart';
import { money } from '~/utils/format';
import { ShoppingBag, Trash2, AlertTriangle, ArrowRight } from 'lucide-vue-next';
import type { QuoteLine } from '~/types/api';

const cart = useCart();
const { to } = useStoreLinks();
const route = useRoute();

const quoteByKey = computed(() => {
  const m = new Map<string, QuoteLine>();
  for (const l of cart.quote.value?.lines ?? []) m.set(lineKey({ variantId: l.variantId, saleUnitId: l.saleUnitId }), l);
  return m;
});
// Una línea con unidad por defecto puede volver con saleUnitId del "Unidad" del API: buscar por variante.
const findQuote = (key: string, variantId: string) =>
  quoteByKey.value.get(key) ?? (cart.quote.value?.lines ?? []).find((l) => l.variantId === variantId && (!l.saleUnitId || l.factor === 1));

const lineName = (q?: QuoteLine) => (q ? q.productName : 'Producto');
const lineDetail = (q?: QuoteLine) => {
  if (!q) return '';
  const parts = [];
  if (q.variantTitle && q.variantTitle !== 'Única') parts.push(q.variantTitle);
  if (q.saleUnitName && q.saleUnitName !== 'Unidad') parts.push(q.saleUnitName);
  return parts.join(' · ');
};

watch(cart.open, (open) => {
  if (open && cart.lines.value.length && !cart.quote.value) cart.refreshQuote();
});
watch(() => route.fullPath, () => (cart.open.value = false));
const gt = useGlobalText();
const hasBlocking = computed(() => (cart.quote.value?.lines ?? []).some((l) => !l.available));
</script>

<template>
  <OverlayPanel :open="cart.open.value" side="right" :title="`${gt('cartTitle')} (${cart.count.value})`" @close="cart.open.value = false">
    <div v-if="!cart.lines.value.length" class="flex h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span class="flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft text-primary-text"><ShoppingBag class="h-7 w-7" aria-hidden="true" /></span>
      <p class="text-lg font-semibold">{{ gt('emptyCart') }}</p>
      <p class="text-sm text-muted">Agrega productos y aquí verás el total actualizado.</p>
      <button type="button" class="btn-primary mt-2" @click="cart.open.value = false">Seguir comprando</button>
    </div>

    <ul v-else class="divide-y divide-line px-5">
      <li v-for="l in cart.lines.value" :key="lineKey(l)" class="flex gap-3 py-4">
        <template v-for="q in [findQuote(lineKey(l), l.variantId)]" :key="`${lineKey(l)}-q`">
          <SmartImage :alt="lineName(q)" :name="lineName(q)" ratio="1/1" icon-size="sm" class="w-16 shrink-0 rounded-theme-sm" />
          <div class="min-w-0 flex-1">
            <template v-if="q">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="truncate font-semibold">{{ lineName(q) }}</p>
                  <p v-if="lineDetail(q)" class="text-sm text-muted">{{ lineDetail(q) }}</p>
                </div>
                <p class="shrink-0 font-bold tabular-nums">{{ money(q.total) }}</p>
              </div>
              <p class="text-xs text-muted tabular-nums">{{ money(q.unitPrice) }} c/u</p>
              <p v-if="q.issue" class="mt-1 flex items-start gap-1 text-xs font-medium text-danger"><AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{{ q.issue }}</p>
            </template>
            <div v-else class="space-y-2 py-1" aria-hidden="true"><div class="skeleton h-4 w-3/4" /><div class="skeleton h-3 w-1/3" /></div>
            <div class="mt-2 flex items-center justify-between">
              <QtyStepper :model-value="l.quantity" size="sm" :min="1" :max="MAX_QTY" :label="`Cantidad de ${lineName(q)}`" @update:model-value="(v: number) => cart.setQty(lineKey(l), v)" />
              <button type="button" class="icon-btn h-9 w-9 text-muted hover:text-danger" :aria-label="`Quitar ${lineName(q)} del carrito`" @click="cart.remove(lineKey(l))">
                <Trash2 class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </template>
      </li>
    </ul>

    <div v-if="cart.quoteError.value" class="mx-5 mb-4 rounded-theme border border-danger/30 bg-danger/5 p-3 text-sm text-danger" role="alert">
      {{ cart.quoteError.value }}
      <button type="button" class="mt-2 block font-semibold underline" @click="cart.clear()">Vaciar carrito</button>
    </div>

    <template v-if="cart.lines.value.length" #footer>
      <ul v-if="cart.quote.value?.issues.length" class="mb-3 space-y-1 text-sm text-danger" role="alert">
        <li v-for="(i, n) in cart.quote.value.issues" :key="n" class="flex gap-1"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{{ i }}</li>
      </ul>
      <div class="flex items-baseline justify-between">
        <span class="text-muted">Subtotal</span>
        <span class="text-xl font-bold tabular-nums" aria-live="polite">
          <span v-if="cart.quote.value && !cart.quoting.value">{{ money(cart.quote.value.subtotal) }}</span>
          <span v-else class="skeleton inline-block h-6 w-24 align-middle" aria-label="Calculando total" />
        </span>
      </div>
      <p class="mb-3 mt-0.5 text-xs text-muted">
        IVA incluido<template v-if="cart.quote.value?.taxTotal">: {{ money(cart.quote.value.taxTotal) }}</template>. El domicilio se calcula en el siguiente paso.
      </p>
      <NuxtLink :to="to('/checkout')" class="btn-primary w-full text-base" :class="(hasBlocking || !cart.quote.value) && 'pointer-events-none opacity-60'" :aria-disabled="hasBlocking || !cart.quote.value">
        {{ gt('checkoutCta') }} <ArrowRight class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
    </template>
  </OverlayPanel>
</template>
