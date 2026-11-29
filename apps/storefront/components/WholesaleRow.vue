<script setup lang="ts">
import { money } from '~/utils/format';
import { ShoppingCart, Loader2, ChevronRight } from 'lucide-vue-next';
import type { ProductCard, ProductDetail } from '~/types/api';

/**
 * Fila compacta "Mayorista": cantidad rápida + unidad de venta (p. ej. "Paca x25").
 * Las unidades de venta se cargan al interactuar con la fila (sin N peticiones al cargar la página).
 */
const props = defineProps<{ product: ProductCard }>();
const { to } = useStoreLinks();
const load = useProductDetailLoader();
const { quickAdd, busy } = useQuickAdd();
const detail = ref<ProductDetail | null>(null);
const qty = ref(1);
const unitId = ref<string>('');
const soldOut = computed(() => props.product.availability === 'SOLD_OUT');
const href = computed(() => to(`/p/${props.product.slug}`));
const uid = useId();
const gt = useGlobalText();

const units = computed(() => (detail.value?.saleUnits ?? []).filter((u) => !(u.isDefault && u.factor === 1)));
const selected = computed(() => units.value.find((u) => u.id === unitId.value) ?? null);
const unitPrice = computed(() => (selected.value ? (selected.value.price ?? props.product.price * selected.value.factor) : props.product.price));

let loading: Promise<void> | null = null;
function prefetch() {
  if (detail.value || props.product.hasVariants || soldOut.value) return;
  loading ??= load(props.product.slug)
    .then((d) => {
      detail.value = d;
    })
    .catch(() => {
      loading = null;
    });
}

async function add() {
  await quickAdd(props.product, qty.value, unitId.value || null);
  qty.value = 1;
}
</script>

<template>
  <li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 sm:flex-nowrap" @pointerenter="prefetch" @focusin="prefetch" @touchstart.passive="prefetch">
    <NuxtLink :to="href" class="flex min-w-0 flex-1 items-center gap-3 rounded-theme-sm" :aria-label="product.name">
      <SmartImage :src="product.image?.url" :blur="product.image?.blurDataUrl" :alt="product.name" :name="product.name" :width="product.image?.width" :height="product.image?.height" ratio="1/1" sizes="56px" icon-size="sm" class="w-14 shrink-0 rounded-theme-sm" />
      <div class="min-w-0">
        <h3 class="truncate text-sm font-semibold text-ink sm:text-[15px]">{{ product.name }}</h3>
        <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span v-if="product.brand">{{ product.brand }}</span>
          <AvailabilityBadge :value="product.availability" :on-demand-days="product.onDemandDays" quiet />
        </div>
      </div>
    </NuxtLink>
    <div class="w-24 shrink-0 text-right sm:w-28">
      <p class="font-bold tabular-nums text-ink">{{ money(unitPrice) }}</p>
      <p class="text-[11px] text-muted">{{ selected ? selected.name : product.hasVariants ? 'desde' : 'por unidad' }}</p>
    </div>
    <div v-if="product.hasVariants || soldOut" class="flex w-full justify-end sm:w-auto">
      <NuxtLink :to="href" class="btn-outline !min-h-[40px] !py-2 text-xs">
        {{ soldOut ? 'Ver producto' : 'Ver opciones' }}
        <ChevronRight class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
    </div>
    <div v-else class="flex w-full items-center justify-end gap-2 sm:w-auto">
      <label :for="`${uid}-unit`" class="sr-only">Unidad de venta de {{ product.name }}</label>
      <select :id="`${uid}-unit`" v-model="unitId" class="input !min-h-[40px] !w-auto !py-1.5 !pr-8 text-sm" @focus="prefetch">
        <option value="">Unidad</option>
        <option v-for="u in units" :key="u.id" :value="u.id">{{ u.name }}</option>
      </select>
      <QtyStepper v-model="qty" size="sm" :label="`Cantidad de ${product.name}`" />
      <button type="button" class="btn-primary !min-h-[40px] !px-3 !py-2" :disabled="busy" :aria-label="`${gt('addToCart')} ${product.name} al carrito`" @click="add">
        <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <ShoppingCart v-else class="h-4 w-4" aria-hidden="true" />
        <span class="hidden sm:inline">{{ gt('addToCart') }}</span>
      </button>
    </div>
  </li>
</template>
