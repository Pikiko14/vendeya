<script setup lang="ts">
import { Loader2, Search, X } from 'lucide-vue-next';
import { onBeforeUnmount, ref, useId, watch } from 'vue';
import { productsApi } from '@/modules/products/api';

/** Busca un producto por nombre y devuelve su slug (enlace de un banner). */
const model = defineModel<string | undefined>();
const props = defineProps<{ label?: string; invalid?: boolean; dataField?: string }>();
const id = useId();
const q = ref('');
const results = ref<{ slug: string; name: string; thumbUrl: string | null }[]>([]);
const loading = ref(false);
const open = ref(false);
const chosenName = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

watch(q, (v) => {
  clearTimeout(timer);
  if (v.trim().length < 2) {
    results.value = [];
    return;
  }
  timer = setTimeout(() => void search(v.trim()), 300);
});
async function search(term: string) {
  const n = ++seq;
  loading.value = true;
  try {
    const r = await productsApi.list({ q: term, pageSize: 8, sort: 'name' });
    if (n !== seq) return;
    results.value = r.items.filter((p) => /^[a-z0-9-]{1,120}$/.test(p.slug)).map((p) => ({ slug: p.slug, name: p.name, thumbUrl: p.thumbUrl }));
    open.value = true;
  } catch {
    if (n === seq) results.value = [];
  } finally {
    if (n === seq) loading.value = false;
  }
}
function choose(p: { slug: string; name: string }) {
  model.value = p.slug;
  chosenName.value = p.name;
  q.value = '';
  results.value = [];
  open.value = false;
}
function clear() {
  model.value = undefined;
  chosenName.value = null;
}
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="space-y-1.5">
    <div v-if="model" class="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
      <span class="min-w-0 flex-1 truncate"><span class="font-medium text-fg">{{ chosenName ?? 'Producto' }}</span> <span class="font-mono text-fg-muted">/{{ model }}</span></span>
      <button type="button" class="rounded p-0.5 text-fg-muted hover:text-fg" aria-label="Quitar producto" @click="clear"><X class="h-3.5 w-3.5" /></button>
    </div>
    <div class="relative">
      <Search class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
      <input
        :id="id"
        v-model="q"
        type="search"
        :data-field="dataField"
        role="combobox"
        :aria-expanded="open && results.length > 0"
        :aria-controls="`${id}-list`"
        :aria-label="props.label ?? 'Buscar producto'"
        :aria-invalid="invalid || undefined"
        :placeholder="model ? 'Cambiar producto…' : 'Busca el producto por nombre…'"
        maxlength="60"
        :class="['h-9 w-full rounded-lg border bg-surface pl-8 pr-8 text-xs text-fg focus:outline-none focus:ring-2 focus:ring-ring/60', invalid ? 'border-danger' : 'border-border']"
        @focus="open = results.length > 0"
      />
      <Loader2 v-if="loading" class="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-fg-muted" aria-hidden="true" />
      <ul v-if="open && results.length" :id="`${id}-list`" role="listbox" class="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-pop">
        <li v-for="p in results" :key="p.slug" role="option" :aria-selected="model === p.slug">
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted" @click="choose(p)">
            <img v-if="p.thumbUrl" :src="p.thumbUrl" alt="" class="h-7 w-7 rounded object-cover" />
            <span v-else class="h-7 w-7 rounded bg-muted" />
            <span class="min-w-0 flex-1 truncate text-fg">{{ p.name }}</span>
          </button>
        </li>
      </ul>
      <p v-else-if="q.trim().length >= 2 && !loading && open" class="mt-1 text-xs text-fg-muted">No encontramos productos con ese nombre.</p>
    </div>
  </div>
</template>
