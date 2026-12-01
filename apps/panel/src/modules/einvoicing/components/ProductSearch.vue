<script setup lang="ts">
import { Barcode, PencilLine, Search } from 'lucide-vue-next';
import { computed, ref, useId, watch } from 'vue';
import Spinner from '@/components/ui/Spinner.vue';
import { cn, debounce } from '@/lib/utils';
import { productsApi } from '@/modules/products/api';
import { formatCents } from '../api';
import { catalogOptions, exactCodeMatch, TAX_SHORT_LABELS, type CatalogOption, type CatalogProduct } from '../manualInvoice';

/**
 * Buscador del catálogo (combobox accesible). Flechas para moverse, Enter para agregar.
 * Lector de códigos: escribe rápido y envía Enter; si el texto coincide EXACTO con un código de
 * barras o SKU, la variante se agrega sin abrir la lista. Ctrl+Enter agrega una línea libre.
 */
const emit = defineEmits<{ pick: [option: CatalogOption]; free: [description: string]; notFound: [query: string] }>();
withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false });

const uid = useId();
const listId = `${uid}-list`;
const input = ref<HTMLInputElement | null>(null);
const query = ref('');
const options = ref<CatalogOption[]>([]);
const loading = ref(false);
const open = ref(false);
const active = ref(0);
let seq = 0;

async function fetchOptions(q: string): Promise<CatalogOption[]> {
  const mine = ++seq;
  loading.value = true;
  try {
    const page = await productsApi.list({ q, pageSize: 8 });
    const list = catalogOptions(page.items as CatalogProduct[]);
    if (mine === seq) options.value = list;
    return list;
  } catch {
    if (mine === seq) options.value = [];
    return [];
  } finally {
    if (mine === seq) loading.value = false;
  }
}

const search = debounce((q: string) => void fetchOptions(q), 250);
watch(query, (q) => {
  active.value = 0;
  if (q.trim().length < 2) {
    seq++;
    options.value = [];
    loading.value = false;
    return;
  }
  open.value = true;
  search(q.trim());
});

/** Opciones del listbox: resultados + «Línea libre». */
const items = computed(() => [...options.value.map((o) => ({ kind: 'option' as const, o })), { kind: 'free' as const, o: null }]);
const optionId = (i: number) => `${uid}-opt-${i}`;
const expanded = computed(() => open.value && query.value.trim().length >= 2);

function reset() {
  query.value = '';
  options.value = [];
  open.value = false;
  active.value = 0;
}

function choose(i: number) {
  const it = items.value[i];
  if (!it) return;
  if (it.kind === 'free') emit('free', query.value.trim());
  else emit('pick', it.o);
  reset();
  input.value?.focus();
}

async function onEnter(e: KeyboardEvent) {
  e.preventDefault();
  const q = query.value.trim();
  if (e.ctrlKey || e.metaKey) {
    emit('free', q);
    reset();
    return;
  }
  if (!q) return;
  // Lector de códigos: coincidencia exacta con lo ya cargado o consulta inmediata.
  const hit = exactCodeMatch(options.value, q) ?? (loading.value || !options.value.length ? exactCodeMatch(await fetchOptions(q), q) : null);
  if (hit) {
    emit('pick', hit);
    reset();
    return;
  }
  if (expanded.value && items.value.length > 1) return choose(active.value);
  if (!loading.value) emit('notFound', q);
}

function onKeydown(e: KeyboardEvent) {
  const n = items.value.length;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    open.value = true;
    active.value = (active.value + 1) % n;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    open.value = true;
    active.value = (active.value - 1 + n) % n;
  } else if (e.key === 'Enter') void onEnter(e);
  else if (e.key === 'Escape') {
    if (expanded.value) {
      e.stopPropagation();
      open.value = false;
    } else if (query.value) {
      e.stopPropagation();
      query.value = '';
    }
  }
}

watch(active, (i) => document.getElementById(optionId(i))?.scrollIntoView?.({ block: 'nearest' }));

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative" data-shortcut-scope="product-search">
    <label :for="`${uid}-input`" class="sr-only">Buscar producto por nombre, SKU o código de barras</label>
    <div class="flex h-10 items-center rounded-lg border border-border bg-surface shadow-sm transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/60">
      <Search class="ml-3 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      <input
        :id="`${uid}-input`"
        ref="input"
        v-model="query"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        :disabled="disabled"
        :aria-expanded="expanded"
        :aria-controls="listId"
        aria-autocomplete="list"
        :aria-activedescendant="expanded ? optionId(active) : undefined"
        placeholder="Buscar producto, SKU o escanear código…"
        class="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-fg placeholder:text-fg-muted/70 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:opacity-60"
        @keydown="onKeydown"
        @focus="open = true"
        @blur="open = false"
      />
      <Spinner v-if="loading" class="mr-2 h-4 w-4" />
      <span class="mr-2 hidden items-center gap-1 text-fg-muted sm:flex" aria-hidden="true">
        <Barcode class="h-4 w-4" />
        <span class="kbd">/</span>
      </span>
    </div>

    <ul
      v-show="expanded"
      :id="listId"
      role="listbox"
      aria-label="Productos encontrados"
      class="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-pop"
      @mousedown.prevent
    >
      <li v-if="!loading && !options.length" class="px-3 py-2 text-sm text-fg-muted" role="presentation">Sin productos para «{{ query.trim() }}».</li>
      <li
        v-for="(it, i) in items"
        :id="optionId(i)"
        :key="it.o?.id ?? 'free'"
        role="option"
        :aria-selected="i === active"
        :class="cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm', i === active ? 'bg-muted' : 'hover:bg-muted/60', it.kind === 'free' && 'border-t border-border')"
        @mousemove="active = i"
        @click="choose(i)"
      >
        <template v-if="it.kind === 'option'">
          <img v-if="it.o.thumbUrl" :src="it.o.thumbUrl" alt="" class="h-8 w-8 shrink-0 rounded-md object-cover" />
          <span v-else class="h-8 w-8 shrink-0 rounded-md bg-muted" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{{ it.o.name }}<span v-if="it.o.variantTitle" class="font-normal text-fg-muted"> · {{ it.o.variantTitle }}</span></span>
            <span class="block truncate text-xs text-fg-muted">
              SKU {{ it.o.sku }}<template v-if="it.o.barcode"> · {{ it.o.barcode }}</template> · {{ TAX_SHORT_LABELS[it.o.taxCode] }}<template v-if="it.o.available !== null"> · {{ it.o.available }} disp.</template>
            </span>
          </span>
          <span class="shrink-0 font-medium tabular-nums">{{ formatCents(it.o.priceCents) }}</span>
        </template>
        <template v-else>
          <PencilLine class="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">Línea libre<template v-if="query.trim()">: «{{ query.trim() }}»</template></span>
          <span class="hidden shrink-0 items-center gap-1 text-xs text-fg-muted sm:flex"><span class="kbd">Ctrl</span><span class="kbd">Enter</span></span>
        </template>
      </li>
    </ul>
  </div>
</template>
