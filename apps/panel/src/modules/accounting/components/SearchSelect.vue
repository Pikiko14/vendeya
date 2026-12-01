<script setup lang="ts">
import { ChevronDown, Search, X } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { cn, debounce } from '@/lib/utils';

export interface PickOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * Selector con búsqueda (combobox accesible). Filtra `options` localmente o consulta `search` (remoto).
 * Teclado: ↑/↓ para moverse, Enter para elegir, Escape para cerrar.
 */
const model = defineModel<string | null>({ default: null });
const props = withDefaults(
  defineProps<{
    options?: PickOption[];
    search?: (q: string) => Promise<PickOption[]>;
    /** Etiqueta del valor elegido cuando no está en `options` (búsqueda remota). */
    selectedLabel?: string | null;
    placeholder?: string;
    id?: string;
    invalid?: boolean;
    disabled?: boolean;
    clearable?: boolean;
    ariaLabel?: string;
    emptyText?: string;
    limit?: number;
  }>(),
  { placeholder: 'Buscar…', emptyText: 'Sin resultados', limit: 50, clearable: true },
);
const emit = defineEmits<{ select: [opt: PickOption | null] }>();

const open = ref(false);
const q = ref('');
const active = ref(0);
const remote = ref<PickOption[]>([]);
const loading = ref(false);
const root = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const listId = useId();
const fallbackId = useId();
const inputId = computed(() => props.id ?? fallbackId);
const lastPicked = ref<PickOption | null>(null);

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const filtered = computed<PickOption[]>(() => {
  if (props.search) return remote.value;
  const t = norm(q.value.trim());
  const list = props.options ?? [];
  return (t ? list.filter((o) => norm(o.label).includes(t) || (o.hint && norm(o.hint).includes(t)) || o.value === q.value) : list).slice(0, props.limit);
});

const current = computed(() => (props.options ?? []).find((o) => o.value === model.value) ?? (lastPicked.value?.value === model.value ? lastPicked.value : null));
const display = computed(() => current.value?.label ?? (model.value ? (props.selectedLabel ?? '') : ''));

let seq = 0;
const runSearch = debounce(async () => {
  if (!props.search) return;
  const id = ++seq;
  loading.value = true;
  try {
    const r = await props.search(q.value.trim());
    if (id === seq) remote.value = r;
  } catch {
    if (id === seq) remote.value = [];
  } finally {
    if (id === seq) loading.value = false;
  }
}, 250);

watch(q, () => {
  active.value = 0;
  if (open.value) runSearch();
});

function openList() {
  if (props.disabled || open.value) return;
  open.value = true;
  q.value = '';
  active.value = Math.max(0, filtered.value.findIndex((o) => o.value === model.value));
  if (props.search) runSearch();
  document.addEventListener('mousedown', onDoc);
}
function close() {
  open.value = false;
  q.value = '';
  document.removeEventListener('mousedown', onDoc);
}
function pick(o: PickOption) {
  if (o.disabled) return;
  lastPicked.value = o;
  model.value = o.value;
  emit('select', o);
  close();
  void nextTick(() => input.value?.focus());
}
function clear() {
  model.value = null;
  lastPicked.value = null;
  emit('select', null);
  input.value?.focus();
}
function onDoc(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) close();
}
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc));

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!open.value) return openList();
    const n = filtered.value.length;
    if (!n) return;
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    void nextTick(() => document.getElementById(`${listId}-${active.value}`)?.scrollIntoView({ block: 'nearest' }));
  } else if (e.key === 'Enter') {
    if (!open.value) return;
    e.preventDefault();
    const o = filtered.value[active.value];
    if (o) pick(o);
  } else if (e.key === 'Escape' && open.value) {
    e.preventDefault();
    e.stopPropagation();
    close();
  } else if (e.key === 'Tab') close();
}
function onInput(e: Event) {
  if (!open.value) openList();
  q.value = (e.target as HTMLInputElement).value;
}
</script>

<template>
  <div ref="root" class="relative min-w-0">
    <div
      :class="
        cn(
          'flex h-9 w-full items-center rounded-lg border bg-surface text-sm shadow-sm transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/60',
          invalid ? 'border-danger' : 'border-border',
          disabled && 'opacity-60',
        )
      "
    >
      <Search v-if="open" class="ml-3 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      <input
        :id="inputId"
        ref="input"
        role="combobox"
        type="text"
        autocomplete="off"
        :aria-label="ariaLabel"
        :aria-expanded="open"
        :aria-controls="listId"
        aria-autocomplete="list"
        :aria-activedescendant="open && filtered[active] ? `${listId}-${active}` : undefined"
        :aria-invalid="invalid || undefined"
        :disabled="disabled"
        :placeholder="open ? placeholder : display || placeholder"
        :value="open ? q : display"
        class="h-full w-full min-w-0 truncate rounded-lg bg-transparent px-3 text-fg placeholder:text-fg-muted/70 focus:outline-none disabled:cursor-not-allowed"
        @focus="openList"
        @click="openList"
        @input="onInput"
        @keydown="onKey"
      />
      <button v-if="clearable && model && !disabled" type="button" class="mr-1 rounded p-1 text-fg-muted hover:text-fg" aria-label="Quitar selección" @click="clear">
        <X class="h-3.5 w-3.5" />
      </button>
      <ChevronDown v-else class="mr-2.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
    </div>
    <ul
      v-show="open"
      :id="listId"
      role="listbox"
      :aria-label="ariaLabel"
      class="absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-pop"
    >
      <li v-if="loading && !filtered.length" class="px-3 py-2 text-sm text-fg-muted">Buscando…</li>
      <li v-else-if="!filtered.length" class="px-3 py-2 text-sm text-fg-muted">{{ emptyText }}</li>
      <li
        v-for="(o, i) in filtered"
        :id="`${listId}-${i}`"
        :key="o.value"
        role="option"
        :aria-selected="o.value === model"
        :aria-disabled="o.disabled || undefined"
        :class="cn('cursor-pointer px-3 py-2 text-sm', i === active && 'bg-muted', o.value === model && 'font-medium text-primary', o.disabled && 'cursor-not-allowed opacity-50')"
        @mousedown.prevent="pick(o)"
        @mousemove="active = i"
      >
        <span class="block truncate">{{ o.label }}</span>
        <span v-if="o.hint" class="block truncate text-xs text-fg-muted">{{ o.hint }}</span>
      </li>
    </ul>
  </div>
</template>
