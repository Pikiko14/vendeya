<script setup lang="ts">
import { Search, UserPlus } from 'lucide-vue-next';
import { computed, ref, useId, watch } from 'vue';
import Spinner from '@/components/ui/Spinner.vue';
import { cn, debounce } from '@/lib/utils';
import { customersApi, type CustomerListItem } from '@/modules/customers/api';

/** Buscador de clientes (combobox): nombre o celular. La última opción crea uno nuevo sin salir. */
const emit = defineEmits<{ select: [customer: CustomerListItem]; create: [query: string] }>();
defineProps<{ disabled?: boolean }>();

const uid = useId();
const listId = `${uid}-list`;
const input = ref<HTMLInputElement | null>(null);
const query = ref('');
const results = ref<CustomerListItem[]>([]);
const loading = ref(false);
const open = ref(false);
const active = ref(0);
let seq = 0;

const run = debounce(async (q: string) => {
  const mine = ++seq;
  loading.value = true;
  try {
    const page = await customersApi.list({ q, pageSize: 6 });
    if (mine === seq) results.value = page.items;
  } catch {
    if (mine === seq) results.value = [];
  } finally {
    if (mine === seq) loading.value = false;
  }
}, 250);
watch(query, (q) => {
  active.value = 0;
  if (q.trim().length < 2) {
    seq++;
    results.value = [];
    loading.value = false;
    return;
  }
  open.value = true;
  run(q.trim());
});

const items = computed(() => [...results.value.map((c) => ({ kind: 'customer' as const, c })), { kind: 'create' as const, c: null }]);
const expanded = computed(() => open.value && query.value.trim().length >= 2);
const optionId = (i: number) => `${uid}-opt-${i}`;

function choose(i: number) {
  const it = items.value[i];
  if (!it) return;
  if (it.kind === 'create') emit('create', query.value.trim());
  else emit('select', it.c);
  query.value = '';
  open.value = false;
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
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (expanded.value) choose(active.value);
  } else if (e.key === 'Escape' && expanded.value) {
    e.stopPropagation();
    open.value = false;
  }
}

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative">
    <label :for="`${uid}-input`" class="mb-1.5 block text-sm font-medium text-fg">Buscar cliente</label>
    <div class="flex h-9 items-center rounded-lg border border-border bg-surface shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/60" :class="disabled && 'opacity-60'">
      <Search class="ml-3 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      <input
        :id="`${uid}-input`"
        ref="input"
        v-model="query"
        type="text"
        role="combobox"
        autocomplete="off"
        :disabled="disabled"
        :aria-expanded="expanded"
        :aria-controls="listId"
        aria-autocomplete="list"
        :aria-activedescendant="expanded ? optionId(active) : undefined"
        :aria-describedby="`${uid}-hint`"
        placeholder="Nombre o celular"
        class="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-fg placeholder:text-fg-muted/70 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed"
        @keydown="onKeydown"
        @focus="open = true"
        @blur="open = false"
      />
      <Spinner v-if="loading" class="mr-2 h-4 w-4" />
    </div>
    <p :id="`${uid}-hint`" class="mt-1 text-xs text-fg-muted">Escribe al menos 2 letras. Si no existe, créalo aquí mismo.</p>
    <ul v-show="expanded" :id="listId" role="listbox" aria-label="Clientes encontrados" class="absolute inset-x-0 top-[3.75rem] z-30 max-h-72 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-pop" @mousedown.prevent>
      <li v-if="!loading && !results.length" class="px-3 py-2 text-sm text-fg-muted" role="presentation">Sin clientes para «{{ query.trim() }}».</li>
      <li
        v-for="(it, i) in items"
        :id="optionId(i)"
        :key="it.c?.id ?? 'create'"
        role="option"
        :aria-selected="i === active"
        :class="cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm', i === active ? 'bg-muted' : 'hover:bg-muted/60', it.kind === 'create' && 'border-t border-border')"
        @mousemove="active = i"
        @click="choose(i)"
      >
        <template v-if="it.kind === 'customer'">
          <span class="min-w-0 flex-1 truncate font-medium">{{ it.c.name }}</span>
          <span class="shrink-0 text-xs text-fg-muted">{{ it.c.phone }}</span>
        </template>
        <template v-else>
          <UserPlus class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate font-medium text-primary">Crear cliente<template v-if="query.trim()"> «{{ query.trim() }}»</template></span>
        </template>
      </li>
    </ul>
  </div>
</template>
