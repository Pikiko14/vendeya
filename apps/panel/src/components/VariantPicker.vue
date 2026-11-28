<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Package, ScanBarcode, Search } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { http } from '@/lib/api';
import { notifyError } from '@/lib/notify';
import type { Paged } from '@/lib/types';
import { debounce } from '@/lib/utils';
import { productsApi, type ProductListItem } from '@/modules/products/api';
import BarcodeScanner from './BarcodeScanner.vue';
import Button from './ui/Button.vue';
import Input from './ui/Input.vue';

export interface PickedVariant {
  variantId: string;
  productId: string;
  productName: string;
  title: string;
  sku: string;
  price: number;
  salePrice: number | null;
  available: number;
  thumbUrl: string | null;
  saleUnit?: { id: string; name: string; factor: number } | null;
}

/** Buscador de variantes por nombre, SKU o código de barras (con cámara). */
const props = withDefaults(defineProps<{ placeholder?: string; autofocus?: boolean }>(), { placeholder: 'Buscar producto, SKU o código…' });
const emit = defineEmits<{ pick: [v: PickedVariant] }>();

const q = ref('');
const results = ref<ProductListItem[]>([]);
const open = ref(false);
const loading = ref(false);
const scan = ref(false);
const active = ref(0);
const root = ref<HTMLElement | null>(null);

const flat = computed<PickedVariant[]>(() =>
  results.value.flatMap((p) =>
    p.variants
      .filter((v) => v.active)
      .map((v) => ({
        variantId: v.id,
        productId: p.id,
        productName: p.name,
        title: v.title,
        sku: v.sku,
        price: v.price,
        salePrice: v.salePrice,
        available: v.available,
        thumbUrl: p.thumbUrl,
      })),
  ),
);

const search = debounce(async () => {
  const term = q.value.trim();
  if (term.length < 2) {
    results.value = [];
    return;
  }
  loading.value = true;
  try {
    results.value = (await productsApi.list({ q: term, pageSize: 10 })).items;
    active.value = 0;
    open.value = true;
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}, 250);
watch(q, search);

function pick(v: PickedVariant | undefined) {
  if (!v) return;
  emit('pick', v);
  q.value = '';
  results.value = [];
  open.value = false;
}

async function onScanned(code: string) {
  try {
    const r = await http.get<{ variant: { id: string; sku: string; title: string; product: { id: string; name: string } }; saleUnit: { id: string; name: string; factor: number } | null }>(
      '/inventory/lookup',
      { params: { code } },
    );
    const list = await http.get<Paged<ProductListItem>>('/products', { params: { q: r.variant.sku, pageSize: 5 } });
    const v = list.items.flatMap((p) => p.variants.map((x) => ({ p, x }))).find((e) => e.x.id === r.variant.id);
    pick({
      variantId: r.variant.id,
      productId: r.variant.product.id,
      productName: r.variant.product.name,
      title: r.variant.title,
      sku: r.variant.sku,
      price: v?.x.price ?? 0,
      salePrice: v?.x.salePrice ?? null,
      available: v?.x.available ?? 0,
      thumbUrl: v?.p.thumbUrl ?? null,
      saleUnit: r.saleUnit,
    });
  } catch (e) {
    notifyError(e, 'No encontramos ese código');
  }
}

function onKey(e: KeyboardEvent) {
  if (!open.value || !flat.value.length) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    active.value = (active.value + 1) % flat.value.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    active.value = (active.value - 1 + flat.value.length) % flat.value.length;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    pick(flat.value[active.value]);
  } else if (e.key === 'Escape') open.value = false;
}

function onDoc(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}
document.addEventListener('mousedown', onDoc);
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc));
</script>

<template>
  <div ref="root" class="relative">
    <div class="flex gap-2">
      <Input
        v-model="q"
        :placeholder="props.placeholder"
        aria-label="Buscar producto"
        role="combobox"
        :aria-expanded="open"
        :autofocus="autofocus"
        class="flex-1"
        @keydown="onKey"
        @focus="flat.length && (open = true)"
      >
        <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
      </Input>
      <Button variant="outline" size="icon" aria-label="Escanear código de barras" @click="scan = true"><ScanBarcode class="h-4 w-4" /></Button>
    </div>
    <div v-if="open && q.trim().length >= 2" class="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-pop" role="listbox">
      <p v-if="loading && !flat.length" class="px-3 py-4 text-center text-sm text-fg-muted">Buscando…</p>
      <p v-else-if="!flat.length" class="px-3 py-4 text-center text-sm text-fg-muted">Sin resultados</p>
      <button
        v-for="(v, i) in flat"
        :key="v.variantId"
        type="button"
        role="option"
        :aria-selected="i === active"
        :class="['flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm', i === active ? 'bg-muted' : '']"
        @mousemove="active = i"
        @click="pick(v)"
      >
        <img v-if="v.thumbUrl" :src="v.thumbUrl" alt="" class="h-9 w-9 shrink-0 rounded-md object-cover" />
        <span v-else class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-fg-muted"><Package class="h-4 w-4" /></span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium text-fg">{{ v.productName }}<span v-if="v.title !== 'Única'" class="text-fg-muted"> · {{ v.title }}</span></span>
          <span class="block truncate text-xs text-fg-muted">{{ v.sku }} · disponibles {{ v.available.toLocaleString('es-CO') }}</span>
        </span>
        <span class="text-right text-sm tabular-nums text-fg">{{ formatCOP(v.salePrice ?? v.price) }}</span>
      </button>
    </div>
    <BarcodeScanner v-model:open="scan" @detected="onScanned" />
  </div>
</template>
